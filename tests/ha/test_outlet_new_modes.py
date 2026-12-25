"""The new outlet modes in Home Assistant: offered by firmware, shown, and never adopted."""
from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from .kit import STRIP, STRIP_FRAME, STRIP_LC, device, frame, make_entry, setup_entry, unload

MODE = "select.sf_ac5_outlet_1_mode"


def options(hass: HomeAssistant, eid: str = MODE) -> list[str]:
    return list(hass.states.get(eid).attributes["options"])


async def report(hass: HomeAssistant, entry: Any, link: Any, **obj: Any) -> None:
    frame(entry, link, "getConfigField", {"outlet": {"O1": {"mOnOff": 0, **obj}}})
    await hass.async_block_till_done()


async def test_the_mode_list_follows_the_firmware(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, STRIP, {**STRIP_FRAME, "sys": {"ver": "3.14"}})
    assert "Substrate Heating" not in options(hass) and "Drip Irrigation" in options(hass)
    frame(entry, link, "getDevSta", {**STRIP_FRAME, "sys": {"ver": "3.23"}})
    await hass.async_block_till_done()
    assert "Substrate Heating" in options(hass)
    assert "Auto Refill" not in options(hass)                    # set up in the app
    assert not [o for o in options(hass) if o.startswith(("Fan", "Blower"))]
    await unload(hass, entry)


async def test_heating_and_refill_are_shown_with_their_settings(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, STRIP, {**STRIP_FRAME, "sys": {"ver": "3.23"}})
    await report(hass, entry, link, modeType=16, heatingSoil={"target": 25.0, "trigger": 20.0})
    assert hass.states.get(MODE).state == "Substrate Heating"
    target = hass.states.get("number.sf_ac5_outlet_1_heat_target")
    assert target.state in ("25", "77") and target.attributes["max"] in (43, 109)
    await report(hass, entry, link, modeType=15, addWater={"time": 300})
    assert hass.states.get(MODE).state == "Auto Refill" and "Auto Refill" in options(hass)
    assert hass.states.get("number.sf_ac5_outlet_1_refill_max").state == "5"
    assert hass.states.get("number.sf_ac5_outlet_1_heat_target") is None
    await report(hass, entry, link, modeType=0)
    assert hass.states.get(MODE).state == "Manual" and "Auto Refill" not in options(hass)
    await unload(hass, entry)


async def test_a_new_mode_hands_an_adopted_outlet_back(hass: HomeAssistant) -> None:
    hass.states.async_set("sensor.ext_t", "20.0", {"unit_of_measurement": "°C"})
    entry = make_entry(options={"strip_sensors": {STRIP_LC: {"source": "external",
                                                             "temp": "sensor.ext_t"}}})
    await setup_entry(hass, entry)
    link = await device(hass, entry, STRIP, {**STRIP_FRAME, "sys": {"ver": "3.23"}})
    await report(hass, entry, link, modeType=3, tempAdd=1)
    assert entry.options["outlet_env"][STRIP_LC]["1"]["mode"] == "Temperature"
    await report(hass, entry, link, modeType=16, heatingSoil={"target": 25.0, "trigger": 20.0})
    assert STRIP_LC not in entry.options["outlet_env"]
    assert hass.states.get(MODE).state == "Substrate Heating"
    # A fan shares modeType 3 with Temperature; it stays with the device.
    await report(hass, entry, link, modeType=3, tempAdd=2, devType=12)
    assert STRIP_LC not in entry.options["outlet_env"]
    await unload(hass, entry)


async def test_station_fan_is_offered_and_shown(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, "0A1B2C3D4E07",
                        {"outlet": {"O1": {"mOnOff": 0, "on": 0}}, "sys": {"ver": "1.13"}})
    eid = "select.sf_st1_outlet_1_mode"
    assert "Fan (Temperature & Humidity)" in options(hass, eid)
    await report(hass, entry, link, modeType=13, devType=12)
    assert hass.states.get(eid).state == "Fan (Temperature & Humidity)"
    await report(hass, entry, link, modeType=7, devType=3)
    assert hass.states.get(eid).state == "Blower (Temperature Priority)"
    await unload(hass, entry)
