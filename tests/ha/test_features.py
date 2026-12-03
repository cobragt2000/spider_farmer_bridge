"""Smart control, outlet environment modes, external mirror and the grow-plan projection."""
from __future__ import annotations

import json
from typing import Any

from homeassistant.core import HomeAssistant

from custom_components.sf.features.smart_control.decide import (
    HIGH,
    LOW,
    OFF,
    DehumConfig,
    DehumState,
    decide,
)
from tests.core.hubkit import config_responder

from .kit import (
    CB,
    CB_LC,
    STRIP,
    STRIP_FRAME,
    STRIP_LC,
    device,
    frame,
    make_entry,
    setup_entry,
    unload,
)

DEHUM = {"modeType": 0, "mOnOff": 0, "mLevel": 0, "level": 0, "timePeriod": [], "cycleTime": {}}
OUTLETS = {f"O{n}": {"modeType": 0, "mOnOff": 0} for n in range(1, 6)}


def test_dehumidifier_decisions_match_the_baseline_rules() -> None:
    cfg = DehumConfig(target=55, deadband=5, escalate_after_s=300, escalate_drop=1,
                      ease_band=3, min_on_s=120, min_off_s=120)
    s = DehumState(cmd=OFF, since=-1000)
    s = decide(s, 61, cfg, 0)
    assert s.cmd == LOW
    s = decide(s, 61, cfg, 301)
    assert s.cmd == HIGH                        # not falling: escalate
    s = decide(s, 57.5, cfg, 400)
    assert s.cmd == LOW                         # within ease band
    assert decide(s, 54, cfg, 600).cmd == OFF
    assert decide(s, None, cfg, 600) is s       # sensor gone: hold


async def test_smart_control_drives_the_dehumidifier_from_hub_state(hass: HomeAssistant) -> None:
    """Reads the humidity from the hub (not sensor.sf_dp1_humidity by id, §5 item 7)."""
    entry = make_entry(options={"smart_control": {CB_LC: {"enabled": True, "target": 50,
                                                          "deadband": 5, "min_off_s": 0}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, CB)
    link.responder = config_responder({"dehumidifier": DEHUM})
    hass.states.async_remove("sensor.sf_dp1_humidity")    # no entity state needed
    await entry.runtime_data.control.tick()
    await hass.async_block_till_done()
    sets = [r for r in link.sent if r["method"] == "setConfigField"]
    assert sets and sets[-1]["params"]["keyPath"] == ["device", "dehumidifier"]
    blk = sets[-1]["params"]["dehumidifier"]
    assert blk["modeType"] == 0 and blk["mOnOff"] == 1
    await unload(hass, entry)


async def test_smart_control_sends_nothing_without_device_control(hass: HomeAssistant) -> None:
    entry = make_entry(allow_control=False, options={
        "smart_control": {CB_LC: {"enabled": True, "target": 50, "min_off_s": 0}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, CB)
    await entry.runtime_data.control.tick()
    assert not [r for r in link.sent if r["method"] == "setConfigField"]
    await unload(hass, entry)


async def test_light_env_outlet_follows_the_day_window(hass: HomeAssistant, freezer: Any) -> None:
    freezer.move_to("2026-11-20T11:00:00+00:00")           # 12:00 Berlin, inside 05:00-20:00
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry = make_entry(options={"outlet_env": {STRIP_LC: {"2": {
        "enabled": True, "mode": "Light Env", "dir": "Day"}}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, STRIP, STRIP_FRAME)
    link.responder = config_responder({"outlet": OUTLETS})
    await entry.runtime_data.control.tick()
    await hass.async_block_till_done()
    sets = [r for r in link.sent if r["method"] == "setConfigField"]
    assert sets[-1]["params"]["keyPath"] == ["outlet", "O2"]
    assert sets[-1]["params"]["O2"]["mOnOff"] == 1
    assert hass.states.get("select.sf_ac5_outlet_2_mode").state == "Light Env"
    await unload(hass, entry)


async def test_external_mirror_owns_the_air_fields(hass: HomeAssistant) -> None:
    hass.states.async_set("sensor.ext_t", "20.0", {"unit_of_measurement": "°C"})
    hass.states.async_set("sensor.ext_h", "50")
    entry = make_entry(options={"strip_sensors": {CB_LC: {"source": "external",
                                                          "temp": "sensor.ext_t",
                                                          "humi": "sensor.ext_h"}}})
    await setup_entry(hass, entry)
    await device(hass, entry, CB)                   # reports temp 24.5 / humi 61
    assert hass.states.get("sensor.sf_dp1_temperature").state == "20.00"
    assert hass.states.get("sensor.sf_dp1_humidity").state == "50.0"
    assert hass.states.get("sensor.sf_dp1_vpd").state == "1.17"
    assert hass.states.get("sensor.sf_dp1_co2").state == "850"   # not mirrored: passes
    await unload(hass, entry)


async def test_env_mode_outlet_is_adopted_on_an_external_strip(hass: HomeAssistant) -> None:
    hass.states.async_set("sensor.ext_t", "20.0", {"unit_of_measurement": "°C"})
    entry = make_entry(options={"strip_sensors": {STRIP_LC: {"source": "external",
                                                             "temp": "sensor.ext_t"}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, STRIP, STRIP_FRAME)
    frame(entry, link, "getConfigField", {"outlet": {"O3": {"modeType": 3, "tempAdd": 1,
                                                           "mOnOff": 0}}})
    await hass.async_block_till_done()
    assert entry.options["outlet_env"][STRIP_LC]["3"] == {
        "enabled": True, "mode": "Temperature", "_auto": True, "dir": "Heating"}
    assert hass.states.get("select.sf_ac5_outlet_3_temp_device").state == "Heating"
    frame(entry, link, "getConfigField", {"outlet": {"O3": {"modeType": 0, "mOnOff": 1}}})
    await hass.async_block_till_done()
    assert hass.states.get("select.sf_ac5_outlet_3_mode").state == "Temperature"  # virtual
    frame(entry, link, "getConfigField", {"outlet": {"O3": {"modeType": 2, "mOnOff": 1}}})
    await hass.async_block_till_done()
    assert STRIP_LC not in entry.options["outlet_env"]
    assert hass.states.get("select.sf_ac5_outlet_3_mode").state == "Cycle"
    await unload(hass, entry)


async def test_running_plan_stage_drives_targets_and_label(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    stage = {"stageId": 7, "name": "Bloom", "startDay": 0, "endDay": 30,
             "target": {"temp": {"targetDay": 26, "targetNight": 20, "deadband": 1}}}
    frame(entry, link, "getConfigFile", {"configFile": {
        "plan": {"enabled": 1, "stage": [stage]}, "target": {"temp": {"targetDay": 22}}}})
    await hass.async_block_till_done()
    plan = hass.states.get("sensor.sf_dp1_plan")
    assert plan.attributes["active"] is True
    assert hass.states.get("switch.sf_dp1_plan_enabled").state == "on"
    assert hass.states.get("number.sf_dp1_env_temp_day").state == "26"
    assert json.dumps(plan.attributes["stages"])
    await unload(hass, entry)
