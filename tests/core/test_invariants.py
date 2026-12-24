"""One test per invariant of §3, named after it.

Invariants that live in other tests are referenced from here by a test with the same name that
runs the essential check again, so ``pytest -k invariant_`` lists all 36.
"""
from __future__ import annotations

import asyncio
import copy
import json
from pathlib import Path

from custom_components.sf.core import api, poller
from custom_components.sf.core import commands as cm
from custom_components.sf.core import store as st
from custom_components.sf.core.api import Command, DeviceType, RefusalReason, TempUnit
from custom_components.sf.core.devices import (
    climate,
    common,
    detection,
    fan,
    light,
    logs,
    outlet,
    se_light,
    status,
    system,
    units,
)
from custom_components.sf.core.transport.registry import SessionRegistry
from custom_components.sf.core.transport.server import TransportConfig

from . import fixtures as fx
from .hubkit import config_responder, connect, detect, device_frame, make_hub

ROOT = Path(__file__).resolve().parents[2]
F = TempUnit.FAHRENHEIT


def _write(fld: str, sub: str | None, value: str, **kw: object) -> cm.Write:
    res = cm.build_command(fld, sub, value, fx.context(**kw))  # type: ignore[arg-type]
    assert isinstance(res, cm.Write), res
    return res


# ── Certificates and connection ─────────────────────────────────────────────


def test_invariant_01_bundled_ca_is_not_regenerated() -> None:
    """The device trust store holds the bundled CA; the core only loads given files."""
    src = (ROOT / "custom_components/sf/core/transport/tls.py").read_text()
    code = src.split('"""', 2)[2]                    # without the module docstring
    assert "load_cert_chain(certfile=cert_file, keyfile=key_file)" in code
    assert "generate" not in code and "x509" not in code.lower()


def test_invariant_02_listen_on_8000_not_8883() -> None:
    assert TransportConfig().listen_port == 8000
    assert TransportConfig().upstream_port == 8883


def test_invariant_03_only_the_owning_connection_tears_down() -> None:
    class C:
        def __init__(self, ip: str) -> None:
            self.mac, self.peer_ip, self.closed, self.last_rx = "m", ip, False, 0.0

        def close(self) -> None:
            self.closed = True

    reg = SessionRegistry(lambda: 0.0)
    old, new = C("1.1.1.1"), C("1.1.1.1")
    reg.claim(old)
    reg.claim(new)
    assert reg.release(old) is False and reg.get("m") is new


def test_invariant_04_local_mode_stops_on_etimedout() -> None:
    src = (ROOT / "custom_components/sf/core/transport/server.py").read_text()
    assert "reader.exception() is not None" in src   # behaviour pinned in test_transport


async def test_invariant_05_close_sessions_on_reload() -> None:
    hub, _ = make_hub()
    links = [connect(hub, f"0A1B2C3D4E0{i}") for i in range(2)]
    hub.close_all_sessions()
    assert all(link.closed for link in links) and not hub.sessions
    await hub.stop()


# ── Type detection ──────────────────────────────────────────────────────────


def test_invariant_06_outlets_mark_strips() -> None:
    assert detection.classify({"fan", "sensor"}, 0) == (DeviceType.CB, False)
    assert detection.classify({"fan"}, 1) == (DeviceType.ST, False)
    assert detection.classify(set(), 4) == (DeviceType.PS5, False)
    assert detection.classify({"fan"}, 6) == (DeviceType.PS10, True)


def test_invariant_07_all_zero_air_block_means_no_probe() -> None:
    zero = {"sensor": {"temp": 0, "humi": 0, "co2": 0, "vpd": 0, "ppfd": 0}}
    assert not any(t.startswith("sensor:") for t in detection.frame_evidence(zero))
    live = {"sensor": {"temp": 21.5, "humi": 0, "co2": 400}}
    assert {"sensor:temp", "sensor:co2"} <= detection.frame_evidence(live)


def test_invariant_08_detection_waits_for_three_frames_or_eight_seconds() -> None:
    d = detection.Detector()
    assert d.observe({"light": {"on": 1}}, 0.0).new_type is None
    assert d.observe({"light": {"on": 1}}, 1.0).new_type is None
    assert d.observe({"light": {"on": 1}}, 2.0).new_type is DeviceType.LC
    d2 = detection.Detector()
    d2.observe({"fan": {"on": 1}}, 0.0)
    assert d2.observe({"fan": {"on": 1}}, 8.0).new_type is DeviceType.CB
    # a light-only first frame must not type a panel as LC (the 4E01 misdetection)
    d3 = detection.Detector()
    d3.observe({"light": {"on": 1}}, 0.0)
    d3.observe(fx.MODULES | {"sensor": {"temp": 20}}, 0.1)
    assert d3.observe({"fan": {"on": 1}}, 0.2).new_type is DeviceType.CB


