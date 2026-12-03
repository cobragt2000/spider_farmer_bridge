"""Entity behaviour through Home Assistant: commands, rollback, derived values, availability."""
from __future__ import annotations

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er

from tests.core.hubkit import config_responder

from .kit import CB, CB_FRAME, STRIP, STRIP_FRAME, device, frame, setup_entry, unload

LIGHT = {"modeType": 0, "mOnOff": 1, "mLevel": 80, "timePeriod": [{"weekmask": 127}]}


async def test_light_brightness_command_uses_the_read_block(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    link.responder = config_responder({"light": LIGHT})
    await hass.services.async_call("light", "turn_on", {"entity_id": "light.sf_dp1_light_1",
                                                        "brightness": 128}, blocking=True)
    await hass.async_block_till_done()
    sets = [r for r in link.sent if r["method"] == "setConfigField"]
    assert sets[-1]["params"]["keyPath"] == ["device", "light"]
    assert sets[-1]["params"]["light"]["mLevel"] == 50
    await unload(hass, entry)


async def test_outlet_mode_select_rolls_back_on_failure(hass: HomeAssistant) -> None:
    """The baseline left the swapped entities in place when the write failed (§5 item 8)."""
    entry = await setup_entry(hass, allow_control=False)
    await device(hass, entry, STRIP, STRIP_FRAME)
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("select", "select_option", {
            "entity_id": "select.sf_ac5_outlet_1_mode", "option": "Cycle"}, blocking=True)
    await hass.async_block_till_done()
    assert hass.states.get("select.sf_ac5_outlet_1_mode").state == "Manual"
    assert er.async_get(hass).async_get("number.sf_ac5_outlet_1_cycle_run") is None
    await unload(hass, entry)


async def test_leaf_vpd_follows_hub_values_and_offset(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    first = hass.states.get("sensor.sf_dp1_leaf_vpd").state
    await hass.services.async_call("number", "set_value", {
        "entity_id": "number.sf_dp1_leaf_offset", "value": 0}, blocking=True)
    await hass.async_block_till_done()
    second = hass.states.get("sensor.sf_dp1_leaf_vpd").state
    assert float(second) > float(first)          # a warmer leaf has a higher VPD
    reg = er.async_get(hass)
    reg.async_update_entity("sensor.sf_dp1_temperature", new_entity_id="sensor.renamed_temp")
    await hass.async_block_till_done()
    frame(entry, link, "getDevSta", {**CB_FRAME, "sensor": {"temp": 30.0, "humi": 61.0}})
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_leaf_vpd").state != second  # still follows (§5 item 7)
    await unload(hass, entry)


async def test_device_offline_makes_its_entities_unavailable(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    assert hass.states.get("sensor.sf_dp1_temperature").state == "24.5"
    entry.runtime_data.hub.link_closed(link)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_temperature").state == "unavailable"
    assert hass.states.get("number.sf_dp1_leaf_vpd_min").state == "0.8"   # local preference
    await unload(hass, entry)


async def test_german_names_keep_english_entity_ids(hass: HomeAssistant) -> None:
    hass.config.language = "de"
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    reg = er.async_get(hass)
    fan = reg.async_get("fan.sf_dp1_fan")
    assert fan is not None and fan.translation_key == "fan"
    assert reg.async_get("button.sf_dp1_reboot") is not None
    await unload(hass, entry)


async def test_text_rejects_invalid_times(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    with pytest.raises(Exception):  # noqa: B017 - HA validates the pattern first
        await hass.services.async_call("text", "set_value", {
            "entity_id": "text.sf_dp1_env_day_start", "value": "25:99"}, blocking=True)
    assert not [r for r in link.sent if r["method"] == "setConfigField"]
    await unload(hass, entry)
