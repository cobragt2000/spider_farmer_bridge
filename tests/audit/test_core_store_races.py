"""Audit (core): the ConfigStore can be put back to an older state than the device has.

Regression tests: each pinned an AUDIT-C finding as a strict xfail until it was fixed.
See audit/1-core.md and audit/OPEN-LIVE.md.
"""
from __future__ import annotations

import asyncio
import copy
from collections.abc import AsyncIterator
from typing import Any

import pytest

from custom_components.sf.core.api import Command, RefusalReason
from custom_components.sf.core.hub import Hub
from tests.core import fixtures as fx
from tests.core.hubkit import FakeLink, Listener, connect, detect, device_frame, make_hub


@pytest.fixture
async def quiet_hub() -> AsyncIterator[tuple[Hub, Listener]]:
    hub, listener = make_hub(quiet=True)          # confirm_delay 0.01 s, no connect poll
    try:
        yield hub, listener
    finally:
        await hub.stop()


def _target_answer(msg_id: str | None, target: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"method": "getConfigField", "data": {"target": copy.deepcopy(target)}}
    if msg_id is not None:
        out["msgId"] = msg_id
    return out


async def test_poll_answer_that_predates_a_write_does_not_undo_it(
        quiet_hub: tuple[Hub, Listener]) -> None:
    hub, _ = quiet_hub
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    s = hub.sessions[link.mac]
    device_frame(hub, link, _target_answer(None, fx.TARGET))          # block loaded
    # The 600 s poll (or any confirm read) asks for ["target"] ...
    read = s.request("getConfigField", {"keyPath": ["target"]})
    assert s.send(read)
    # ... the user changes the CO2 day target before the answer arrives ...
    assert (await hub.execute(Command(link.mac, "env_co2_day", None, "900"))).ok
    # ... the device answers the read with the state it had when it processed the read.
    device_frame(hub, link, _target_answer(read["msgId"], fx.TARGET))
    # The next unrelated target edit is built on that older state.
    assert (await hub.execute(Command(link.mac, "env_humi_day", None, "70"))).ok
    sent = link.sent[-1]["params"]["target"]
    assert sent["humi"]["targetDay"] == 70.0
    assert sent["co2"]["targetDay"] == 900.0, "the earlier CO2 write was reverted on the device"


async def test_own_confirm_read_does_not_undo_a_later_write(
        quiet_hub: tuple[Hub, Listener]) -> None:
    hub, _ = quiet_hub
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    device_frame(hub, link, _target_answer(None, fx.TARGET))
    assert (await hub.execute(Command(link.mac, "env_temp_day", None, "80"))).ok    # write A
    after_a = copy.deepcopy(link.sent[-1]["params"]["target"])
    await asyncio.sleep(0.05)                                                        # confirm read out
    confirm = link.sent[-1]
    assert confirm["method"] == "getConfigField" and confirm["params"]["keyPath"] == ["target"]
    assert (await hub.execute(Command(link.mac, "env_co2_day", None, "900"))).ok    # write B
    # The device processed the confirm read before write B: it answers with "A only".
    device_frame(hub, link, _target_answer(confirm["msgId"], after_a))
    assert (await hub.execute(Command(link.mac, "env_humi_day", None, "70"))).ok    # write C
    sent = link.sent[-1]["params"]
    assert sent["target"]["co2"]["targetDay"] == 900.0, "write B was reverted by write C"


class _QueueFullLink(FakeLink):
    """A link whose outbound queue refuses writes (full / closing), like OutboundQueue.put()."""

    refuse_writes = False

    def send_to_device(self, frame: bytes) -> bool:
        if self.refuse_writes and b"setConfigField" in frame:
            return False
        return super().send_to_device(frame)


async def test_refused_write_leaves_the_store_unchanged(quiet_hub: tuple[Hub, Listener]) -> None:
    hub, _ = quiet_hub
    link = _QueueFullLink(fx.MAC_RAW)
    link.hub = hub
    hub.link_opened(link)
    detect(hub, link)
    device_frame(hub, link, _target_answer(None, fx.TARGET))
    link.refuse_writes = True
    res = await hub.execute(Command(link.mac, "env_temp_day", None, "95"))   # 35 °C
    assert res.reason is RefusalReason.SEND_FAILED                         # HA shows an error
    # The device reconnects from the same address; the hub keeps the session and its store.
    new = connect(hub, fx.MAC_RAW)
    assert (await hub.execute(Command(link.mac, "env_humi_day", None, "70"))).ok
    sent = new.sent[-1]["params"]["target"]
    assert sent["temp"]["targetDay"] == fx.TARGET["temp"]["targetDay"], (
        "the refused 35 °C day target reached the device with the humidity write")


async def test_concurrent_read_and_wait_answer_after_both_writes_does_not_undo_them(
        quiet_hub: tuple[Hub, Listener]) -> None:
    """AUDIT-C1, concurrent path: two commands read the unloaded block at the same time; the
    second read's answer arrives after both writes were folded and must not replace them."""
    hub, _ = quiet_hub
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    first = asyncio.ensure_future(hub.execute(Command(link.mac, "env_co2_day", None, "900")))
    second = asyncio.ensure_future(hub.execute(Command(link.mac, "env_humi_day", None, "70")))
    await asyncio.sleep(0.01)
    reads = [r for r in link.sent if r["method"] == "getConfigField"]
    assert [r["params"]["keyPath"] for r in reads] == [["target"], ["target"]]
    device_frame(hub, link, _target_answer(reads[0]["msgId"], fx.TARGET))   # wakes both
    assert (await first).ok and (await second).ok
    device_frame(hub, link, _target_answer(reads[1]["msgId"], fx.TARGET))   # late, pre-write
    assert (await hub.execute(Command(link.mac, "env_temp_night", None, "68"))).ok
    sent = link.sent[-1]["params"]["target"]
    assert sent["co2"]["targetDay"] == 900.0 and sent["humi"]["targetDay"] == 70.0


async def test_a_read_sent_after_the_write_is_taken(quiet_hub: tuple[Hub, Listener]) -> None:
    """The guard only drops answers older than the write: the device's word after it wins."""
    hub, _ = quiet_hub
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    s = hub.sessions[link.mac]
    device_frame(hub, link, _target_answer(None, fx.TARGET))
    assert (await hub.execute(Command(link.mac, "env_co2_day", None, "900"))).ok
    read = s.request("getConfigField", {"keyPath": ["target"]})
    assert s.send(read)
    changed = copy.deepcopy(fx.TARGET)
    changed["co2"]["targetDay"] = 950.0                  # e.g. changed in the app meanwhile
    device_frame(hub, link, _target_answer(read["msgId"], changed))
    assert s.store.config.copy_of("target")["co2"]["targetDay"] == 950.0
    # An unattributable answer (no request of ours) after a write is ignored until then.
    assert (await hub.execute(Command(link.mac, "env_co2_day", None, "800"))).ok
    device_frame(hub, link, _target_answer("APP-REQUEST", changed))
    assert s.store.config.copy_of("target")["co2"]["targetDay"] == 800.0
