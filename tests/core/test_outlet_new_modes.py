"""S-Station Fan, Heating Pad / Substrate Heating and Auto Refill.

The objects are what the Spider Farmer app sent to an S-Station (firmware 1.13) on 2026-12-24.
"""
from __future__ import annotations

from typing import Any

import pytest

from custom_components.sf.core import commands as cm
from custom_components.sf.core import store as st
from custom_components.sf.core.api import DeviceType, RefusalReason, TempUnit
from custom_components.sf.core.devices import outlet

from . import fixtures as fx

F, C = TempUnit.FAHRENHEIT, TempUnit.CELSIUS


def sent(mode_type: int, dev_type: int, temp_add: int = 2, **extra: Any) -> dict[str, Any]:
    return {"modeType": mode_type, "devType": dev_type, "tempAdd": temp_add, "humiAdd": 2,
            "co2Add": 1, "mOnOff": 0, "addWater": {"time": 60},
            "cycleTime": {"weekmask": 127, "openDur": 0, "closeDur": 0},
            "timePeriod": [{"enabled": 0, "weekmask": 127} for _ in range(12)],
            "heatingSoil": {"target": 22.0, "trigger": 18.0}, **extra}


FAN = {7: "Fan (Temperature Priority)", 8: "Fan (Humidity Priority)", 3: "Fan (Temperature Only)",
       4: "Fan (Humidity Only)", 13: "Fan (Temperature & Humidity)"}


def ctx(obj: dict[str, Any], dtype: DeviceType = DeviceType.ST, **kw: Any) -> cm.BuildContext:
    cs = fx.loaded_store()
    cs.load(st.OUTLET, {"O1": obj}, "getConfigField")
    base = fx.context(cs, device_type=dtype, unit=kw.pop("unit", F))
    return cm.BuildContext(**{**{f: getattr(base, f) for f in base.__dataclass_fields__}, **kw})


def write(res: Any) -> dict[str, Any]:
    assert isinstance(res, cm.Write), res
    return dict(res.params["O1"])


@pytest.mark.parametrize(("mode_type", "name"), FAN.items())
def test_fan_is_told_apart_by_its_device_type(mode_type: int, name: str) -> None:
    assert outlet.decode_config({"O1": sent(mode_type, 12)}, F)["outlet_1_mode"] == name


def test_the_same_mode_without_the_fan_type_keeps_its_name() -> None:
    assert outlet.mode_label(3, 6) == outlet.mode_label(3) == "Temperature"
    assert outlet.mode_label(4, 5) == "Humidity"
    assert outlet.mode_label(7, 3) == outlet.mode_label(7) == "Blower (Temperature Priority)"
    assert outlet.mode_label(13) is None and outlet.mode_label([]) is None


def test_heating_temperatures_are_shown_in_the_display_unit() -> None:
    blk = {"O1": sent(16, 14, 1, heatingSoil={"target": 23.8889, "trigger": 19.4444})}
    out = outlet.decode_config(blk, F)
    assert (out["outlet_1_mode"], out["outlet_1_heat_target"], out["outlet_1_heat_trigger"]) == (
        "Substrate Heating", "75", "67")
    assert outlet.decode_config(blk, C)["outlet_1_heat_target"] == "24"


def test_auto_refill_shows_its_time_limit_and_other_modes_do_not() -> None:
    out = outlet.decode_config({"O1": sent(15, 13, addWater={"time": 600}), "O2": sent(0, 0)}, F)
    assert out["outlet_1_mode"] == "Auto Refill" and out["outlet_1_refill_max"] == "10"
    assert not [k for k in out if k.startswith("outlet_2_") and ("refill" in k or "heat" in k)]


@pytest.mark.parametrize(("mode_type", "name"), FAN.items())
def test_choosing_a_fan_mode_sends_what_the_app_sends(mode_type: int, name: str) -> None:
    obj = write(cm.build_outlet_config(1, name, {}, ctx(sent(0, 0, 1))))
    assert obj == sent(mode_type, 12)


def test_choosing_the_heating_pad_sends_what_the_app_sends() -> None:
    obj = write(cm.build_outlet_config(1, "Substrate Heating",
                                       {"heat_target": "75", "heat_trigger": "67"}, ctx(sent(3, 12))))
    assert obj == sent(16, 14, 1, heatingSoil={"target": 23.8889, "trigger": 19.4444})


