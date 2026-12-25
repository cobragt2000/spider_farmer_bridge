"""Transport: CONNECT-first state machine, relay, local broker, probe, takeover, limits.

Real asyncio sockets on 127.0.0.1. The cloud is a local TLS server presenting the bundled
``server.pem`` (it validates against ``upstream_ca.pem``), so the cloud leg
runs the real certificate check; only the hostname check is off because the test cloud listens on
127.0.0.1.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import socket
import ssl
from collections.abc import Coroutine
from pathlib import Path
from typing import Any

import pytest

from custom_components.sf.core.transport import tls
from custom_components.sf.core.transport.link import DeviceLink, LinkLimits, Mode
from custom_components.sf.core.transport.outbound import OutboundQueue
from custom_components.sf.core.transport.registry import SessionRegistry, TakeoverRejected
from custom_components.sf.core.transport.server import TransportConfig, TransportServer
from custom_components.sf.core.wire import mqtt

ROOT = Path(__file__).resolve().parents[2]
CERTS = ROOT / "custom_components/sf/certs"
UPSTREAM_CA = ROOT / "custom_components/sf/upstream_ca/upstream_ca.pem"


async def _wait_for(cond, timeout: float = 5.0, step: float = 0.01) -> None:
    """Poll until ``cond()`` is truthy. Robust under parallel CPU load, where a fixed
    ``asyncio.sleep`` can elapse before the async flow has settled (flaky assertions)."""
    loop = asyncio.get_event_loop()
    deadline = loop.time() + timeout
    while loop.time() < deadline:
        if cond():
            return
        await asyncio.sleep(step)
    raise AssertionError(f"condition not met within {timeout:.1f}s")
@pytest.fixture(autouse=True)
def _sockets(socket_enabled: None) -> None:
    """The HA test plugin blocks sockets; these tests need loopback sockets."""


FAST = LinkLimits(connect_timeout=0.3, upstream_timeout=1.0, probe_interval=0.2,
                  idle_read_timeout=0.1, max_frame=64 * 1024)


class Handler:
    def __init__(self) -> None:
        self.opened: list[DeviceLink] = []
        self.closed: list[DeviceLink] = []
        self.device: list[mqtt.Publish] = []
        self.subs: list[mqtt.Subscribe] = []
        self.cloud: list[mqtt.Publish] = []

    def link_opened(self, link: DeviceLink) -> None:
        self.opened.append(link)

    def device_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None:
        self.device.append(publish)

    def device_subscribe(self, link: DeviceLink, subscribe: mqtt.Subscribe) -> None:
        self.subs.append(subscribe)

    def cloud_publish(self, link: DeviceLink, publish: mqtt.Publish) -> None:
        self.cloud.append(publish)

    def link_closed(self, link: DeviceLink) -> None:
        self.closed.append(link)


def connect_frame(client_id: str) -> bytes:
    body = b"\x00\x04MQTT\x04\x02\x00\x3c" + len(client_id).to_bytes(2, "big") + client_id.encode()
    return b"\x10" + mqtt.encode_remaining_length(len(body)) + body


def subscribe_frame(topic: str, pid: int = 1, qos: int = 1) -> bytes:
    body = pid.to_bytes(2, "big") + len(topic).to_bytes(2, "big") + topic.encode() + bytes([qos])
    return b"\x82" + mqtt.encode_remaining_length(len(body)) + body


def upstream_ctx() -> ssl.SSLContext:
    ctx = tls.upstream_context(str(UPSTREAM_CA))
    ctx.check_hostname = False          # the test cloud is 127.0.0.1, not in the SANs
    return ctx


async def start(handler: Handler, *, block_cloud: bool = False, cloud_port: int = 1,
                limits: LinkLimits = FAST, server_ssl: ssl.SSLContext | None = None
                ) -> TransportServer:
    cfg = TransportConfig(listen_host="127.0.0.1", listen_port=0, upstream_host="127.0.0.1",
                          upstream_port=cloud_port, limits=limits)
    srv = TransportServer(handler, cfg, server_ssl, upstream_ctx(), block_cloud=block_cloud)
    await srv.start()
    return srv


async def read_frames(reader: asyncio.StreamReader, count: int, limit: float = 2.0
                      ) -> list[mqtt.Frame]:
    fr = mqtt.FrameReader(max_frame=10_000_000)
    out: list[mqtt.Frame] = []
    async with asyncio.timeout(limit):
        while len(out) < count:
            data = await reader.read(65536)
            if not data:
                break
            out += fr.feed(data)
    return out


async def ends_within(aw: Coroutine[Any, Any, Any], limit: float) -> None:
    """``aw`` must end within ``limit`` s, normally or with the socket's OSError.

    ``contextlib.suppress(OSError)`` around ``wait_for`` would also swallow the deadline's
    ``TimeoutError`` (an OSError), so a loop that never ends would pass (audit C13).
    """
    task = asyncio.ensure_future(aw)
    done, _ = await asyncio.wait({task}, timeout=limit)
    if task not in done:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
        raise AssertionError(f"still running after {limit} s")
    with contextlib.suppress(OSError):
        task.result()


async def closed_by_peer(reader: asyncio.StreamReader, limit: float = 2.0) -> bool:
    try:
        async with asyncio.timeout(limit):
            while await reader.read(65536):
                pass
    except (TimeoutError, ConnectionError):
        return False
    return True


class FakeCloud:
    """A TLS MQTT 'cloud' that records frames, answers CONNECT with CONNACK 0 like a broker (the
    relay checks the first cloud frame, audit C12) and can push frames in tiny chunks."""

    def __init__(self) -> None:
        self.frames: list[mqtt.Frame] = []
        self.writer: asyncio.StreamWriter | None = None
        self.connected = asyncio.Event()
        self.server: asyncio.Server | None = None

    async def start(self, port: int = 0) -> int:
        ctx = tls.server_context(str(CERTS / "server.pem"), str(CERTS / "server_key.pem"))
        self.server = await asyncio.start_server(self._client, "127.0.0.1", port, ssl=ctx)
        return int(self.server.sockets[0].getsockname()[1])

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.writer = writer
        self.connected.set()
        fr = mqtt.FrameReader()
        with contextlib.suppress(ConnectionError, ssl.SSLError):
            while data := await reader.read(65536):
                for frame in fr.feed(data):
                    self.frames.append(frame)
                    if frame.type == mqtt.PacketType.CONNECT:
                        writer.write(mqtt.encode_connack())

    async def stop(self) -> None:
        if self.writer is not None:
            self.writer.close()
        if self.server is not None:
            self.server.close()
            await self.server.wait_closed()


async def test_connect_must_come_first_and_in_time() -> None:
    srv = await start(Handler(), block_cloud=True)
    port = srv.sockets[0][1]
    r, w = await asyncio.open_connection("127.0.0.1", port)       # sends nothing
    assert await closed_by_peer(r)
    r, w = await asyncio.open_connection("127.0.0.1", port)       # PINGREQ first
    w.write(b"\xc0\x00")
    assert await closed_by_peer(r)
    r, w = await asyncio.open_connection("127.0.0.1", port)       # oversized "CONNECT"
    w.write(b"\x10" + mqtt.encode_remaining_length(200_000))
    assert await closed_by_peer(r)
    await srv.stop()


async def test_local_broker_answers_everything() -> None:
    handler = Handler()
    srv = await start(handler, block_cloud=True)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("0A1B2C3D4E01"))
    (connack,) = await read_frames(r, 1)
    assert connack.raw == mqtt.encode_connack()
    w.write(subscribe_frame("SF/GGS/XY/API/DOWN/0A1B2C3D4E01", 7)
            + mqtt.encode_publish("SF/GGS/XY/API/UP/0A1B2C3D4E01", b"{}", qos=1, packet_id=9)
            + mqtt.encode_publish("SF/GGS/XY/API/UP/0A1B2C3D4E01", b"{}", qos=2, packet_id=10)
            + b"\x62\x02\x00\x0a" + b"\xc0\x00")
    frames = await read_frames(r, 5)
    assert [f.raw for f in frames] == [mqtt.encode_suback(7, [1]), mqtt.encode_puback(9),
                                       mqtt.encode_pubrec(10), mqtt.encode_pubcomp(10),
                                       mqtt.encode_pingresp()]
    assert len(handler.device) == 2 and handler.subs[0].packet_id == 7
    link = handler.opened[0]
    assert link.mode is Mode.LOCAL
    assert link.send_to_device(mqtt.encode_publish("SF/GGS/XY/API/DOWN/X", b'{"a":1}'))
    (injected,) = await read_frames(r, 1)
    assert mqtt.decode_publish(injected).payload == b'{"a":1}'
    w.write(b"\xe0\x00")                                         # DISCONNECT
    assert await closed_by_peer(r)
    await asyncio.sleep(0.05)
    assert handler.closed == [link]
    await srv.stop()


async def test_cloud_down_serves_locally_then_probe_success_hands_back() -> None:
    cloud = FakeCloud()
    port = await cloud.start()
    await cloud.stop()                       # port now closed: cloud "down"
    handler = Handler()
    srv = await start(handler, cloud_port=port)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("0A1B2C3D4E01"))
    (connack,) = await read_frames(r, 1)
    assert connack.type == mqtt.PacketType.CONNACK
    assert handler.opened[0].mode is Mode.LOCAL
    cloud2 = FakeCloud()
    await cloud2.start(port)                 # the cloud is back
    assert await closed_by_peer(r, limit=3.0), "device must be dropped to reconnect into relay"
    await srv.stop()
    await cloud2.stop()


async def test_relay_is_frame_aligned_with_concurrent_injects() -> None:
    cloud = FakeCloud()
    port = await cloud.start()
    handler = Handler()
    srv = await start(handler, cloud_port=port)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("0A1B2C3D4E01"))
    await asyncio.wait_for(cloud.connected.wait(), 2)
    (connack,) = await read_frames(r, 1)                 # the cloud's CONNACK, relayed
    assert connack.raw == mqtt.encode_connack()
    link = handler.opened[0]
    assert link.mode is Mode.RELAY
    # the device's CONNECT reaches the cloud unchanged, then its PUBLISH
    up = mqtt.encode_publish("SF/GGS/CB/API/UP/0A1B2C3D4E01", b'{"method":"getDevSta"}')
    w.write(up)
    await asyncio.sleep(0.1)
    assert [f.raw for f in cloud.frames[:2]] == [connect_frame("0A1B2C3D4E01"), up]
    assert handler.device[0].payload == b'{"method":"getDevSta"}'
    # the cloud sends one large frame in 7-byte chunks while the hub injects frames
    big = mqtt.encode_publish("SF/GGS/CB/API/DOWN/0A1B2C3D4E01",
                              json.dumps({"method": "setConfigField", "pad": "x" * 3000}).encode())
    injected = [mqtt.encode_publish("SF/GGS/CB/API/DOWN/X", f'{{"i":{i}}}'.encode())
                for i in range(20)]
    assert cloud.writer is not None

    async def push() -> None:
        assert cloud.writer is not None
        for i in range(0, len(big), 7):
            cloud.writer.write(big[i:i + 7])
            await cloud.writer.drain()
            await asyncio.sleep(0)

    async def inject() -> None:
        for frame in injected:
            assert link.send_to_device(frame)
            await asyncio.sleep(0)

    await asyncio.gather(push(), inject())
    frames = await read_frames(r, 21)
    raws = [f.raw for f in frames]
    assert big in raws and sorted(raws) == sorted([big, *injected])
    assert handler.cloud and handler.cloud[0].payload == mqtt.decode_publish(frames[raws.index(big)]).payload
    await srv.stop()
    await cloud.stop()


async def test_oversized_relayed_frame_closes_the_connection() -> None:
    cloud = FakeCloud()
    port = await cloud.start()
    handler = Handler()
    srv = await start(handler, cloud_port=port)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("0A1B2C3D4E01"))
    await asyncio.wait_for(cloud.connected.wait(), 2)
    w.write(b"\x30" + mqtt.encode_remaining_length(10_000_000))  # 10 MB announced
    assert await closed_by_peer(r)
    await asyncio.sleep(0.05)
    assert handler.closed
    await srv.stop()
    await cloud.stop()


async def test_reconnect_from_same_address_replaces_the_old_link() -> None:
    handler = Handler()
    srv = await start(handler, block_cloud=True)
    port = srv.sockets[0][1]
    r1, w1 = await asyncio.open_connection("127.0.0.1", port)
    w1.write(connect_frame("0A1B2C3D4E01"))
    await read_frames(r1, 1)
    r2, w2 = await asyncio.open_connection("127.0.0.1", port)
    w2.write(connect_frame("0A1B2C3D4E01"))
    await read_frames(r2, 1)
    assert await closed_by_peer(r1)
    await asyncio.sleep(0.05)
    assert handler.closed == []              # the new link owns the session (invariant 3)
    assert srv.registry.get("0a1b2c3d4e01") is handler.opened[1]
    await srv.stop()


async def test_device_tls_leg_with_the_bundled_certificate() -> None:
    handler = Handler()
    server_ctx = tls.server_context(str(CERTS / "server.pem"), str(CERTS / "server_key.pem"))
    srv = await start(handler, block_cloud=True, server_ssl=server_ctx)
    client = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)     # like the devices: no strict X.509
    client.load_verify_locations(cafile=str(CERTS / "ca.pem"))
    client.check_hostname = False
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1], ssl=client)
    w.write(connect_frame("0A1B2C3D4E01"))
    (connack,) = await read_frames(r, 1)
    assert connack.raw == mqtt.encode_connack()
    w.close()
    await srv.stop()


class _Claim:
    def __init__(self, mac: str, ip: str, last_rx: float = 0.0) -> None:
        self.mac, self.peer_ip, self.last_rx, self.closed = mac, ip, last_rx, False

    def close(self) -> None:
        self.closed = True


def test_takeover_policy() -> None:
    now = [100.0]
    reg = SessionRegistry(lambda: now[0], stale_after=90.0)
    first = _Claim("m", "10.0.0.2", last_rx=99.0)
    assert reg.claim(first) is None
    with pytest.raises(TakeoverRejected):
        reg.claim(_Claim("m", "10.0.0.66"))              # other address, first alive
    assert not first.closed and reg.get("m") is first
    same = _Claim("m", "10.0.0.2")
    assert reg.claim(same) is first and first.closed       # same address: reconnect
    now[0] = 1000.0                                         # `same` silent for > 90 s
    other = _Claim("m", "10.0.0.66")
    assert reg.claim(other) is same and same.closed
    assert not reg.release(same) and reg.release(other)     # only the owner releases


async def test_local_mode_stops_on_a_socket_that_died_with_etimedout() -> None:
    """invariant_04_local_mode_stops_on_etimedout (GHSA-h3xj-44pw-qmj9)."""
    srv = TransportServer(Handler(), TransportConfig(limits=FAST), None, upstream_ctx(),
                          block_cloud=True)
    reader = asyncio.StreamReader()
    reader.set_exception(TimeoutError(60, "Operation timed out"))

    class W:
        def write(self, data: bytes) -> None: ...

        async def drain(self) -> None: ...

    link = DeviceLink("0A1B2C3D4E01", "10.0.0.2", lambda: 0.0, OutboundQueue(W(), "t"))
    await ends_within(srv._local(link, reader, mqtt.FrameReader(), []), 1.0)


async def test_outbound_queue_closes_when_the_peer_does_not_read() -> None:
    class Stuck:
        def write(self, data: bytes) -> None: ...

        async def drain(self) -> None:
            await asyncio.sleep(3600)

    q = OutboundQueue(Stuck(), "t", limit=3)
    task = asyncio.ensure_future(q.run())
    await asyncio.sleep(0)
    results = [q.put(b"x") for _ in range(10)]
    assert results[:3] == [True] * 3 and results[-1] is False and q.closed
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task



# ── audit C5 / C6 / C12: limits, loop guard, refusing cloud ────────────────────────────────


def _device_tls() -> ssl.SSLContext:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


async def test_connections_without_connect_are_capped() -> None:
    limits = LinkLimits(connect_timeout=3.0, upstream_timeout=1.0, probe_interval=0.2,
                        idle_read_timeout=0.1, max_pending=2)
    srv = await start(Handler(), block_cloud=True, limits=limits)
    port = srv.sockets[0][1]
    held = [await asyncio.open_connection("127.0.0.1", port) for _ in range(2)]
    await asyncio.sleep(0.05)
    r, w = await asyncio.open_connection("127.0.0.1", port)
    assert await closed_by_peer(r, limit=1.0), "a third silent connection must be dropped"
    for _, hw in held:
        hw.close()
    w.close()
    await srv.stop()


async def test_client_id_that_is_not_a_mac_gets_no_cloud_leg() -> None:
    cloud = FakeCloud()
    port = await cloud.start()
    handler = Handler()
    srv = await start(handler, cloud_port=port)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("mosquitto-sub-4711"))
    (connack,) = await read_frames(r, 1)
    assert connack.raw == mqtt.encode_connack()
    assert handler.opened[0].mode is Mode.LOCAL and not cloud.connected.is_set()
    w.close()
    await srv.stop()
    await cloud.stop()


class _Forwarder:
    """A plain TCP port forward (like a NAT redirect 8883 -> the bridge's port)."""

    def __init__(self, target: int) -> None:
        self.target = target
        self.server: asyncio.Server | None = None
        self.count = 0

    async def start(self) -> int:
        self.server = await asyncio.start_server(self._client, "127.0.0.1", 0)
        return int(self.server.sockets[0].getsockname()[1])

    async def _client(self, r: asyncio.StreamReader, w: asyncio.StreamWriter) -> None:
        self.count += 1
        tr, tw = await asyncio.open_connection("127.0.0.1", self.target)

        async def pipe(src: asyncio.StreamReader, dst: asyncio.StreamWriter) -> None:
            with contextlib.suppress(OSError):
                while data := await src.read(65536):
                    dst.write(data)
                    await dst.drain()
            dst.close()

        await asyncio.gather(pipe(r, tw), pipe(tr, w))

    async def stop(self) -> None:
        if self.server is not None:
            self.server.close()
            await asyncio.wait_for(self.server.wait_closed(), 2)


async def test_upstream_redirected_back_to_the_bridge_on_another_port_is_served_locally() -> None:
    """C6, second guard: the leg reaches our listener through a redirect (another port, so the
    address guard can not see it); its CONNECT carries a client id whose CONNECT is in flight,
    so it is refused, the leg ends without CONNACK and the device is served locally (C12)."""
    handler = Handler()
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        bridge_port = int(probe.getsockname()[1])
    fwd = _Forwarder(bridge_port)
    cfg = TransportConfig(listen_host="127.0.0.1", listen_port=bridge_port,
                          upstream_host="127.0.0.1", upstream_port=await fwd.start(), limits=FAST)
    server_ctx = tls.server_context(str(CERTS / "server.pem"), str(CERTS / "server_key.pem"))
    srv = TransportServer(handler, cfg, server_ctx, upstream_ctx())
    await srv.start()
    r, w = await asyncio.open_connection("127.0.0.1", bridge_port, ssl=_device_tls())
    w.write(connect_frame("0A1B2C3D4E01"))
    (connack,) = await read_frames(r, 1)
    assert connack.raw == mqtt.encode_connack()
    await _wait_for(lambda: len(handler.opened) >= 1)
    assert len(handler.opened) == 1 and handler.opened[0].mode is Mode.LOCAL
    assert fwd.count == 1, "the loop was not cut at the first hop"
    w.close()
    await srv.stop()
    await fwd.stop()


class _MaintenanceCloud(FakeCloud):
    """TLS works; the broker refuses sessions (CONNACK 3) until ``refuse`` is cleared."""

    def __init__(self) -> None:
        super().__init__()
        self.refuse = True
        self.connects = 0

    async def _client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        fr = mqtt.FrameReader()
        with contextlib.suppress(ConnectionError, ssl.SSLError):
            while data := await reader.read(65536):
                for frame in fr.feed(data):
                    if frame.type == mqtt.PacketType.CONNECT:
                        self.connects += 1
                        writer.write(mqtt.encode_connack(3 if self.refuse else 0))
                        if self.refuse:
                            await writer.drain()
                            writer.close()
                            return


async def test_refused_session_is_probed_at_mqtt_level_and_handed_back() -> None:
    """C12: while the broker refuses sessions the device stays local (a TLS probe would hand it
    back every probe interval); once the broker accepts, the device is dropped to reconnect."""
    cloud = _MaintenanceCloud()
    port = await cloud.start()
    srv = await start(Handler(), cloud_port=port)
    r, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])
    w.write(connect_frame("0A1B2C3D4E01"))
    (connack,) = await read_frames(r, 1)
    assert connack.raw == mqtt.encode_connack()
    assert not await closed_by_peer(r, limit=0.7), "handed back to a cloud that still refuses"
    assert cloud.connects >= 3                            # the leg plus MQTT-level probes
    cloud.refuse = False
    assert await closed_by_peer(r, limit=2.0), "not handed back once the broker accepts"
    w.close()
    await srv.stop()
    await cloud.stop()
