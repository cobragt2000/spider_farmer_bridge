"""AUDIT (HA layer): smart control and env outlets actuating real devices.

Each test pinned a finding of audit/2-ha.md as an expected failure; the findings are fixed and
the tests are regression tests now.
"""
from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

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

CB2 = "0A1B2C3D4E02"                       # second panel -> slot dp2
DEHUM = {"modeType": 0, "mOnOff": 0, "mLevel": 0, "level": 0, "timePeriod": [], "cycleTime": {}}
OUTLETS = {f"O{n}": {"modeType": 0, "mOnOff": 0} for n in range(1, 6)}
LIGHT_ENV = {"outlet_env": {STRIP_LC: {"2": {"enabled": True, "mode": "Light Env", "dir": "Day"}}}}


def _dehum_writes(link: Any) -> list[dict[str, Any]]:
    return [r["params"]["dehumidifier"] for r in link.sent
            if r["method"] == "setConfigField"
            and r["params"].get("keyPath") == ["device", "dehumidifier"]]


def _outlet_writes(link: Any, n: int) -> list[dict[str, Any]]:
    return [r["params"][f"O{n}"] for r in link.sent
            if r["method"] == "setConfigField" and r["params"].get("keyPath") == ["outlet", f"O{n}"]]


async def test_smart_control_holds_while_its_humidity_device_is_offline(
        hass: HomeAssistant) -> None:
    """AUDIT-H1: an offline humidity device is no reading; the loop holds its last command."""
    entry = make_entry(options={"smart_control": {CB_LC: {
        "enabled": True, "target": 50, "deadband": 5, "min_off_s": 0, "min_on_s": 0,
        "humidity": "sensor.sf_dp2_humidity"}}})
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    link = await device(hass, entry, CB)                     # panel with the dehumidifier
    link.responder = config_responder({"dehumidifier": DEHUM})
    sensor = await device(hass, entry, CB2, {**CB_FRAME, "sensor": {**CB_FRAME["sensor"],
                                                                     "humi": 45.0}})
    await rt.control.tick()                                  # 45 % -> primes OFF
    await hass.async_block_till_done()
    assert [w["mOnOff"] for w in _dehum_writes(link)] == [0]

    frame(entry, sensor, "getDevSta", {**CB_FRAME, "sensor": {**CB_FRAME["sensor"], "humi": 70.0}})
    await hass.async_block_till_done()
    rt.hub.link_closed(sensor)                               # the sensor panel drops off Wi-Fi
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp2_humidity").state == "unavailable"

    await rt.control.tick()                                  # sensor unavailable -> must hold
    await hass.async_block_till_done()
    assert [w["mOnOff"] for w in _dehum_writes(link)] == [0], (
        "the dehumidifier was switched on from a frozen reading of an offline device")
    await unload(hass, entry)


async def test_light_env_syncs_the_outlet_once_the_strip_is_back(hass: HomeAssistant,
                                                                 freezer: Any) -> None:
    """AUDIT-H2: the first sync after a restart happens once the strip is back."""
    freezer.move_to("2026-11-20T11:00:00+00:00")           # 12:00 Berlin: day window
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry = make_entry(options=LIGHT_ENV)
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    await rt.control.tick()             # first tick after an HA restart: strip not back yet
    link = await device(hass, entry, STRIP, STRIP_FRAME)     # strip reports O2 off
    link.responder = config_responder({"outlet": OUTLETS})
    for _ in range(3):                                       # 45 s of ticks
        await rt.control.tick()
        await hass.async_block_till_done()
    writes = _outlet_writes(link, 2)
    assert writes and writes[-1]["mOnOff"] == 1, "the grow light stays off for the whole day"
    await unload(hass, entry)


async def test_light_env_switch_lost_during_a_wifi_drop_is_resent(hass: HomeAssistant,
                                                                  freezer: Any) -> None:
    """AUDIT-H2: a day->night switch that could not be sent is sent when the strip is back."""
    freezer.move_to("2026-11-20T18:55:00+00:00")           # 19:55 Berlin, day window ends 20:00
    await hass.config.async_set_time_zone("Europe/Berlin")
    entry = make_entry(options=LIGHT_ENV)
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    on = {**OUTLETS, "O2": {"modeType": 0, "mOnOff": 1}}
    link = await device(hass, entry, STRIP, STRIP_FRAME)
    link.responder = config_responder({"outlet": on})
    await rt.control.tick()
    await hass.async_block_till_done()
    assert [w["mOnOff"] for w in _outlet_writes(link, 2)] == [1]

    rt.hub.link_closed(link)                                 # Wi-Fi drop around 20:00
    await hass.async_block_till_done()
    freezer.move_to("2026-11-20T19:01:00+00:00")           # 20:01: night
    await rt.control.tick()                                  # OFF -> no session, not sent
    link2 = await device(hass, entry, STRIP, STRIP_FRAME)    # back a minute later, O2 still on
    link2.responder = config_responder({"outlet": on})
    for _ in range(4):
        await rt.control.tick()
        await hass.async_block_till_done()
    assert [w["mOnOff"] for w in _outlet_writes(link2, 2)][-1:] == [0], (
        "the light is never switched off this night")
    await unload(hass, entry)


async def test_smart_control_prime_is_retried_after_a_failed_send(hass: HomeAssistant) -> None:
    """AUDIT-H2: a prime that could not be sent (panel not back yet) is sent once it is back."""
    entry = make_entry(options={"smart_control": {CB_LC: {
        "enabled": True, "target": 55, "deadband": 5, "min_off_s": 0, "min_on_s": 0}}})
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    await rt.control.tick()                     # before the panel reconnected: OFF not sent
    running = {**DEHUM, "mOnOff": 1, "mLevel": 1}
    link = await device(hass, entry, CB, {**CB_FRAME, "sensor": {**CB_FRAME["sensor"],
                                                                 "humi": 57.0},
                                          "dehumidifier": {"mOnOff": 1, "mLevel": 1}})
    link.responder = config_responder({"dehumidifier": running})
    for _ in range(4):
        await rt.control.tick()
        await hass.async_block_till_done()
    assert [w["mOnOff"] for w in _dehum_writes(link)][-1:] == [0], (
        "the loop believes OFF, the dehumidifier keeps running")
    await unload(hass, entry)


async def test_bad_smart_control_setting_does_not_stop_the_env_outlets(
        hass: HomeAssistant, freezer: Any) -> None:
    """AUDIT-H3: one smart-control entry with a bad setting does not stop the env outlets."""
    freezer.move_to("2026-11-20T11:00:00+00:00")
    await hass.config.async_set_time_zone("Europe/Berlin")
    # sf.set_smart_control stores ``settings`` unvalidated (e.g. a template that rendered
    # "unavailable"); the card itself sends numbers.
    entry = make_entry(options={**LIGHT_ENV, "smart_control": {CB_LC: {
        "enabled": True, "target": "unavailable"}}})
    await setup_entry(hass, entry)
    rt = entry.runtime_data
    link = await device(hass, entry, STRIP, STRIP_FRAME)
    link.responder = config_responder({"outlet": OUTLETS})
    await rt.control.tick()
    await hass.async_block_till_done()
    assert _outlet_writes(link, 2), "Light Env never switched the outlet"
    await unload(hass, entry)
