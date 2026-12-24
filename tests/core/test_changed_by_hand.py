"""A command must not undo what somebody did on the controller itself or in the SF app.

Writes send the whole block, built on the one we have on file. That one is read at connect, after our
own writes and every ten minutes, so a level turned up on the controller's own screen went back to the
old one with the next on/off from Home Assistant. Now a live frame that shows a new on/off, level or
mode makes the next command read the block again, and what the app writes through the cloud leg is
taken over at once.
"""
from __future__ import annotations

import asyncio
import copy
import json
from typing import Any

import pytest

from custom_components.sf.core import poller
from custom_components.sf.core.api import Command, ResultStatus
from custom_components.sf.core.store import ConfigStore, module_key
from custom_components.sf.core.wire import mqtt

from .hubkit import FakeLink, Listener, device_frame, make_hub
from .hubkit import connect as open_link

CB = "0A1B2C3D4E01"
STRIP = "0A1B2C3D4E05"
TIMES = [{"enabled": 1, "weekmask": 127, "startTime": 28800, "endTime": 72000}]
PANEL = {
    "light": {"modeType": 0, "mOnOff": 1, "mLevel": 60, "timePeriod": TIMES},
    "blower": {"modeType": 0, "mOnOff": 1, "mLevel": 50, "minSpeed": 0, "timePeriod": TIMES},
    "fan": {"modeType": 0, "mOnOff": 1, "mLevel": 5, "shakeLevel": 3, "timePeriod": TIMES},
    "heater": {"modeType": 3, "mOnOff": 1, "mLevel": 4, "timePeriod": TIMES},
}


class Controller:
    """Holds its configuration, answers reads and applies writes like the real one."""

    def __init__(self, hub: Any, client_id: str, blocks: dict[str, Any], base: list[str]) -> None:
        self.hub, self.base, self.blocks = hub, base, copy.deepcopy(blocks)
        self.link: FakeLink = open_link(hub, client_id)
        self.link.responder = self
        self.silent = False

    def __call__(self, req: dict[str, Any]) -> dict[str, Any] | None:
        path, reply = req.get("params", {}).get("keyPath"), {"method": req["method"], "msgId": req["msgId"]}
        if req["method"] == "getConfigField":
            if self.silent:
                return None
            value = self.blocks if path == ["outlet"] else self.blocks.get(path[-1])
            return {**reply, "data": {} if value is None else {path[-1]: copy.deepcopy(value)}}
        if req["method"] == "setConfigField":
            self.blocks[path[-1]] = copy.deepcopy(req["params"][path[-1]])
            return {**reply, "data": {}}
        return None

    def live(self, short: bool = False) -> None:
        """A getDevSta; ``short``: with ``on``/``level`` only."""
        d = {k: {"on": b["mOnOff"], **({"level": b["mLevel"] * b["mOnOff"]} if "mLevel" in b else {}),
                 **({} if short else {q: b[q] for q in ("mOnOff", "mLevel", "modeType") if q in b})}
             for k, b in self.blocks.items()}
        data = {"outlet": d} if self.base == ["outlet"] else {"sensor": {"temp": 24.5, "humi": 61.0}, **d}
        device_frame(self.hub, self.link, {"method": "getDevSta", "data": data})

    def reads(self) -> int:
        return self.link.methods().count("getConfigField")


async def start(client_id: str = CB, blocks: dict[str, Any] | None = None,
                base: list[str] | None = None) -> tuple[Any, Listener, Controller]:
    hub, seen = make_hub(quiet=True)
    dev = Controller(hub, client_id, blocks or PANEL, base or ["device"])
    for _ in range(4):
        dev.live()
    for step in poller.connect_plan(hub.sessions[dev.link.mac].device_type, sync_time=False):
        await hub._send_step(hub.sessions[dev.link.mac], step.__class__(step.kind, step.key_path, 0.0))
    await asyncio.sleep(0)
    dev.live()
    return hub, seen, dev


async def send(hub: Any, dev: Controller, field: str, value: str, sub: str | None = None) -> None:
    res = await hub.execute(Command(dev.link.mac, field, sub, value))
    assert res.status is ResultStatus.SENT, res
    await asyncio.sleep(0)


@pytest.mark.parametrize("short", [False, True])
@pytest.mark.parametrize(("module", "level"), [("blower", 80), ("fan", 9), ("light", 35)])
async def test_a_level_set_on_the_controller_survives_off_and_on(module: str, level: int, short: bool) -> None:
    hub, _, dev = await start()
    dev.blocks[module]["mLevel"] = level                     # turned up on the controller's screen
    dev.live(short)
    await send(hub, dev, module, "OFF")
    await send(hub, dev, module, "ON")
    assert (dev.blocks[module]["mOnOff"], dev.blocks[module]["mLevel"]) == (1, level)
    await hub.stop()


async def test_a_mode_and_its_times_set_on_the_controller_survive() -> None:
    hub, _, dev = await start()
    dev.blocks["blower"].update(modeType=1, timePeriod=[{**TIMES[0], "startTime": 3600}])
    dev.live()
    await send(hub, dev, "blower", "3", "standby_speed")
    assert dev.blocks["blower"]["modeType"] == 1
    assert dev.blocks["blower"]["timePeriod"][0]["startTime"] == 3600
    assert dev.blocks["blower"]["minSpeed"] == 3
    await hub.stop()