def test_a_station_without_a_saved_device_type_gets_one() -> None:
    bare = {k: v for k, v in sent(0, 0).items() if k not in ("devType", "heatingSoil")}
    assert write(cm.build_command("outlet_1_mode", None, "Fan (Humidity Only)", ctx(bare)))["devType"] == 12
    assert write(cm.build_command("outlet_1_mode", None, "Temperature", ctx(bare)))["devType"] == 7


def test_leaving_the_fan_does_not_leave_a_fan_behind() -> None:
    fan = ctx(sent(3, 12))
    assert write(cm.build_command("outlet_1_mode", None, "Temperature", fan))["devType"] == 7
    heater = write(cm.build_outlet_config(1, "Temperature", {"temp_device": "Heating"}, fan))
    assert (heater["devType"], heater["tempAdd"]) == (6, 1)
    off = write(cm.build_command("outlet_1", None, "OFF", fan))
    assert (off["modeType"], off["devType"], off["mOnOff"]) == (0, 0, 0)


def test_a_power_strip_never_gets_a_device_type() -> None:
    strip = {k: v for k, v in sent(0, 0).items() if k not in ("devType", "heatingSoil")}
    c = ctx(strip, DeviceType.PS5)
    for mode in ("Substrate Heating", "Temperature", "Manual"):
        assert "devType" not in write(cm.build_command("outlet_1_mode", None, mode, c))
    fan = cm.build_command("outlet_1_mode", None, "Fan (Humidity Only)", c)
    assert isinstance(fan, cm.Refuse) and fan.reason is RefusalReason.UNSUPPORTED


@pytest.mark.parametrize("config", [
    {"heat_target": "67", "heat_trigger": "67"}, {"heat_target": "60", "heat_trigger": "70"},
])
def test_a_heating_target_at_or_below_the_trigger_is_refused(config: dict[str, str]) -> None:
    res = cm.build_outlet_config(1, "Substrate Heating", config, ctx(sent(0, 0)))
    assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.INVALID_VALUE


def test_single_heating_and_refill_settings() -> None:
    pad = ctx(sent(16, 14, 1))                                 # 72 / 64 °F
    assert write(cm.build_command("outlet_1_heat_target", None, "80", pad))["heatingSoil"] == {
        "target": 26.6667, "trigger": 18.0}
    for field, value in (("heat_target", "60"), ("heat_target", "110"), ("heat_trigger", "35"),
                         ("heat_trigger", "nan"), ("refill_max", "0"), ("refill_max", "61")):
        res = cm.build_command(f"outlet_1_{field}", None, value, pad)
        assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.INVALID_VALUE, field
    refill = ctx(sent(15, 13, addWater={"time": 60, "x": 1}))
    obj = write(cm.build_command("outlet_1_refill_max", None, "15", refill))
    assert obj["addWater"] == {"time": 900, "x": 1} and obj["modeType"] == 15


def test_auto_refill_is_never_started_without_the_app() -> None:
    """Without a bottom water sensor the pump would run until its time limit."""
    for stored in (sent(0, 0), sent(14, 10)):
        res = cm.build_outlet_config(1, "Auto Refill", {}, ctx(stored))
        assert isinstance(res, cm.Refuse) and res.reason is RefusalReason.UNSUPPORTED
    bound = sent(15, 13, bind={"bindType": 1, "id": "X"})
    assert write(cm.build_outlet_config(1, "Auto Refill", {}, ctx(bound)))["bind"] == bound["bind"]


def test_older_firmware_is_never_sent_a_mode_it_does_not_know() -> None:
    old = ctx(sent(0, 0), new_outlet_modes=False)
    for mode in ("Substrate Heating", "Fan (Humidity Only)", "Auto Refill"):
        assert isinstance(cm.build_command("outlet_1_mode", None, mode, old), cm.Refuse)
    assert write(cm.build_command("outlet_1_mode", None, "Cycle", old))["modeType"] == 2


@pytest.mark.parametrize(("dtype", "firmware", "known"), [
    ("ps5", "3.23", True), ("ps10", "3.23", True), ("ps5", "3.14", False), ("ps10", "4.0", True),
    ("st", "1.13", True), ("st", "1.12", False), ("ps5", None, False), ("cb", "3.23", False),
])
def test_firmware_versions(dtype: str, firmware: str | None, known: bool) -> None:
    assert outlet.knows_new_modes(dtype, firmware) is known
