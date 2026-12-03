"""Limits on cloud legs and the guard against an upstream that leads back to the bridge.

Audit C5: one LAN client could make the bridge open any number of TLS legs to the vendor cloud
(one per invented client id). A leg is opened only for a client id that is a MAC (12 hex digits,
the controllers' CONNECT client id is their MAC) and at most ``per_ip`` at a time per
source address; anything else is served by the local broker.

Audit C6: the bundled server certificate validates against the upstream CA,
so the certificate check can not notice a leg that lands on our own listener (DNS override plus a
redirect, or ``listen_port`` 8883). Two guards:

- by address: the upstream is resolved once per attempt, and an address of this host on our own
  listening port is refused (:func:`is_own_address`);
- by client id: while our CONNECT for a client id is on its way to the cloud (no CONNACK yet, at
  most ``in_flight_for`` seconds), a CONNECT with that client id arriving at our listener is our
  own leg coming back through a redirect and is refused, so the leg ends without CONNACK and the
  device is served locally (C12). This also works behind NAT, where addresses say nothing.
"""
from __future__ import annotations

import ipaddress
import re
import socket
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass

from ..api import canonical_mac

_MAC = re.compile(r"[0-9a-f]{12}")


def looks_like_mac(client_id: str) -> bool:
    return bool(_MAC.fullmatch(canonical_mac(client_id)))


def is_own_address(address: str) -> bool:
    """True for loopback / unspecified addresses and for addresses of a local interface.

    A UDP socket "connected" to a local address gets that address as its source (no packet is
    sent); a remote address gets the outgoing interface's address instead.
    """
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if ip.is_loopback or ip.is_unspecified:
        return True
    family = socket.AF_INET6 if ip.version == 6 else socket.AF_INET
    try:
        with socket.socket(family, socket.SOCK_DGRAM) as probe:
            probe.connect((address, 9))
            return bool(probe.getsockname()[0] == address)
    except OSError:
        return False


@dataclass(eq=False)
class Leg:
    """One cloud leg (or probe) for a device connection."""

    client_id: str
    peer_ip: str
    counted: bool                             # counts against the per-address cap
    connect_sent_at: float | None = None      # CONNECT forwarded, CONNACK not seen yet


class CloudLegs:
    """Bookkeeping of the cloud legs that are open or being opened."""

    def __init__(self, clock: Callable[[], float], per_ip: int, in_flight_for: float) -> None:
        self._clock = clock
        self._per_ip = per_ip
        self._in_flight_for = in_flight_for
        self._legs: set[Leg] = set()
        self._by_ip: Counter[str] = Counter()

    def refusal(self, client_id: str, peer_ip: str) -> str | None:
        """Why no (further) cloud leg may be opened for this device; None: it may."""
        if not looks_like_mac(client_id):
            return "client id is not a MAC"
        if self._by_ip[peer_ip] >= self._per_ip:
            return f"{self._per_ip} cloud connections from {peer_ip} already"
        return None

    def reserve(self, client_id: str, peer_ip: str, *, counted: bool = True) -> Leg:
        """A leg about to be opened; ``counted=False`` for a probe (it never carries traffic)."""
        leg = Leg(client_id, peer_ip, counted)
        self._legs.add(leg)
        if counted:
            self._by_ip[peer_ip] += 1
        return leg

    def connect_sent(self, leg: Leg) -> None:
        leg.connect_sent_at = self._clock()

    def connack_seen(self, leg: Leg) -> None:
        leg.connect_sent_at = None

    def release(self, leg: Leg) -> None:
        if leg not in self._legs:
            return
        self._legs.discard(leg)
        if leg.counted:
            self._by_ip[leg.peer_ip] -= 1
            if self._by_ip[leg.peer_ip] <= 0:
                del self._by_ip[leg.peer_ip]

    def is_returning(self, client_id: str) -> bool:
        """A CONNECT for ``client_id`` while our own CONNECT for it is in flight to the cloud."""
        now = self._clock()
        mac = canonical_mac(client_id)
        return any(leg.connect_sent_at is not None
                   and now - leg.connect_sent_at <= self._in_flight_for
                   and canonical_mac(leg.client_id) == mac for leg in self._legs)

    def count(self, peer_ip: str) -> int:
        return self._by_ip[peer_ip]
