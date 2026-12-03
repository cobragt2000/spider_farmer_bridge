"""Audit (core): command builders that can put an invalid or incomplete block on the wire.

Regression tests: each pinned an AUDIT-C finding as a strict xfail until it was fixed.
See audit/1-core.md and audit/OPEN-LIVE.md.
"""
from __future__ import annotations

from custom_components.sf.core import commands as cm
from custom_components.sf.core import store as st
from custom_components.sf.core.api import Command, WritePlan
from custom_components.sf.core.protocol import envelope
from tests.core import fixtures as fx
from tests.core.hubkit import config_responder, connect, detect, make_hub

# ── AUDIT-C3: set_outlet_schedule sends an incomplete outlet object ─────────────────────────


def test_outlet_schedule_write_is_a_complete_object() -> None:
    cs = fx.loaded_store()
    # A Manual outlet reports a minimal object (baseline CH:778 comment, v3.19.131).
    cs.load(st.OUTLET, {"O1": {"modeType": 0, "mOnOff": 1}}, "getConfigField")
    ctx = fx.context(cs)
    mode_write = cm.build_command("outlet_1_mode", None, "Time Slot", ctx)
    assert isinstance(mode_write, cm.Write) and "cycleTime" in mode_write.params["O1"]
    res = cm.build_outlet_schedule(1, [{"start": "06:00", "end": "18:00"}], ctx)
    assert isinstance(res, cm.Write)
    obj = res.params["O1"]
    assert obj["modeType"] == 1 and len(obj["timePeriod"]) == 12
    assert "cycleTime" in obj, "Time Slot write without cycleTime (firmware reverts to Manual)"


# ── AUDIT-C4: non-finite numbers ────────────────────────────────────────────────────────────


def test_nan_target_is_refused_not_sent() -> None:
    # HA's number.set_value accepts "nan": NaN < min and NaN > max are both False.
    res = cm.build_command("env_humi_day", None, "nan", fx.context())
    if isinstance(res, cm.Write):
        frame = envelope.encode_request("CB", fx.MAC_RAW, {"method": res.method,
                                                            "params": res.params})
        assert b"NaN" not in frame, "invalid JSON (NaN) would be sent to the controller"
    assert isinstance(res, cm.Refuse)


def test_infinite_value_is_refused_not_raised() -> None:
    res = cm.build_command("light", "ppfd_target", "inf", fx.context())
    assert isinstance(res, cm.Refuse)


async def test_bad_plan_value_is_refused_not_raised() -> None:
    hub, _ = make_hub(quiet=True)
    try:
        link = connect(hub, fx.MAC_RAW)
        detect(hub, link)
        link.responder = config_responder({}, {"plan": fx.PLAN, "target": fx.TARGET})
        res = await hub.execute(WritePlan(link.mac, [{"stageId": 11,
                                                      "light1": {"ts_bri": "high"}}], True))
        assert not res.ok
    finally:
        await hub.stop()


async def test_hub_execute_never_raises_for_a_bad_value() -> None:
    hub, _ = make_hub(quiet=True)
    try:
        link = connect(hub, fx.MAC_RAW)
        detect(hub, link)
        link.responder = config_responder({"heater": fx.MODULES["heater"]})
        res = await hub.execute(Command(link.mac, "heater", "auto_gear", "1e999"))
        assert not res.ok
    finally:
        await hub.stop()


# ── AUDIT-C15: outlet on/off writes values that were never read ────────────────────────────


def test_outlet_power_writes_only_what_was_read() -> None:
    cs = fx.loaded_store()
    stored = {"modeType": 0, "mOnOff": 0}
    cs.load(st.OUTLET, {"O1": dict(stored)}, "getConfigField")
    res = cm.build_command("outlet_1", None, "ON", fx.context(cs))
    assert isinstance(res, cm.Write)
    invented = sorted(set(res.params["O1"]) - set(stored))
    assert not invented, f"keys the device never reported: {invented}"
