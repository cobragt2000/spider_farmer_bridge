"""Command-building safety: a write must read the real config block before it changes anything.

Each test pins a rule that ``build_command`` and the typed-write builders must follow — request the
block when the cache is empty rather than invent a default, keep the stored block's other fields,
refuse an unknown or unsupported field, never alias the store's objects, and fold service writes
back into the store.
"""
from __future__ import annotations

import asyncio
import copy
import json

import pytest

from custom_components.sf.core import api, poller
from custom_components.sf.core import commands as cm
from custom_components.sf.core import store as st
from custom_components.sf.core.api import Command, RefusalReason, WriteSeSchedule
from custom_components.sf.core.protocol.envelope import MsgIdGenerator

from . import fixtures as fx
from .hubkit import config_responder, connect, detect, device_frame, make_hub

# Builders that must REQUEST their config block when the cache is empty, instead of inventing a
# factory default: (field, subfield, value, the block that must be read first).
FALLBACKS = [
    ("env_temp_day", None, "75", st.TARGET),
    ("cal_air_humidity", None, "2", st.CALIBRATION),
    ("se_light", "schedule_start", "07:00", st.SE_LIGHT),
    ("outlet_1", None, "ON", st.OUTLET),
    ("outlet_1_cycle_run", None, "15", st.OUTLET),
    ("light_1", None, json.dumps({"state": "ON"}), "device/light"),
    ("light", "schedule_start", "06:00", "device/light"),
    ("fan", None, "ON", "device/fan"),
    ("blower", "mode", "Cycle", "device/blower"),
    ("heater", "mode", "Manual", "device/heater"),
    ("humidifier", None, "ON", "device/humidifier"),
    ("soil_AA01_cal_ec", None, "0.5", st.SENCONFIG),
]


@pytest.mark.parametrize(("fld", "sub", "value", "key"), FALLBACKS)
def test_unread_block_is_requested_not_defaulted(fld: str, sub: str | None, value: str,
                                                 key: str) -> None:
    res = cm.build_command(fld, sub, value, fx.context(st.ConfigStore(lambda: 0.0)))
    assert res == cm.Needs((key,))


def test_typed_writes_need_their_block_too() -> None:
    empty = fx.context(st.ConfigStore(lambda: 0.0))
    assert cm.build_alarm_settings({"other": []}, empty) == cm.Needs((st.ALARM,))
    assert cm.build_se_schedule([{"start": "06:00"}], empty) == cm.Needs((st.SE_LIGHT,))
    assert cm.build_plan([{"label": "x"}], True, empty) == cm.Needs((st.PLAN,))
    assert cm.build_outlet_schedule(1, [], empty) == cm.Needs((st.OUTLET,))


def test_plan_for_a_device_without_plan_starts_empty() -> None:
    """Read-but-absent is not "unread": the first plan is built from scratch."""
    res = cm.build_plan([{"label": "Veg"}], True, fx.context(fx.loaded_store(plan=False)))
    assert isinstance(res, cm.Write) and res.params["plan"]["stage"][0]["label"] == "Veg"


def test_climate_write_keeps_the_stored_block_and_its_setpoints() -> None:
    """A climate write keeps the stored block's fields; it does not rebuild a reduced block from the
    live on/level."""
    cs = fx.loaded_store()
    stored = dict(fx.MODULES["heater"], on=1, level=0, mLevel=4, extraKey=7)
    cs.load("device/heater", stored, "getConfigField")
    ctx = fx.context(cs)
    ctx.live.views["heater"] = {"on": 1, "level": 8}           # running output differs
    res = cm.build_command("heater", "mode", "Cycle", ctx)
    assert isinstance(res, cm.Write)
    blk = res.params["heater"]
    assert blk["mLevel"] == 4 and blk["mOnOff"] == 1 and blk["extraKey"] == 7
    assert "on" not in blk and "level" not in blk and blk["modeType"] == 2


def test_light_and_climate_power_use_the_stored_level() -> None:
    cs = fx.loaded_store()
    ctx = fx.context(cs)
    ctx.live.views["light"] = {"on": 1, "level": 37}          # fading output
    res = cm.build_command("light_1", None, json.dumps({"state": "ON"}), ctx)
    assert isinstance(res, cm.Write) and res.params["light"]["mLevel"] == 80
    ctx.live.views["humidifier"] = {"on": 1, "level": 4}
    res = cm.build_command("humidifier", None, "ON", ctx)
    assert isinstance(res, cm.Write) and res.params["humidifier"]["mLevel"] == 2


def test_outlet_on_off_sends_the_complete_stored_object() -> None:
    res = cm.build_command("outlet_3", None, "ON", fx.context())
    assert isinstance(res, cm.Write)
    obj = res.params["O3"]
    assert obj["modeType"] == 0 and obj["mOnOff"] == 1
    assert obj["cycleTime"] == fx.STRIP_BLOCK["O3"]["cycleTime"] and len(obj["timePeriod"]) == 12


def test_outlet_missing_from_the_read_block_is_refused() -> None:
    cs = fx.loaded_store()
    cs.load(st.OUTLET, {"O1": fx.STRIP_BLOCK["O1"]}, "getConfigField")
    res = cm.build_command("outlet_4", None, "ON", fx.context(cs))
    assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.NOT_LOADED