async def test_invariant_09_soil_probes_only_after_type_known() -> None:
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    frame = {"light": {"on": 1}, "sensors": [{"id": "AA01", "tempSoil": 20, "mst_fw_ver": 3}]}
    device_frame(hub, link, {"method": "getDevSta", "data": frame})
    assert not listener.of(api.SoilProbeSeen)
    detect(hub, link, frame | {"fan": {"on": 1}}, frames=2)
    assert [e.probe_id for e in listener.of(api.SoilProbeSeen)] == ["AA01"]
    await hub.stop()


def test_invariant_10_se_light_by_lightmodel_and_linked_not_settable() -> None:
    assert detection.classify({"selight"}, 0) == (DeviceType.SE, True)
    assert se_light.decode_live({"lightModel": 3, "mode": 2, "isForceSlaveMode": 1})["se_mode"] == "Linked"
    res = cm.build_command("se_mode", None, "Linked", fx.context())
    assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.NOT_SETTABLE


# ── Write addressing and payload shape ──────────────────────────────────────


def test_invariant_11_outlet_key_paths() -> None:
    assert _write("outlet_2", None, "ON").params["keyPath"] == ["outlet", "O2"]
    assert _write("outlet_2", None, "ON", route_block="ps5").params["keyPath"] == [
        "device", "ps5", "O2"]


def test_invariant_12_targeted_outlet_reads_poll_the_whole_block() -> None:
    assert poller.confirm_read(["outlet", "O3"]) == poller.Step(poller.Kind.FIELD, ("outlet",))
    assert poller.confirm_read(["outlet", "led"]) == poller.Step(poller.Kind.FIELD, ("outlet",))
    assert poller.confirm_read(["device", "ps5", "O3"]) == poller.Step(poller.Kind.FIELD,
                                                                        ("device", "ps5"))


def test_invariant_13_calibration_and_senconfig_only_via_config_file() -> None:
    assert st.read_path(st.CALIBRATION) is None and st.read_path(st.SENCONFIG) is None
    assert poller.confirm_read(["calibration"]) == poller.Step(poller.Kind.FILE)
    assert poller.confirm_read(["device", "senConfig"]) == poller.Step(poller.Kind.FILE)


async def test_invariant_14_plan_only_from_config_file() -> None:
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    device_frame(hub, link, {"method": "getConfigFile", "data": {"configFile": {"plan": fx.PLAN}}})
    device_frame(hub, link, {"method": "getConfigField", "data": {"target": fx.TARGET}})
    plans = listener.of(api.PlanConfigured)
    assert len(plans) == 1 and len(plans[0].stages) == 2         # field read did not wipe it
    assert st.read_path(st.PLAN) is None
    await hub.stop()


def test_invariant_15_s_station_scroff_by_targeted_read() -> None:
    steps = poller.connect_plan(DeviceType.ST, sync_time=False)
    assert poller.Step(poller.Kind.FIELD, ("system", "scroff"), 0.5) in steps
    assert all(s.key_path != ("system", "scroff")
               for s in poller.connect_plan(DeviceType.CB, sync_time=False))
    assert system.bare_scroff({"scroff": 300}) == 300 and system.scroff_minutes(300) == "5"


def test_invariant_16_never_send_live_on_or_level() -> None:
    cs = fx.loaded_store()
    for module in ("fan", "blower", "light", "heater", "humidifier"):
        blk = dict(fx.MODULES[module], on=1, level=9)
        cs.load(st.module_key(module), blk, "getConfigField")
    ctx = fx.context(cs)
    for fld, sub, val in (("fan", "mode", "Cycle"), ("blower", None, "ON"),
                          ("light", "schedule_start", "06:00"), ("heater", "mode", "Manual")):
        w = cm.build_command(fld, sub, val, ctx)
        assert isinstance(w, cm.Write)
        assert "on" not in w.params[fld] and "level" not in w.params[fld]
    # exceptions: the climate auto gear goes in level, the dehumidifier level follows mLevel
    gear = cm.build_command("humidifier", "auto_gear", "3", ctx)
    assert isinstance(gear, cm.Write) and gear.params["humidifier"]["level"] == 3
    dehum = _write("dehumidifier", "level", "High")
    assert dehum.params["dehumidifier"]["level"] == dehum.params["dehumidifier"]["mLevel"] == 1


def test_invariant_17_outlet_writes_are_complete_objects() -> None:
    cs = fx.loaded_store()
    cs.load(st.OUTLET, {"O1": {"modeType": 0, "mOnOff": 1}}, "getConfigField")   # minimal
    obj = _write("outlet_1_mode", None, "Cycle", cs=cs).params["O1"]  # type: ignore[arg-type]
    assert set(obj) >= {"cycleTime", "timePeriod", "modeType", "mOnOff"}
    assert len(obj["timePeriod"]) == 12


