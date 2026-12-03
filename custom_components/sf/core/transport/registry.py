"""Session registry with an explicit takeover policy.

The original code handed an existing session's writers to any new connection that sent the same
client id, so any LAN client could take over a device session.
Policy here:

- no live connection for the MAC -> accept;
- a new connection from the same source IP -> accept and close the old one (device reconnect);
- the old connection is closed or silent for longer than ``stale_after`` -> accept, close it;
- otherwise (a second source IP while the old connection is alive) -> reject.

Only the connection that currently owns the MAC may release it (invariant 3).
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Protocol

_LOGGER = logging.getLogger(__name__)

DEFAULT_STALE_AFTER_SEC = 90.0     # 1.5 x the 60 s MQTT keepalive the controllers use


class Claimant(Protocol):
    """What the registry needs to know about a connection."""

    @property
    def mac(self) -> str: ...

    @property
    def peer_ip(self) -> str: ...

    @property
    def closed(self) -> bool: ...

    @property
    def last_rx(self) -> float: ...

    def close(self) -> None: ...


class TakeoverRejected(Exception):
    """A second source claims a MAC whose connection is still alive."""


class SessionRegistry:
    """MAC -> the connection that owns it."""

    def __init__(self, clock: Callable[[], float],
                 stale_after: float = DEFAULT_STALE_AFTER_SEC) -> None:
        self._clock = clock
        self._stale_after = stale_after
        self._owners: dict[str, Claimant] = {}

    def __contains__(self, mac: object) -> bool:
        return mac in self._owners

    def get(self, mac: str) -> Claimant | None:
        return self._owners.get(mac)

    def macs(self) -> list[str]:
        return list(self._owners)

    def claim(self, link: Claimant) -> Claimant | None:
        """Make ``link`` the owner of its MAC. Returns the replaced connection (already closed).

        Raises :class:`TakeoverRejected` when the policy refuses the takeover.
        """
        old = self._owners.get(link.mac)
        if old is not None and old is not link and not old.closed:
            same_source = old.peer_ip == link.peer_ip
            stale = (self._clock() - old.last_rx) > self._stale_after
            if not same_source and not stale:
                _LOGGER.warning("[%s] rejected a second connection from another address while the "
                                "first one is alive", link.mac)
                raise TakeoverRejected(link.mac)
            old.close()
        self._owners[link.mac] = link
        return old if old is not link else None

    def release(self, link: Claimant) -> bool:
        """Drop ``link`` if it still owns its MAC. False when a newer connection took over."""
        if self._owners.get(link.mac) is link:
            del self._owners[link.mac]
            return True
        return False

    def pop(self, mac: str) -> Claimant | None:
        return self._owners.pop(mac, None)
