"""Control loops on their real paths: the 15 s timer, the debounced input watch,
refused sends while the device is online, bad settings, and °F.

``tests/ha/test_features.py`` calls ``tick()`` directly with every device online, and
``tests/audit/test_ha_control_loops.py`` covers offline inputs, restarts and lost switches.
"""
from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_system import US_CUSTOMARY_SYSTEM

from tests.core import fixtures as fx
from tests.core.hubkit import config_responder
from tests.ha.conftest import _enable, hass_config_dir  # noqa: F401 - fixtures
from tests.ha.kit import (
    CB,
    CB_FRAME,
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

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import async_fire_time_changed
except ImportError:  # older cores
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        async_fire_time_changed,
    )

DEHUM = {"modeType": 0, "mOnOff": 0, "mLevel": 0, "level": 0, "timePeriod": [], "cycleTime": {}}
OUTLETS = {f"O{n}": {"modeType": 0, "mOnOff": 0} for n in range(1, 6)}
SMART = {"enabled": True, "target": 50, "deadband": 5, "min_off_s": 0, "min_on_s": 0}


def _dehum_writes(link: Any) -> list[int]:
    return [r["params"]["dehumidifier"]["mOnOff"] for r in link.sent
            if r["method"] == "setConfigField"
            and r["params"].get("keyPath") == ["device", "dehumidifier"]]


def _outlet_writes(link: Any, n: int) -> list[int]:
    return [r["params"][f"O{n}"]["mOnOff"] for r in link.sent
            if r["method"] == "setConfigField" and r["params"].get("keyPath") == ["outlet", f"O{n}"]]


async def _elapse(hass: HomeAssistant, seconds: float) -> None:
    """Let ``seconds`` pass; the ticks run as entry background tasks."""
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=seconds))
    await hass.async_block_till_done(wait_background_tasks=True)


