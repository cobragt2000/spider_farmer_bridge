"""Audit (core): lifecycle of the transport and the hub's per-session work.

Regression tests: each pinned an AUDIT-C finding as a strict xfail until it was fixed.
See audit/1-core.md and audit/OPEN-LIVE.md.
"""
from __future__ import annotations

import asyncio
import json
import time

import pytest

from custom_components.sf.core.api import Command
from custom_components.sf.core.protocol.envelope import parse_message
from custom_components.sf.core.protocol.pending import PendingTable
from custom_components.sf.core.transport import tls
from tests.core import fixtures as fx
from tests.core.hubkit import connect, detect, make_hub
from tests.core.test_transport import CERTS, Handler, start


@pytest.fixture
def _sockets(socket_enabled: None) -> None:
    """The HA test plugin blocks sockets; the transport test needs loopback sockets."""


@pytest.mark.usefixtures("_sockets")
async def test_stop_does_not_wait_for_a_client_stuck_in_the_tls_handshake() -> None:
    server_ctx = tls.server_context(str(CERTS / "server.pem"), str(CERTS / "server_key.pem"))
    srv = await start(Handler(), block_cloud=True, server_ssl=server_ctx)
    _, w = await asyncio.open_connection("127.0.0.1", srv.sockets[0][1])   # never says hello
    await asyncio.sleep(0.1)
    started = time.monotonic()
    stop = asyncio.ensure_future(srv.stop())
    done, _ = await asyncio.wait({stop}, timeout=3.0)
    elapsed = time.monotonic() - started
    w.close()                     # let the handshake fail so the test cleans up
    await stop
    assert stop in done, f"stop() still blocked after {elapsed:.1f} s (measured: ~60 s)"


async def test_connect_reads_survive_a_reconnect_right_after_detection() -> None:
    hub, _ = make_hub()                       # initial delay 0, pauses 0
    try:
        old = connect(hub, fx.MAC_RAW)
        detect(hub, old)                      # type known -> connect poll task spawned
        old.closed = True                     # the connection drops ...
        # The new connection is claimed at once but link_opened() only follows after the cloud
        # leg is up (up to 8 s); meanwhile the poll task sees "not connected" and gives up.
        await asyncio.sleep(0.005)
        new = connect(hub, fx.MAC_RAW)        # ... and the device is back, session kept
        await asyncio.sleep(0.3)
        reads = new.reads()
        missing = [m for m in ("light", "light2", "fan", "blower", "heater", "humidifier",
                               "dehumidifier") if ["device", m] not in reads]
        assert not missing, f"never read after the reconnect: {missing}; sent: {reads}"
    finally:
        await hub.stop()


def test_answer_with_a_foreign_msg_id_is_not_ours() -> None:
    table = PendingTable(lambda: 0.0)
    table.add({"method": "getConfigFile", "pid": fx.MAC_RAW, "msgId": "1795000000000aaaaaaaa",
               "uid": ""})
    # The device echoes msgId (capture 2026-11-20); this one answers the SF app via the cloud.
    app_answer = parse_message(json.dumps({"method": "getConfigFile", "msgId": "APP-4711",
                                           "code": 500, "msg": "busy", "data": {}}).encode())
    assert app_answer is not None
    assert table.match(app_answer) is None, "our request was consumed (and 'rejected')"


async def test_disconnect_during_read_and_wait_returns_a_result() -> None:
    hub, _ = make_hub(quiet=True)                 # read_timeout 0.2 s, no responder
    try:
        link = connect(hub, fx.MAC_RAW)
        detect(hub, link)
        task = asyncio.ensure_future(hub.execute(Command(link.mac, "env_temp_day", None, "75")))
        await asyncio.sleep(0.02)                 # the ["target"] read is out, execute waits
        hub.link_closed(link)                     # the device drops
        try:
            res = await task
        except asyncio.CancelledError:
            res = None                            # this task itself was never cancelled
        assert asyncio.current_task().cancelling() == 0  # type: ignore[union-attr]
        assert res is not None and not res.ok, "CancelledError escaped Hub.execute"
    finally:
        await hub.stop()
