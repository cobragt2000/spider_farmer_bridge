"""One device connection: CONNECT first, then relay to the cloud or act as the local broker.

State machine (original ``handle_client`` / ``_serve_local``, reworked):

1. ``CONNECTING``: the TLS handshake and then the MQTT CONNECT, each with ``connect_timeout``
   (the handshake runs in the connection's own task, so ``stop`` can cancel it, audit C5/C7),
   with a size cap and a cap on connections that have not sent CONNECT yet. The original code opened
   the cloud leg for every accepted socket before reading a byte.
2. The session registry applies the takeover policy.
3. ``RELAY``: TLS to the cloud (8 s timeout, upstream CA + hostname check; the address is resolved
   once and refused when it is this bridge, audit C6), forward the CONNECT, then forward whole
   frames both ways through two :class:`OutboundQueue` s; injected commands use the device-bound
   queue, so they never split a relayed frame. A cloud that answers the CONNECT with a refusal (or
   closes before CONNACK) does not serve the device: the connection continues in ``LOCAL`` mode
   (audit C12).
   ``LOCAL``: when the cloud is unreachable or refuses the session, or cloud blocking is on,
   answer CONNECT, SUBSCRIBE, PUBLISH (QoS 1 and 2), PUBREL, UNSUBSCRIBE and PINGREQ locally;
   every ``probe_interval`` check the cloud (at TLS level, or at MQTT level after a refused
   session) and, when it is back, close so the device reconnects into relay.
4. ``CLOSED``: the registry releases the MAC only if this link still owns it (invariant 3).
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import socket
import ssl
from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol

from ..api import canonical_mac
from ..wire import mqtt
from .outbound import OutboundQueue

_LOGGER = logging.getLogger(__name__)


class Mode(StrEnum):
    CONNECTING = "connecting"
    RELAY = "relay"
    LOCAL = "local"
    CLOSED = "closed"


@dataclass(frozen=True, slots=True)
class LinkLimits:
    connect_timeout: float = 10.0          # seconds to receive CONNECT
    max_connect_frame: int = 64 * 1024     # CONNECT is tiny; anything larger is not a device
    max_frame: int = mqtt.DEFAULT_MAX_FRAME
    upstream_timeout: float = 8.0          # _UPSTREAM_CONNECT_TIMEOUT
    probe_interval: float = 20.0           # _UPSTREAM_PROBE_INTERVAL
    idle_read_timeout: float = 15.0        # local read timeout
    queue_limit: int = 1000
    read_chunk: int = 65536
    max_pending: int = 64                  # connections that have not sent CONNECT yet (C5)
    max_links: int = 256                   # device connections in total (C5)
    max_cloud_per_ip: int = 16             # cloud legs per source address (C5)


class LinkHandler(Protocol):
    """Callbacks into the hub. All run on the event loop and must not block."""

    def link_opened(self, link: DeviceLink) -> None: ...

    def device_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None: ...

    def device_subscribe(self, link: DeviceLink, subscribe: mqtt.Subscribe) -> None: ...

    def cloud_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None: ...

    def link_closed(self, link: DeviceLink) -> None: ...


class DeviceLink:
    """A live device connection as the hub sees it."""

    def __init__(self, client_id: str, peer_ip: str, clock: Callable[[], float],
                 to_device: OutboundQueue) -> None:
        self.client_id = client_id
        self._mac = canonical_mac(client_id)
        self._peer_ip = peer_ip
        self._clock = clock
        self._to_device = to_device
        self._last_rx = clock()
        self._closing = asyncio.Event()
        self.mode = Mode.CONNECTING

    @property
    def mac(self) -> str:
        return self._mac

    @property
    def peer_ip(self) -> str:
        return self._peer_ip

    @property
    def last_rx(self) -> float:
        return self._last_rx

    @property
    def closed(self) -> bool:
        return self._closing.is_set() or self._to_device.closed

    def touch(self) -> None:
        self._last_rx = self._clock()

    def send_to_device(self, frame: bytes) -> bool:
        """Queue one complete MQTT frame towards the device. False if the link is closing."""
        if self.closed:
            return False
        return self._to_device.put(frame)

    def close(self) -> None:
        """Ask the connection to end; the transport tears it down asynchronously."""
        self._closing.set()

    async def wait_closing(self) -> None:
        await self._closing.wait()


class ConnectError(Exception):
    """The peer did not send a valid CONNECT in time."""


async def read_connect(reader: asyncio.StreamReader, limits: LinkLimits
                       ) -> tuple[mqtt.Frame, mqtt.Connect, list[mqtt.Frame], mqtt.FrameReader]:
    """Read until the first frame; it must be a CONNECT. Returns the frame, its decode, any frames
    that arrived in the same read, and the reader that holds a partial tail."""
    frames_reader = mqtt.FrameReader(max_frame=limits.max_connect_frame)
    loop = asyncio.get_running_loop()
    deadline = loop.time() + limits.connect_timeout
    while True:
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise ConnectError("no CONNECT before the timeout")
        try:
            data = await asyncio.wait_for(reader.read(limits.read_chunk), remaining)
        except TimeoutError as err:
            raise ConnectError("no CONNECT before the timeout") from err
        if not data:
            raise ConnectError("connection closed before CONNECT")
        try:
            frames = frames_reader.feed(data)
        except mqtt.ProtocolError as err:
            raise ConnectError(str(err)) from err
        if not frames:
            continue
        first, rest = frames[0], frames[1:]
        if first.type != mqtt.PacketType.CONNECT:
            raise ConnectError(f"first packet is type {first.type}, not CONNECT")
        try:
            conn = mqtt.decode_connect(first)
        except mqtt.ProtocolError as err:
            raise ConnectError(str(err)) from err
        if not conn.client_id:
            raise ConnectError("CONNECT without client id")
        frames_reader.max_frame = limits.max_frame
        return first, conn, rest, frames_reader


LoopCheck = Callable[[str, int], bool]
"""(address, port) -> True when that endpoint is this bridge's own listener."""