def test_invariant_18_mode_change_forces_off() -> None:
    assert _write("outlet_1_mode", None, "Time Slot").params["O1"]["mOnOff"] == 0


def test_invariant_19_led_is_inverted() -> None:
    assert _write("indicator_light", None, "ON").params == {"keyPath": ["outlet", "led"], "led": 0}
    assert outlet.decode_config({"led": 1}) == {"indicator_light": "OFF"}


def test_invariant_20_psmode_via_set_outlet_and_live_report() -> None:
    w = _write("outlet_mode", None, "Smart")
    assert (w.method, w.params) == ("setOutlet", {"num": 0, "psmode": 1})
    assert outlet.decode_live({"psmode": 0})["outlet_mode"] == "Standalone"


# ── Lights ──────────────────────────────────────────────────────────────────


def test_invariant_21_light_floor_eleven_percent() -> None:
    w = _write("light_1", None, json.dumps({"state": "ON", "brightness": 3}))
    assert w.params["light"]["mLevel"] == common.LIGHT_MIN_PCT
    assert _write("light_1", None, json.dumps({"state": "OFF", "brightness": 0})).params[
        "light"]["mLevel"] == 0


def test_invariant_22_ppfd_floors() -> None:
    blk = light.floor_ppfd({"modeType": 12, "ppfdPeriod": [{"brightness": 5}],
                            "ppfdMinBrightness": 3, "ppfdMaxBrightness": 2})
    assert blk["ppfdPeriod"][0]["brightness"] == 20
    assert (blk["ppfdMinBrightness"], blk["ppfdMaxBrightness"]) == (11, 100)


def test_ppfd_maximum_set_below_the_minimum_never_means_full_power() -> None:
    """At most 30 % with a minimum of 40 % gave 100 %."""
    def after(sub: str, value: str) -> tuple[int, int]:
        blk = {"modeType": 12, "ppfdPeriod": [{"brightness": 600}], "ppfdMinBrightness": 40, "ppfdMaxBrightness": 60}
        light.apply_config(blk, sub, value, TempUnit.CELSIUS)
        return blk["ppfdMinBrightness"], blk["ppfdMaxBrightness"]

    assert after("ppfd_max", "30") == (40, 40)
    assert after("ppfd_min", "80") == (80, 80)
    assert after("ppfd_max", "50") == (40, 50)
    assert after("apply_bundle", json.dumps({"ppfd_max": 30, "ppfd_min": 20})) == (20, 30)
    assert after("apply_bundle", json.dumps({"ppfd_max": 30})) == (40, 40)
    assert after("ppfd_max", "0") == (40, 100)               # 0 = not set, as before


def test_a_dehumidifier_on_low_stays_on_low() -> None:
    """The manual gear Low is 0, which was taken for "not set" and became High."""
    blk = {"modeType": 4, "mOnOff": 1, "mLevel": 0}
    climate.apply_config(blk, "dehumidifier", "auto_gear", "High")
    assert (blk["mLevel"], blk["level"]) == (0, 1)
    heat = {"modeType": 3, "mOnOff": 1, "mLevel": 0}
    climate.apply_config(heat, "heater", "auto_gear", "5")
    assert (heat["mLevel"], heat["level"]) == (1, 5)         # a heater has no level 0


def test_invariant_23_only_matching_period_enabled_with_weekmask() -> None:
    blk = light.sync_periods({"modeType": 12, "timePeriod": [{"enabled": 1}], "ppfdPeriod": [{}]})
    assert blk["timePeriod"][0]["enabled"] == 0 and blk["ppfdPeriod"][0] == {
        "weekmask": 127, "enabled": 1, "brightness": 20}


# ── Grow plan ───────────────────────────────────────────────────────────────


def test_invariant_24_plan_edits_go_into_the_running_stage_but_not_mode_activations() -> None:
    w = _write("light", "schedule_start", "05:00", plan_active=True)
    assert w.params["keyPath"] == ["plan"]
    running = next(s for s in w.params["plan"]["stage"] if s["stageId"] == 12)
    assert running["light1"]["timePeriod"][0]["startTime"] == 5 * 3600
    act = _write("light", "mode", "PPFD - Plan", plan_active=True)
    assert act.params["keyPath"] == ["device", "light"]


async def test_invariant_25_plan_owns_env_tiles_and_light_schedule() -> None:
    hub, listener = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    device_frame(hub, link, {"method": "getConfigFile", "data": {"configFile": {"plan": fx.PLAN}}})
    listener.events.clear()
    device_frame(hub, link, {"method": "getConfigField", "data": {"target": fx.TARGET}})
    assert not any(f.startswith("env_") for f in listener.states())
    out = status.decode_status({"light": {"on": 1, "level": 30}}, {"light": fx.MODULES["light"]},
                               True, {}, F)
    assert "light_1_schedule_start" not in out and out["light_1_mode"] == "Time Slot"
    await hub.stop()


