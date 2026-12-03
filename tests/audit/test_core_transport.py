"""Audit (core): transport resource limits and the upstream loop.

Real loopback sockets like tests/core/test_transport.py.
Regression tests: each pinned an AUDIT-C finding as a strict xfail until it was fixed.
See audit/1-core.md and audit/OPEN-LIVE.md.
"""
from __future__ import annotations

import asyncio
import contextlib
import socket
import ssl

import pytest

from custom_components.sf.core.transport import tls
from custom_components.sf.core.transport.link import LinkLimits
from custom_components.sf.core.transport.server import TransportConfig, TransportServer
from custom_components.sf.core.wire import mqtt
from tests.core.test_transport import (
    CERTS,
    Handler,
    closed_by_peer,
    connect_frame,
    read_frames,
    start,
    upstream_ctx,
)


@pytest.fixture(autouse=True)
def _sockets(socket_enabled: None) -> None:
    """The HA test plugin blocks sockets; these tests need loopback sockets."""


def _server_ctx() -> ssl.SSLContext:
    return tls.server_context(str(CERTS / "server.pem"), str(CERTS / "server_key.pem"))


def _device_ctx() -> ssl.SSLContext:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


async def test_upstream_pointing_back_at_the_bridge_serves_the_device_locally() -> None:
    port = _free_port()
    limits = LinkLimits(connect_timeout=1.0, upstream_timeout=1.0, probe_interval=5.0,
                        idle_read_timeout=0.1)
    handler = Handler()
    # e.g. a DNS override for sf.mqtt.spider-farmer.com that HA itself also uses, plus a
    # 8883 -> 8000 redirect with masquerade (README "Same subnet? Enable Masquerade/SNAT"):
    # the bridge's cloud leg lands on its own listener and passes the certificate check,
    # because the bundled server.pem validates against upstream_ca.pem (analyse/1 §4 item 3).
    cfg = TransportConfig(listen_host="127.0.0.1", listen_port=port, upstream_host="127.0.0.1",
                          upstream_port=port, limits=limits)
    srv = TransportServer(handler, cfg, _server_ctx(), upstream_ctx())
    await srv.start()
    w: asyncio.StreamWriter | None = None
    try:
        r, w = await asyncio.open_connection("127.0.0.1", port, ssl=_device_ctx())
        w.write(connect_frame("0A1B2C3D4E01"))
        frames: list[mqtt.Frame] = []
        with contextlib.suppress(TimeoutError, ConnectionError, ssl.SSLError):
            frames = await read_frames(r, 1, limit=2.0)
        opened = len(handler.opened)
        assert opened <= 2, f"{opened} connections opened for one device within 2 s"
        assert frames and frames[0].type == mqtt.PacketType.CONNACK
    finally:
        if w is not None:
            w.close()
        await srv.stop()


async def test_silent_client_on_the_tls_port_is_dropped_within_the_connect_timeout() -> None:
    srv = await start(Handler(), block_cloud=True, server_ssl=_server_ctx())   # connect_timeout 0.3
    w: asyncio.StreamWriter | None = None
    try:
        r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])  # no ClientHello
        assert await closed_by_peer(r, limit=3.0), "still open after 10x the CONNECT timeout"
    finally:
        if w is not None:
            w.close()
        await srv.stop()


class _CountingCloud:
    def __init__(self) -> None:
        self.accepted = 0
        self.writers: list[asyncio.StreamWriter] = []
        self.server: asyncio.Server | None = None

    async def start(self) -> int:
        self.server = await asyncio.start_server(self._client, "127.0.0.1", 0, ssl=_server_ctx())
        return int(self.server.sockets[0].getsockname()[1])

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.accepted += 1
        self.writers.append(writer)
        with contextlib.suppress(ConnectionError, ssl.SSLError):
            while await reader.read(65536):
                pass

    async def stop(self) -> None:
        for w in self.writers:
            w.close()
        if self.server is not None:
            self.server.close()
            await self.server.wait_closed()


async def test_one_lan_client_cannot_fan_out_to_the_cloud() -> None:
    cloud = _CountingCloud()
    port = await cloud.start()
    srv = await start(Handler(), cloud_port=port)
    writers: list[asyncio.StreamWriter] = []
    try:
        for i in range(30):
            _, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
            w.write(connect_frame(f"0A1B2C{i:06X}"))
            writers.append(w)
        await asyncio.sleep(1.0)
        assert cloud.accepted <= 16, f"{cloud.accepted} cloud connections from one source address"
    finally:
        for w in writers:
            w.close()
        await srv.stop()
        await cloud.stop()


class _RefusingCloud(_CountingCloud):
    """TLS works, the broker behind it does not: CONNACK 3 ("server unavailable"), then close."""

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.accepted += 1
        with contextlib.suppress(ConnectionError, ssl.SSLError):
            await reader.read(65536)                       # the device's CONNECT
            writer.write(mqtt.encode_connack(return_code=3))
            await writer.drain()
        writer.close()


async def test_cloud_refusing_the_session_falls_back_to_local_mode() -> None:
    cloud = _RefusingCloud()
    port = await cloud.start()
    handler = Handler()
    srv = await start(handler, cloud_port=port)
    w: asyncio.StreamWriter | None = None
    try:
        r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
        w.write(connect_frame("0A1B2C3D4E01"))
        frames: list[mqtt.Frame] = []
        with contextlib.suppress(TimeoutError, ConnectionError):
            frames = await read_frames(r, 1, limit=2.0)
        assert frames and frames[0].type == mqtt.PacketType.CONNACK
        assert frames[0].raw == mqtt.encode_connack(0), (
            f"device got {frames[0].raw!r} from the refusing cloud instead of the local broker")
    finally:
        if w is not None:
            w.close()
        await srv.stop()
        await cloud.stop()
