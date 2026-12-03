"""The TLS listener and the per-connection relay / local-broker loops.

``TransportServer`` owns the listening socket, every connection task and the session registry;
``await stop`` closes all of them (invariant 5: close all sessions on reload). The SSL contexts
are built by the caller (blocking file reads belong in an executor), see ``tls.py``.

The listener accepts plain TCP and runs the TLS handshake inside the connection's task, with the
CONNECT timeout and a cap on connections that have not sent CONNECT yet (audit C5); ``stop``
therefore cancels handshakes too instead of waiting for asyncio's 60 s default (audit C7).
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
import ssl
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from ..api import canonical_mac
from ..tasks import TaskOwner
from ..wire import mqtt
from .guard import CloudLegs, Leg, is_own_address, looks_like_mac
from .link import (
    ConnectError,
    DeviceLink,
    LinkHandler,
    LinkLimits,
    Mode,
    connack_accepted,
    local_answer,
    open_cloud,
    probe_cloud,
    read_connect,
)
from .outbound import OutboundQueue
from .registry import DEFAULT_STALE_AFTER_SEC, SessionRegistry, TakeoverRejected

StreamPair = tuple[asyncio.StreamReader, asyncio.StreamWriter]
_Opened = tuple[mqtt.Frame, mqtt.Connect, list[mqtt.Frame], mqtt.FrameReader]
STOP_WAIT_SEC = 2.0

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class TransportConfig:
    listen_host: str = "0.0.0.0"
    listen_port: int = 8000              # not 8883: Mosquitto binds that (invariant 2)
    upstream_host: str = "sf.mqtt.spider-farmer.com"
    upstream_port: int = 8883
    # Certificate name (SNI + hostname check) when it is not ``upstream_host``: an upstream reached
    # by address, like the original integration on 127.0.0.1 presenting the cloud's certificate.
    upstream_tls_name: str | None = None
    stale_after: float = DEFAULT_STALE_AFTER_SEC
    limits: LinkLimits = field(default_factory=LinkLimits)


class TransportServer:
    """Accepts device connections and runs each one through :mod:`.link`'s state machine."""

    def __init__(self, handler: LinkHandler, config: TransportConfig,
                 server_ssl: ssl.SSLContext | None, upstream_ssl: ssl.SSLContext,
                 *, block_cloud: bool = False, clock: Callable[[], float] = time.monotonic) -> None:
        self._handler = handler
        self._config = config
        self._server_ssl = server_ssl
        self._upstream_ssl = upstream_ssl
        self._clock = clock
        self.block_cloud = block_cloud
        self.registry = SessionRegistry(clock, config.stale_after)
        self._tasks = TaskOwner("sf-transport")
        self._server: asyncio.Server | None = None
        self._links: set[DeviceLink] = set()
        self._pending = 0                       # accepted, CONNECT not read yet
        limits = config.limits
        self._legs = CloudLegs(clock, limits.max_cloud_per_ip, limits.upstream_timeout + 2.0)

    @property
    def sockets(self) -> list[tuple[str, int]]:
        if self._server is None:
            return []
        return [s.getsockname()[:2] for s in self._server.sockets]

    async def start(self) -> None:
        self._server = await asyncio.start_server(
            self._accept, self._config.listen_host, self._config.listen_port)

    async def stop(self) -> None:
        if self._server is not None:
            self._server.close()
            close_clients = getattr(self._server, "close_clients", None)     # Python >= 3.13
            if close_clients is not None:
                close_clients()
        self.close_all()
        await self._tasks.stop()
        if self._server is not None:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(self._server.wait_closed(), STOP_WAIT_SEC)
            self._server = None

    def close_all(self) -> None:
        for link in list(self._links):
            link.close()

    def close(self, mac: str) -> bool:
        link = self.registry.get(mac)
        if link is None:
            return False
        link.close()
        return True

    def link(self, mac: str) -> DeviceLink | None:
        owner = self.registry.get(mac)
        return owner if isinstance(owner, DeviceLink) else None

    # ── per connection ──────────────────────────────────────────────────────

    async def _accept(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        task = asyncio.current_task()
        if task is not None:
            self._tasks.adopt(task)          # so stop can cancel it, handshake included
        peer = writer.get_extra_info("peername")
        peer_ip = str(peer[0]) if isinstance(peer, tuple) and peer else str(peer)
        # After a failed or cancelled TLS upgrade asyncio has swapped the stream's protocol, so
        # wait_closed would never return: only an intact stream is waited for.
        intact = True
        try:
            if self._pending >= self._config.limits.max_pending:
                _LOGGER.warning("%d connections without CONNECT; dropping %s", self._pending,
                                peer_ip)
                return
            self._pending += 1
            try:
                if self._server_ssl is not None:
                    intact = False
                    intact = await self._start_tls(writer, self._server_ssl, peer_ip)
                opened = await self._read_connect(reader, peer_ip) if intact else None
            finally:
                self._pending -= 1
            if opened is not None:
                await self._serve(reader, writer, peer_ip, opened)
        finally:
            writer.close()
            if intact:
                with contextlib.suppress(Exception):
                    await writer.wait_closed()

    async def _start_tls(self, writer: asyncio.StreamWriter, ctx: ssl.SSLContext,
                         peer_ip: str) -> bool:
        """TLS handshake within ``connect_timeout`` (asyncio's default would be 60 s, audit C5)."""
        try:
            await writer.start_tls(ctx, ssl_handshake_timeout=self._config.limits.connect_timeout)
        except OSError as err:              # SSLError, ConnectionError, TimeoutError are OSErrors
            _LOGGER.info("TLS handshake with %s failed: %r", peer_ip, err)
            return False
        return True

    async def _read_connect(self, reader: asyncio.StreamReader, peer_ip: str) -> _Opened | None:
        try:
            return await read_connect(reader, self._config.limits)
        except ConnectError as err:
            _LOGGER.info("connection from %s dropped before CONNECT: %s", peer_ip, err)
            return None

    async def _serve(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter,
                     peer_ip: str, opened: _Opened) -> None:
        limits = self._config.limits
        connect_frame, conn, early, frames = opened
        if self._legs.is_returning(conn.client_id):
            _LOGGER.warning("[%s] CONNECT from our own cloud leg (the upstream leads back to this "
                            "bridge); refused", canonical_mac(conn.client_id))
            return
        if len(self._links) >= limits.max_links and canonical_mac(conn.client_id) not in self.registry:
            _LOGGER.warning("%d device connections; dropping %s from %s", len(self._links),
                            conn.client_id, peer_ip)
            return
        to_device = OutboundQueue(writer, f"to-device {conn.client_id}", limits.queue_limit)
        link = DeviceLink(conn.client_id, peer_ip, self._clock, to_device)
        try:
            self.registry.claim(link)
        except TakeoverRejected:
            return
        self._links.add(link)
        device_writer = asyncio.ensure_future(to_device.run())
        leg: Leg | None = None
        try:
            leg, cloud = await self._open_leg(link)
            if cloud is not None and leg is not None:
                link.mode = Mode.RELAY
                self._handler.link_opened(link)
                refused = await self._relay(link, reader, frames, connect_frame, early=early,
                                            cloud=cloud, leg=leg)
                self._legs.release(leg)
                if refused:
                    link.mode = Mode.LOCAL
                    await self._local(link, reader, frames, early, inspected=True,
                                      session_probe=connect_frame.raw)
            else:
                link.mode = Mode.LOCAL
                self._handler.link_opened(link)
                await self._local(link, reader, frames, early)
        except mqtt.ProtocolError as err:
            _LOGGER.warning("[%s] protocol error, closing: %s", link.mac, err)
        except (ConnectionError, OSError, ssl.SSLError) as err:
            _LOGGER.info("[%s] connection ended: %r", link.mac, err)
        finally:
            if leg is not None:
                self._legs.release(leg)
            link.mode = Mode.CLOSED
            link.close()
            to_device.close()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await asyncio.wait_for(asyncio.shield(device_writer), 2.0)
            device_writer.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await device_writer
            self._links.discard(link)
            if self.registry.release(link):
                self._handler.link_closed(link)

    def _is_loop(self, address: str, port: int) -> bool:
        """``address:port`` is our own listener (audit C6). Another port on this host is not: that
        is another listener, e.g. the original integration a variant is chained to."""
        return port in {p for _, p in self.sockets} and is_own_address(address)

    async def _open_leg(self, link: DeviceLink) -> tuple[Leg | None, StreamPair | None]:
        """The cloud leg for ``link``, or (None, None) to serve it locally."""
        if self.block_cloud:
            return None, None
        refusal = self._legs.refusal(link.client_id, link.peer_ip)
        if refusal is not None:
            log = _LOGGER.info if not looks_like_mac(link.client_id) else _LOGGER.warning
            log("[%s] served locally: %s", link.mac, refusal)
            return None, None
        leg = self._legs.reserve(link.client_id, link.peer_ip)
        cloud = await open_cloud(self._config.upstream_host, self._config.upstream_port,
                                 self._upstream_ssl, self._config.limits.upstream_timeout,
                                 is_loop=self._is_loop, tls_name=self._config.upstream_tls_name)
        if cloud is None:
            self._legs.release(leg)
            return None, None
        return leg, cloud

    def _inspect_device(self, link: DeviceLink, frame: mqtt.Frame) -> None:
        """Hand device frames to the hub; a fault there never breaks the relay."""
        try:
            if frame.type == mqtt.PacketType.PUBLISH:
                self._handler.device_publish(link, mqtt.decode_publish(frame))
            elif frame.type == mqtt.PacketType.SUBSCRIBE:
                self._handler.device_subscribe(link, mqtt.decode_subscribe(frame))
        except mqtt.ProtocolError:
            raise
        except Exception:
            _LOGGER.exception("[%s] frame handling failed (connection continues)", link.mac)

    async def _relay(self, link: DeviceLink, reader: asyncio.StreamReader,
                     frames: mqtt.FrameReader, connect_frame: mqtt.Frame, *,
                     early: list[mqtt.Frame], cloud: StreamPair, leg: Leg) -> bool:
        """Relay until either side ends. True: the cloud refused the session (a non-zero CONNACK,
        or the leg ended before CONNACK), so the device must be served locally (audit C12)."""
        cloud_reader, cloud_writer = cloud
        limits = self._config.limits
        to_cloud = OutboundQueue(cloud_writer, f"to-cloud {link.client_id}", limits.queue_limit)
        to_cloud.put(connect_frame.raw)            # the device's CONNECT, unchanged
        self._legs.connect_sent(leg)
        for frame in early:
            to_cloud.put(frame.raw)
            self._inspect_device(link, frame)

        async def up() -> None:
            while True:
                data = await reader.read(limits.read_chunk)
                if not data:
                    return
                link.touch()
                for frame in frames.feed(data):
                    if not to_cloud.put(frame.raw):
                        return
                    self._inspect_device(link, frame)

        down_task = asyncio.ensure_future(self._down(link, cloud_reader, leg))
        tasks = [down_task, *(asyncio.ensure_future(c) for c in
                              (up(), to_cloud.run(), link.wait_closing()))]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in done:
                if not t.cancelled() and t.exception() is not None:
                    raise t.exception()  # type: ignore[misc]
            return down_task in done and down_task.result() is True and not link.closed
        finally:
            for t in tasks:
                t.cancel()
            for t in tasks:
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await t
            to_cloud.close()
            cloud_writer.close()
            with contextlib.suppress(Exception):
                await cloud_writer.wait_closed()

    async def _down(self, link: DeviceLink, cloud_reader: asyncio.StreamReader, leg: Leg) -> bool:
        """Cloud -> device. True when the cloud refused the session before serving it (C12)."""
        cloud_frames = mqtt.FrameReader(max_frame=self._config.limits.max_frame)
        first = True
        while True:
            try:
                data = await cloud_reader.read(self._config.limits.read_chunk)
            except OSError:
                if first:
                    return True
                raise
            if not data:
                return first                       # closed before CONNACK: refused
            for frame in cloud_frames.feed(data):
                if first:
                    first = False
                    if not connack_accepted(frame):
                        _LOGGER.warning("[%s] cloud refused the session (%r); serving locally",
                                        link.mac, frame.raw[:4])
                        return True
                    self._legs.connack_seen(leg)
                if not link.send_to_device(frame.raw):
                    return False
                if frame.type == mqtt.PacketType.PUBLISH:
                    try:
                        self._handler.cloud_publish(link, mqtt.decode_publish(frame))
                    except mqtt.ProtocolError:
                        raise
                    except Exception:
                        _LOGGER.exception("[%s] cloud frame handling failed", link.mac)

    async def _local(self, link: DeviceLink, reader: asyncio.StreamReader,
                     frames: mqtt.FrameReader, early: list[mqtt.Frame], *,
                     inspected: bool = False, session_probe: bytes | None = None) -> None:
        """Local broker. ``inspected``: ``early`` already went to the hub (relay fallback);
        ``session_probe``: the device's CONNECT, so the probe checks the MQTT session (C12)."""
        limits = self._config.limits
        link.send_to_device(mqtt.encode_connack())
        if self._answer_local(link, early, inspect=not inspected):
            return
        probe = asyncio.ensure_future(self._probe_until_reachable(link, session_probe))
        closing = asyncio.ensure_future(link.wait_closing())
        try:
            while not probe.done() and not closing.done():
                read = asyncio.ensure_future(reader.read(limits.read_chunk))
                done, _ = await asyncio.wait({read, probe, closing}, timeout=limits.idle_read_timeout,
                                             return_when=asyncio.FIRST_COMPLETED)
                if read not in done:
                    read.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await read
                    # A socket that died with ETIMEDOUT keeps its error on the reader while
                    # at_eof stays False; stop instead of spinning (invariant 4).
                    if reader.exception() is not None or reader.at_eof():
                        return
                    continue
                data = read.result()
                if not data:
                    return
                link.touch()
                if self._answer_local(link, frames.feed(data)):
                    return
            if probe.done() and not probe.cancelled() and probe.result():
                _LOGGER.info("[%s] cloud reachable again, ending local mode", link.mac)
        finally:
            for t in (probe, closing):
                t.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await t

    def _answer_local(self, link: DeviceLink, frames: list[mqtt.Frame], *,
                      inspect: bool = True) -> bool:
        """Handle frames in local mode; True when the device sent DISCONNECT."""
        for frame in frames:
            if inspect:
                self._inspect_device(link, frame)
            answer, end = local_answer(frame)
            if answer:
                link.send_to_device(answer)
            if end:
                return True
        return False

    async def _probe_until_reachable(self, link: DeviceLink, session_probe: bytes | None) -> bool:
        """Return True once the cloud would serve this device; never while cloud blocking is on
        or while the device may not have a cloud leg (C5 limits)."""
        limits = self._config.limits
        while True:
            await asyncio.sleep(limits.probe_interval)
            if self.block_cloud or self._legs.refusal(link.client_id, link.peer_ip) is not None:
                continue
            leg = self._legs.reserve(link.client_id, link.peer_ip, counted=False)
            if session_probe is not None:
                self._legs.connect_sent(leg)    # a looped probe CONNECT is refused at accept
            try:
                ok = await probe_cloud(self._config.upstream_host, self._config.upstream_port,
                                       self._upstream_ssl, min(4.0, limits.upstream_timeout),
                                       is_loop=self._is_loop, connect=session_probe,
                                       tls_name=self._config.upstream_tls_name)
            finally:
                self._legs.release(leg)
            if ok:
                return True