def test_invariant_26_start_stop_writes_only_enabled() -> None:
    w = _write("plan_enabled", None, "OFF")
    assert w.params == {"keyPath": ["plan", "enabled"], "enabled": 0}


# ── State and decoding ──────────────────────────────────────────────────────


async def test_invariant_27_writes_fold_before_send() -> None:
    hub, _ = make_hub(quiet=True)
    link = connect(hub, fx.MAC_RAW)
    detect(hub, link)
    link.responder = config_responder({"fan": fx.MODULES["fan"]})
    await hub.execute(Command(link.mac, "fan", "mode", "Manual"))
    link.responder = None
    await hub.execute(Command(link.mac, "fan", None, "OFF"))
    last = link.sent[-1]["params"]["fan"]
    assert last["modeType"] == 0 and last["mOnOff"] == 0          # second built on the first
    await hub.stop()


def test_invariant_28_outlet_on_off_only_from_live() -> None:
    assert "outlet_1" not in outlet.decode_config({"O1": {"mOnOff": 1, "modeType": 0}})
    assert outlet.decode_live({"O1": {"on": 1}}) == {"outlet_1": "ON"}


def test_invariant_29_climate_on_off_owned_by_op_log() -> None:
    assert "heater_active" not in climate.decode_config("heater", {"modeType": 3, "mOnOff": 1})
    out = climate.decode_live("heater", {"on": 1, "level": 3}, gear="3")
    assert "heater_active" not in out                       # fixed gear: op log owns it
    merged = [{"devType": 25, "opType": None}, {"devType": 25, "opType": 1}]
    assert logs.climate_activity(merged, {"heater": "3"})["heater_active"] == "OFF"


def test_invariant_30_dehumidifier_level_pulses_and_gear_differs() -> None:
    assert "dehumidifier_level" not in climate.decode_live("dehumidifier", {"on": 1, "level": 1}, None)
    cfg = climate.decode_config("dehumidifier", {"modeType": 4, "level": 0, "mLevel": 1})
    assert cfg["dehumidifier_gear"] == "Low" and cfg["dehumidifier_level"] == "Low"


def test_invariant_31_power_toggle_keeps_mlevel() -> None:
    assert _write("dehumidifier", None, "ON").params["dehumidifier"]["mLevel"] == 1
    assert _write("heater", None, "OFF").params["heater"]["mLevel"] == fx.MODULES["heater"]["mLevel"]


def test_invariant_32_fan_percentage_turns_on_and_automatic_keeps_mlevel() -> None:
    blk = copy.deepcopy(fx.MODULES["fan"]) | {"mOnOff": 0}
    fan.apply_percentage(blk, "fan", "4")
    assert blk["mOnOff"] == 1 and blk["mLevel"] == 4
    auto = _write("fan", "schedule_speed", "Automatic").params["fan"]
    assert auto["maxSpeed"] == 0 and auto["mLevel"] == fx.MODULES["fan"]["mLevel"]


# ── Logs, clock, units ──────────────────────────────────────────────────────


def test_invariant_33_logs_are_cursor_paged() -> None:
    cur = logs.LogCursor()
    full = [{"id": i} for i in range(1, 51)]
    assert cur.advance(full) == 50 and cur.advance(full) is None
    assert cur.advance([{"id": 51}]) is None and cur.high_water == 51


def test_invariant_34_weekmask_bit0_is_sunday() -> None:
    assert common.weekmask_to_days(1) == [0] and common.days_to_weekmask([0, 6]) == 65
    assert common.weekmask_to_days(42) == [1, 3, 5]


async def test_invariant_35_time_zone_and_only_restart() -> None:
    params = system.timezone_params(api.TimeZoneSpec("Europe/Berlin", "CET-1CEST"), 5)
    assert params == {"timezone": "Europe/Berlin", "UTC": 5, "gmtoff": 0, "TZ": "CET-1CEST"}
    assert cm.build_reboot().method == "setDevRestart"
    for path in (ROOT / "custom_components/sf/core").rglob("*.py"):
        text = path.read_text()
        assert "setDevReset\"" not in text and "setDevRestore\"" not in text
    await asyncio.sleep(0)


def test_invariant_36_temperatures_are_celsius_on_the_wire() -> None:
    w = _write("env_temp_day", None, "77")
    assert w.params["target"]["temp"]["targetDay"] == 25.0
    assert units.c_to_disp(25, F) == 77 and units.c_to_disp(25, TempUnit.CELSIUS) == 25
    assert _write("env_temp_day", None, "26", unit=TempUnit.CELSIUS).params["target"]["temp"][
        "targetDay"] == 26.0
