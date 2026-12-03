"""Audit (core): plan cache replaced by a partial config file; outlet routing trusts any "panel".

Regression tests: each pinned an AUDIT-C finding as a strict xfail until it was fixed.
See audit/1-core.md and audit/OPEN-LIVE.md.
"""
from __future__ import annotations

import copy

from custom_components.sf.core.api import Command, WritePlan
from tests.core import fixtures as fx
from tests.core.hubkit import connect, detect, device_frame, make_hub


async def test_partial_config_file_does_not_forget_the_plan() -> None:
    hub, _ = make_hub(quiet=True)
    try:
        link = connect(hub, fx.MAC_RAW)
        detect(hub, link)
        device_frame(hub, link, {"method": "getConfigFile",
                                 "data": {"configFile": {"plan": copy.deepcopy(fx.PLAN),
                                                         "target": fx.TARGET}}})
        # A config file without "plan" (shape used by the baseline's own tests, e.g.
        # cb/calibration__calibration_and_substrate_read; or the answer to an app request).
        device_frame(hub, link, {"method": "getConfigFile",
                                 "data": {"configFile": {"device": {"fan": fx.MODULES["fan"]}}}})
        res = await hub.execute(WritePlan(link.mac, [{"stageId": 12, "label": "Bloom"}], True))
        assert res.ok
        (stage,) = link.sent[-1]["params"]["plan"]["stage"]
        assert stage["stageId"] == 12, "the running stage got a new id"
        assert stage.get("light1") == fx.PLAN["stage"][1]["light1"], "stage light schedule dropped"
    finally:
        await hub.stop()


async def test_an_unrelated_client_cannot_capture_a_strips_outlet_commands() -> None:
    hub, _ = make_hub(quiet=True)
    try:
        strip = connect(hub, "0A1B2C3D4F01", "192.0.2.20")
        detect(hub, strip, {"outlet": {f"O{n}": {"on": 0} for n in range(1, 6)}})
        # Some other LAN client connects with an invented id and reports a ps5 block.
        rogue = connect(hub, "DEADBEEF0001", "192.0.2.99")
        detect(hub, rogue, {"sensor": {"temp": 20.0}, "ps5": {"O1": {"on": 1}}})
        rogue.responder = lambda req: ({"method": "getConfigField", "msgId": req["msgId"],
                                        "data": {"ps5": fx.STRIP_BLOCK}}
                                       if req["method"] == "getConfigField" else None)
        await hub.execute(Command(strip.mac, "outlet_2", None, "ON"))
        assert not [r for r in rogue.sent if r["method"].startswith("set")], (
            "the strip's outlet command was sent to the rogue 'panel'")
    finally:
        await hub.stop()