async def test_an_outlet_switched_on_the_strip_survives() -> None:
    plugs = {f"O{n}": {"modeType": 0, "mOnOff": 0, "timePeriod": TIMES} for n in range(1, 6)}
    hub, _, dev = await start(STRIP, plugs, ["outlet"])
    await send(hub, dev, "outlet_2", "OFF")                  # the block is on file now
    await asyncio.sleep(0.03)
    dev.blocks["O2"].update(modeType=1, mOnOff=1)
    dev.live()
    await send(hub, dev, "outlet_2", "Heating", "temp_device")
    assert (dev.blocks["O2"]["modeType"], dev.blocks["O2"]["mOnOff"], dev.blocks["O2"]["tempAdd"]) == (1, 1, 1)
    await hub.stop()


async def test_no_extra_read_while_nothing_changed() -> None:
    hub, _, dev = await start()
    before = dev.reads()
    for _ in range(5):
        dev.live()
    await send(hub, dev, "blower", "70", "percentage")       # no wait for a read either
    assert dev.reads() == before
    await hub.stop()


async def test_what_always_differs_costs_one_read_only() -> None:
    """A heater's live level pulses, a dimmed lamp reports its output: no read before every command."""
    hub, _, dev = await start()
    frame = {"light": {"on": 1, "level": 20, "mOnOff": 1, "mLevel": 20, "modeType": 0}}
    for _ in range(3):
        device_frame(hub, dev.link, {"method": "getDevSta", "data": frame})
        store = hub.sessions[dev.link.mac].store.config
        if not store.is_loaded(module_key("light")):
            await send(hub, dev, "light", "ON")
            await asyncio.sleep(0.03)                        # its confirm read
    assert store.is_loaded(module_key("light"))
    await hub.stop()


async def test_our_own_write_is_not_taken_for_a_change_by_hand() -> None:
    """Live frames lag behind a write; they must not make the next one wait."""
    hub, _, dev = await start()
    old = copy.deepcopy(dev.blocks)
    await send(hub, dev, "blower", "70", "percentage")
    new, dev.blocks = dev.blocks, old
    dev.live()                                               # still the old level
    dev.blocks = new
    assert hub.sessions[dev.link.mac].store.config.is_loaded(module_key("blower"))
    await hub.stop()


async def test_a_controller_that_does_not_answer_is_still_commanded() -> None:
    hub, _, dev = await start()
    dev.blocks["blower"]["mLevel"] = 80
    dev.live()
    dev.silent = True
    await send(hub, dev, "blower", "OFF")
    assert dev.blocks["blower"]["mOnOff"] == 0
    await hub.stop()


async def _app_writes(hub: Any, dev: Controller, path: list[str], value: Any) -> None:
    msg = {"method": "setConfigField", "msgId": "1700000000000", "pid": dev.link.client_id, "uid": "u1",
           "params": {"keyPath": path, path[-1]: value}}
    hub.cloud_publish(dev.link, mqtt.Publish(f"SF/GGS/CB/API/DOWN/{dev.link.client_id}",
                                             json.dumps(msg).encode(), 0, False, False, None))
    if path[-1] in dev.blocks:
        dev.blocks[path[-1]] = copy.deepcopy(value)


async def test_a_command_right_after_the_app_keeps_what_the_app_did() -> None:
    hub, _, dev = await start()
    await _app_writes(hub, dev, ["device", "blower"], {**PANEL["blower"], "mLevel": 90, "minSpeed": 7})
    await send(hub, dev, "blower", "OFF")
    assert dev.blocks["blower"] == {**PANEL["blower"], "mOnOff": 0, "mLevel": 90, "minSpeed": 7}
    plugs = {f"O{n}": {"modeType": 0, "mOnOff": 0, "timePeriod": TIMES} for n in range(1, 6)}
    hub2, _, strip = await start(STRIP, plugs, ["outlet"])
    await _app_writes(hub2, strip, ["outlet", "O3"], {**plugs["O3"], "modeType": 1})
    await send(hub2, strip, "outlet_3", "Exhaust", "co2_device")
    assert strip.blocks["O3"]["modeType"] == 1
    await hub.stop()
    await hub2.stop()


def test_folding_a_path() -> None:
    cs = ConfigStore(lambda: 0.0)
    cs.load("plan", {"enabled": 0, "stage": [1, 2]}, "getConfigFile")
    cs.fold_path(("plan", "enabled"), 1)
    assert cs.copy_of("plan") == {"enabled": 1, "stage": [1, 2]}
    cs.fold_path(("device", "light"), {"mLevel": 5})         # never read: nothing to build on
    assert not cs.is_loaded("device/light")
    cs.load("device/light", {"mLevel": 60, "modeType": 1}, "getConfigField")
    cs.fold_path(("device", "light"), {"mLevel": 5})         # a partial block keeps the rest
    assert cs.copy_of("device/light") == {"mLevel": 5, "modeType": 1}


async def test_doubt_ends_with_an_answer_a_write_or_no_answer() -> None:
    cs = ConfigStore(lambda: 0.0)
    cs.doubt("device/light")                                 # unknown: nothing to doubt
    cs.load("device/light", {"mLevel": 60}, "getConfigField")
    assert cs.is_loaded("device/light")
    cs.doubt("device/light")
    assert not cs.is_loaded("device/light") and not await cs.wait_loaded("device/light", 0.01)
    cs.load("device/light", {"mLevel": 61}, "getConfigField")
    assert cs.is_loaded("device/light")
    cs.doubt("device/light")
    cs.fold("device/light", {"mLevel": 62})
    assert cs.is_loaded("device/light")
    cs.doubt("device/light")                                 # not re-read since our write
    assert cs.is_loaded("device/light")
    cs.load("device/light", {"mLevel": 62}, "getConfigField", cs.generation)
    cs.doubt("device/light")
    cs.trust(["device/light"])
    assert cs.is_loaded("device/light")