async def open_cloud(host: str, port: int, ctx: ssl.SSLContext, within: float, *,
                     is_loop: LoopCheck | None = None, tls_name: str | None = None
                     ) -> tuple[asyncio.StreamReader, asyncio.StreamWriter] | None:
    """TLS connection to the cloud broker, verified against the upstream CA; None on failure.

    The host is resolved once per attempt and the connection goes to the resolved address (SNI
    and the hostname check use ``tls_name``, by default ``host``); an address that is our own
    listener is refused (audit C6).
    """
    loop = asyncio.get_running_loop()
    try:
        async with asyncio.timeout(within):
            infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            addresses = list(dict.fromkeys(str(info[4][0]) for info in infos))
            if is_loop is not None and any(is_loop(a, port) for a in addresses):
                _LOGGER.warning("cloud %s:%s resolves to this bridge (%s); not relaying", host,
                                port, ", ".join(addresses))
                return None
            error: Exception = OSError(f"{host} did not resolve")
            for address in addresses:
                try:
                    return await asyncio.open_connection(address, port, ssl=ctx,
                                                         server_hostname=tls_name or host)
                except OSError as err:          # ssl.SSLError is an OSError
                    error = err
            raise error
    except (OSError, TimeoutError) as err:
        _LOGGER.warning("cloud %s:%s unreachable (%r)", host, port, err)
        return None


def connack_accepted(frame: mqtt.Frame) -> bool:
    """The cloud's first frame is a CONNACK with return code 0."""
    return (frame.type == mqtt.PacketType.CONNACK and len(frame.body) >= 2
            and frame.body[1] == 0)


async def probe_cloud(host: str, port: int, ctx: ssl.SSLContext, within: float, *,
                      is_loop: LoopCheck | None = None, connect: bytes | None = None,
                      tls_name: str | None = None) -> bool:
    """Is the cloud back? Without ``connect``: the TLS handshake (with certificate check) must
    complete. With the device's CONNECT: the cloud must also accept the MQTT session (CONNACK 0;
    the probe disconnects at once), for a cloud whose broker refused the session (audit C12).

    The original code probed with a plain TCP connect, so a cloud that accepted TCP but failed
    TLS made the bridge drop the device every 20 s.
    """
    leg = await open_cloud(host, port, ctx, within, is_loop=is_loop, tls_name=tls_name)
    if leg is None:
        return False
    reader, writer = leg
    try:
        if connect is None:
            return True
        writer.write(connect)
        frames = mqtt.FrameReader()
        async with asyncio.timeout(within):
            while True:
                data = await reader.read(4096)
                if not data:
                    return False
                got = frames.feed(data)
                if got:
                    accepted = connack_accepted(got[0])
                    if accepted:
                        writer.write(mqtt.encode_disconnect())
                    return accepted
    except (OSError, TimeoutError, mqtt.ProtocolError):
        return False
    finally:
        writer.close()
        with contextlib.suppress(Exception):
            await writer.wait_closed()


def local_answer(frame: mqtt.Frame) -> tuple[bytes | None, bool]:
    """Broker answer to one device frame in local mode: (bytes to send, end session)."""
    t = frame.type
    if t == mqtt.PacketType.SUBSCRIBE:
        sub = mqtt.decode_subscribe(frame)
        return mqtt.encode_suback(sub.packet_id, [q for _, q in sub.filters]), False
    if t == mqtt.PacketType.PUBLISH:
        pub = mqtt.decode_publish(frame)
        if pub.qos == 1 and pub.packet_id is not None:
            return mqtt.encode_puback(pub.packet_id), False
        if pub.qos == 2 and pub.packet_id is not None:
            return mqtt.encode_pubrec(pub.packet_id), False
        return None, False
    if t == mqtt.PacketType.PUBREL:
        return mqtt.encode_pubcomp(mqtt.decode_packet_id(frame)), False
    if t == mqtt.PacketType.UNSUBSCRIBE:
        return mqtt.encode_unsuback(mqtt.decode_packet_id(frame)), False
    if t == mqtt.PacketType.PINGREQ:
        return mqtt.encode_pingresp(), False
    if t == mqtt.PacketType.DISCONNECT:
        return None, True
    return None, False