def test_builders_never_share_objects_with_the_store() -> None:
    """Builders must deep-copy: a shared module-level list must not be edited through an alias into
    the store."""
    cs = fx.loaded_store()
    before = copy.deepcopy(cs.get("device/fan").value)  # type: ignore[union-attr]
    res = cm.build_command("fan", "schedule_start", "01:00", fx.context(cs))
    assert isinstance(res, cm.Write)
    res.params["fan"]["timePeriod"][0]["startTime"] = 999
    assert cs.get("device/fan").value["timePeriod"][0]["startTime"] != 999  # type: ignore[union-attr]
    assert before["timePeriod"][0]["startTime"] == 28800


def test_unknown_subfield_is_refused_not_a_power_toggle() -> None:
    """An unknown light subfield is refused, not treated as an on/off command."""
    res = cm.build_command("light", "bogus", "ON", fx.context())
    assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.UNKNOWN_COMMAND


def test_drip_settings_are_an_explicit_refusal() -> None:
    res = cm.build_command("outlet_1_drip_soil", None, "Average", fx.context())
    assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.UNSUPPORTED


async def test_service_writes_fold_into_the_store() -> None:
    """Service writes (set_se_schedule and friends) fold into the store so a later read sees them."""
    hub, _ = make_hub(quiet=True)
    link = connect(hub, "0A1B2C3D4E77")
    detect(hub, link, {"lightModel": 3, "brightness": 10, "mode": 1})
    link.responder = config_responder({}, {"light": fx.SE_LIGHT})
    periods = [{"start": "05:00", "end": "06:00", "brightness": 40}]
    assert (await hub.execute(WriteSeSchedule(link.mac, periods))).ok
    stored = hub.sessions[link.mac].store.config.get(st.SE_LIGHT)
    assert stored is not None and stored.source == "write"
    assert stored.value["timePeriod"][0]["startTime"] == 5 * 3600
    await hub.stop()


def test_confirm_reads_use_the_config_file_for_file_only_blocks() -> None:
    for kp in (["calibration"], ["device", "senConfig"], ["alarm"], ["plan", "enabled"]):
        assert poller.confirm_read(kp) == poller.Step(poller.Kind.FILE)


def test_msg_ids_are_unique_within_a_millisecond() -> None:
    """msgIds are unique even within one millisecond: two requests at the same timestamp differ."""
    gen = MsgIdGenerator(lambda: 1_795_199_907.813)
    ids = [gen() for _ in range(1000)]
    assert len(set(ids)) == 1000 and all(i.startswith("1795199907813") for i in ids)


async def test_base_target_not_published_while_plan_runs() -> None:
    """A base-target read must not overwrite the running plan stage's targets (it is still stored
    for the manual Environment editor)."""
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    device_frame(hub, link, {"method": "getConfigFile", "data": {"configFile": {"plan": fx.PLAN}}})
    listener.events.clear()
    device_frame(hub, link, {"method": "getConfigField", "data": {"target": fx.TARGET}})
    assert not [e for e in listener.of(api.StateChanged) if e.field.startswith("env_")]
    assert hub.sessions[link.mac].store.config.is_loaded(st.TARGET)
    await hub.stop()


async def test_ps_block_with_two_candidate_strips_is_not_attributed() -> None:
    """A panel's ps5 block with two candidate strips is not attributed to either strip."""
    hub, listener = make_hub(quiet=True)
    panel = connect(hub, "0A1B2C3D4E01")
    detect(hub, panel, {"sensor": {"temp": 20.0}, "ps5": {"O1": {"on": 1}}})
    strips = [connect(hub, f"0A1B2C3D4F0{i}", f"192.0.2.{30 + i}") for i in range(2)]
    for s in strips:
        detect(hub, s, {"outlet": {"O1": {"on": 0}, "O2": {"on": 0}}})
    listener.events.clear()
    device_frame(hub, panel, {"method": "getConfigField", "data": {"ps5": fx.STRIP_BLOCK}})
    assert not listener.of(api.OutletModesReported)
    await hub.stop()


async def test_malformed_block_does_not_abort_the_frame() -> None:
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    listener.events.clear()
    device_frame(hub, link, {"method": "getDevSta",
                             "data": {"light": None, "sensor": {"temp": 21.0, "humi": 50}}})
    assert listener.states()["temperature"] == "21.0"
    await hub.stop()


async def test_send_failure_is_reported() -> None:
    hub, _ = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    link.closed = True
    res = await hub.execute(Command(link.mac, "outlet_mode", None, "Smart"))
    assert res.status is api.ResultStatus.NO_SESSION
    await asyncio.sleep(0)
    await hub.stop()


async def test_plan_label_follows_our_own_plan_write() -> None:
    """The light mode reads "PPFD - Plan" as soon as our plan_enabled write went out."""
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    assert (await hub.execute(Command(link.mac, "plan_enabled", None, "ON"))).ok
    device_frame(hub, link, {"method": "getDevSta", "data": {"light": {"on": 1, "modeType": 1}}})
    assert listener.states()["light_1_mode"] == "PPFD - Plan"
    await hub.stop()