async def test_smart_control_sets_the_gear_the_dehumidifier_runs_at(hass: HomeAssistant) -> None:
    """In Manual the dehumidifier runs at ``mLevel``. Low and High only reached ``level``, the gear of
    the Humidity mode, so it always ran at whatever had been set by hand (and Low became High)."""
    entry = make_entry(options={"smart_control": {CB_LC: {**SMART, "escalate_after_s": 0, "ease_band": 3}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, CB)                      # humidity 61 % > 50 + 5
    held = {**DEHUM, "mLevel": 1}
    link.responder = config_responder({"dehumidifier": held})

    def gears() -> list[tuple[int, int, int]]:
        return [(b["modeType"], b["mOnOff"], b["mLevel"]) for r in link.sent if r["method"] == "setConfigField"
                for b in [r["params"].get("dehumidifier")] if b]

    await _elapse(hass, 16)
    assert gears() == [(0, 1, 0)]                             # on at Low
    await _elapse(hass, 31)                                   # the humidity does not fall
    assert gears() == [(0, 1, 0), (0, 1, 1)]                  # High
    frame(entry, link, "getDevSta", {**CB_FRAME, "sensor": {**CB_FRAME["sensor"], "humi": 52.0}})
    await _elapse(hass, 46)
    assert gears()[-1] == (0, 1, 0)                           # close to the target: Low again
    await unload(hass, entry)


async def test_the_15_s_timer_drives_smart_control(hass: HomeAssistant) -> None:
    entry = make_entry(options={"smart_control": {CB_LC: SMART}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, CB)                      # humidity 61 % > 50 + 5
    link.responder = config_responder({"dehumidifier": DEHUM})
    assert not _dehum_writes(link)
    await _elapse(hass, 16)
    assert _dehum_writes(link) == [1]
    await _elapse(hass, 31)                                   # two more ticks: no repeats
    assert _dehum_writes(link) == [1]
    await unload(hass, entry)


async def _external_strip(hass: HomeAssistant, outlets: dict[str, Any]) -> tuple[Any, Any]:
    hass.states.async_set("sensor.ext_t", "20.0", {"unit_of_measurement": "°C"})
    entry = make_entry(options={
        "strip_sensors": {STRIP_LC: {"source": "external", "temp": "sensor.ext_t"}},
        "outlet_env": {STRIP_LC: outlets}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, STRIP, STRIP_FRAME)
    link.responder = config_responder({"outlet": OUTLETS})
    frame(entry, link, "getConfigField", {"target": fx.TARGET})    # day 25.6 °C, deadband 1.1
    await hass.async_block_till_done()
    return entry, link


async def test_an_input_change_ticks_after_the_debounce(hass: HomeAssistant,
                                                        freezer: Any) -> None:
    freezer.move_to("2026-11-20T11:00:00+00:00")             # 12:00 Berlin: day targets
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry, link = await _external_strip(hass, {"3": {"enabled": True, "mode": "Temperature",
                                                     "dir": "Heating", "min_on_s": 0,
                                                     "min_off_s": 0}})
    await _elapse(hass, 0.5)                                  # the target frame's own tick
    assert _outlet_writes(link, 3) == [1]                     # 20 °C < 25.6 - 1.1: heat
    hass.states.async_set("sensor.ext_t", "26.0", {"unit_of_measurement": "°C"})
    await hass.async_block_till_done()
    assert _outlet_writes(link, 3) == [1]                     # debounced, not yet
    await _elapse(hass, 0.5)
    assert _outlet_writes(link, 3) == [1, 0]                  # warm enough: off
    await unload(hass, entry)


async def test_a_bad_outlet_setting_skips_only_that_outlet(hass: HomeAssistant, freezer: Any,
                                                           caplog: pytest.LogCaptureFixture
                                                           ) -> None:
    freezer.move_to("2026-11-20T11:00:00+00:00")
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry, link = await _external_strip(hass, {
        "2": {"enabled": True, "mode": "Light Env", "dir": "Day"},
        "3": {"enabled": True, "mode": "Temperature", "dir": "Heating", "deadband": "wide"}})
    with caplog.at_level(logging.WARNING):
        for _ in range(3):
            await entry.runtime_data.control.tick()
            await hass.async_block_till_done()
    assert _outlet_writes(link, 2) == [1]
    assert not _outlet_writes(link, 3)
    assert caplog.text.count("env outlet O3 skipped, invalid setting") == 1
    await unload(hass, entry)


async def test_a_refused_send_is_retried_while_the_device_is_online(
        hass: HomeAssistant, caplog: pytest.LogCaptureFixture) -> None:
    entry = make_entry(options={"smart_control": {CB_LC: SMART}})
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    link = await device(hass, entry, CB)                      # online, nothing answers reads
    with caplog.at_level(logging.WARNING):
        for _ in range(3):                                    # block_not_loaded each time
            await rt.control.tick()
            await hass.async_block_till_done()
    assert not _dehum_writes(link)
    assert caplog.text.count("control loop command not sent") == 1   # repeats at debug
    link.responder = config_responder({"dehumidifier": DEHUM})
    await rt.control.tick()
    await hass.async_block_till_done()
    assert _dehum_writes(link) == [1]
    await unload(hass, entry)


async def test_the_service_rejects_non_numeric_loop_settings(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    with pytest.raises(vol.Invalid):
        await hass.services.async_call("sf", "set_smart_control", {
            "entity_id": "switch.sf_dp1_dehumidifier", "enabled": True,
            "settings": {"target": "unavailable"}}, blocking=True)
    assert CB_LC not in (entry.options.get("smart_control") or {})
    await hass.services.async_call("sf", "set_smart_control", {
        "entity_id": "switch.sf_dp1_dehumidifier", "enabled": True,
        "settings": {"target": "55", "humidity": "sensor.x", "min_on_s": None}}, blocking=True)
    await hass.async_block_till_done()
    assert entry.options["smart_control"][CB_LC] == {
        "target": "55", "humidity": "sensor.x", "min_on_s": None, "enabled": True}
    await unload(hass, entry)


async def test_fahrenheit_readings_meet_fahrenheit_targets(hass: HomeAssistant,
                                                           freezer: Any) -> None:
    """The mirror keeps wire °C; the loop compares in the display unit like the targets."""
    hass.config.units = US_CUSTOMARY_SYSTEM
    freezer.move_to("2026-11-20T11:00:00+00:00")
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry, link = await _external_strip(hass, {"3": {
        "enabled": True, "mode": "Temperature", "dir": "Cooling", "min_on_s": 0,
        "min_off_s": 0}})
    rt = entry.runtime_data
    assert rt.adapter.cached(STRIP_LC, "env_temp_day") == "78"            # °F
    hass.states.async_set("sensor.ext_t", "27.0", {"unit_of_measurement": "°C"})   # 80.6 °F
    await hass.async_block_till_done()
    await rt.control.tick()
    await hass.async_block_till_done()
    assert _outlet_writes(link, 3)[-1:] == [1]               # 80.6 > 78 + 2: cool
    hass.states.async_set("sensor.ext_t", "25.0", {"unit_of_measurement": "°C"})   # 77 °F
    await hass.async_block_till_done()
    await rt.control.tick()
    await hass.async_block_till_done()
    assert _outlet_writes(link, 3)[-1:] == [0]               # 77 <= 78: off (25 vs 78 °F: on)
    await unload(hass, entry)


async def test_loops_keep_working_after_a_reload(hass: HomeAssistant) -> None:
    entry = make_entry(options={"smart_control": {CB_LC: SMART}})
    await setup_entry(hass, entry)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    link = await device(hass, entry, CB, {**CB_FRAME})
    link.responder = config_responder({"dehumidifier": DEHUM})
    await _elapse(hass, 16)
    assert _dehum_writes(link) == [1]
    await unload(hass, entry)
