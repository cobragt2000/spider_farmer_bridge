"""Services and the command gate (items 1 and 8)."""
from __future__ import annotations

import json
from typing import Any

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

from custom_components.sf.const import DOMAIN

from .kit import CB, CB_LC, STRIP, STRIP_FRAME, STRIP_LC, device, frame, setup_entry, unload

CB_ENTITY = "sensor.sf_dp1_temperature"
OUTLET_SUB = "select.sf_ac5_outlet_1_mode"

WRITE_CALLS: list[tuple[str, dict[str, Any]]] = [
    ("set_se_schedule", {"entity_id": CB_ENTITY, "periods": [{"days": [1], "start": "08:00",
                                                              "end": "20:00"}]}),
    ("set_alarm_settings", {"entity_id": CB_ENTITY, "settings": {"climate": []}}),
    ("set_plan", {"entity_id": CB_ENTITY, "stages": [], "enabled": True}),
    ("apply_bundle", {"entity_id": CB_ENTITY, "module": "fan", "settings": {"mode": "Manual"}}),
    ("set_outlet_schedule", {"entity_id": OUTLET_SUB, "periods": []}),
    ("set_outlet_config", {"entity_id": OUTLET_SUB, "mode": "Manual"}),
]


async def _two_devices(hass: HomeAssistant, **kw: Any) -> Any:
    entry = await setup_entry(hass, **kw)
    cb = await device(hass, entry, CB)
    strip = await device(hass, entry, STRIP, STRIP_FRAME)
    return entry, cb, strip


@pytest.mark.parametrize(("service", "data"), WRITE_CALLS)
async def test_device_writes_respect_allow_control(hass: HomeAssistant, service: str,
                                                   data: dict[str, Any]) -> None:
    """The five services that bypassed the switch in the original code and the rest."""
    entry, cb, strip = await _two_devices(hass, allow_control=False)
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, service, data, blocking=True)
    assert err.value.translation_key == "control_disabled"
    assert not [r for r in cb.sent + strip.sent if r["method"].startswith("set")]
    await unload(hass, entry)


async def test_reboot_and_cleaning_keys(hass: HomeAssistant) -> None:
    entry, _, _ = await _two_devices(hass, allow_control=False)
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "reboot_device", {"entity_id": CB_ENTITY},
                                       blocking=True)
    assert err.value.translation_key == "control_disabled_reboot"
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "set_sensor_heating",
                                       {"entity_id": CB_ENTITY, "on": True}, blocking=True)
    assert err.value.translation_key == "control_disabled_cleaning"
    await unload(hass, entry)


async def test_reboot_of_an_offline_device_raises(hass: HomeAssistant) -> None:
    """The original code service ignored an offline device silently."""
    entry, cb, _ = await _two_devices(hass)
    entry.runtime_data.hub.link_closed(cb)
    await hass.async_block_till_done()
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "reboot_device", {"entity_id": CB_ENTITY},
                                       blocking=True)
    assert err.value.translation_key == "device_offline_reboot"
    await unload(hass, entry)


async def test_reboot_sends_once_per_controller(hass: HomeAssistant) -> None:
    entry, cb, _ = await _two_devices(hass)
    await hass.services.async_call(DOMAIN, "reboot_device", {"entity_id": [
        CB_ENTITY, "sensor.sf_dp1_humidity"]}, blocking=True)
    assert [r["method"] for r in cb.sent].count("setDevRestart") == 1
    await unload(hass, entry)


async def test_unread_block_is_refused_with_a_translated_error(hass: HomeAssistant) -> None:
    entry, _, _ = await _two_devices(hass)
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, "set_alarm_settings", {
            "entity_id": CB_ENTITY, "settings": {"climate": []}}, blocking=True)
    assert err.value.translation_key == "block_not_loaded"
    await unload(hass, entry)


async def test_outlet_switch_command_reaches_the_strip(hass: HomeAssistant) -> None:
    entry, _, strip = await _two_devices(hass)
    frame(entry, strip, "getConfigField", {"outlet": {"O1": {"modeType": 0, "mOnOff": 0}}},
          msgId="x")
    await hass.async_block_till_done()
    await hass.services.async_call("switch", "turn_on", {"entity_id": "switch.sf_ac5_outlet_1"},
                                   blocking=True)
    sets = [r for r in strip.sent if r["method"] == "setConfigField"]
    assert sets and sets[-1]["params"]["keyPath"] == ["outlet", "O1"]
    await unload(hass, entry)


async def test_set_outlet_schedule_accepts_the_bare_switch_entity(hass: HomeAssistant) -> None:
    """The outlet switch's own uid is bare (``ggs_{mac}_outlet_{n}``, no trailing field);
    set_outlet_schedule used to reject it because the resolver required a trailing ``_``."""
    entry, _, strip = await _two_devices(hass)
    frame(entry, strip, "getConfigField", {"outlet": {"O1": {"modeType": 0, "mOnOff": 0}}},
          msgId="x")
    await hass.async_block_till_done()
    await hass.services.async_call(DOMAIN, "set_outlet_schedule", {
        "entity_id": "switch.sf_ac5_outlet_1",
        "periods": [{"start": "06:00", "end": "18:00"}]}, blocking=True)
    sets = [r for r in strip.sent if r["method"] == "setConfigField"]
    assert sets and sets[-1]["params"]["keyPath"] == ["outlet", "O1"]
    await unload(hass, entry)


async def test_card_option_lands_in_options_and_attribute(hass: HomeAssistant) -> None:
    entry, cb, _ = await _two_devices(hass)
    frame(entry, cb, "getConfigFile", {"configFile": {"alarm": {"temp": {"enabled": 1}}}})
    await hass.async_block_till_done()
    await hass.services.async_call(DOMAIN, "set_card_option", {
        "entity_id": CB_ENTITY, "key": "hide_tabs", "value": "logs"}, blocking=True)
    await hass.async_block_till_done()
    assert entry.options["card_options"][CB_LC] == {"hide_tabs": "logs"}
    st = hass.states.get("sensor.sf_dp1_alarm_settings")
    assert st.attributes["card_options"] == {"hide_tabs": "logs"}
    assert st.attributes["sf_device"] == CB_LC
    await unload(hass, entry)


async def test_strip_sensor_smart_and_outlet_env_options(hass: HomeAssistant) -> None:
    entry, _, _ = await _two_devices(hass)
    hass.states.async_set("sensor.ext_t", "70", {"unit_of_measurement": "°F"})
    await hass.services.async_call(DOMAIN, "set_strip_sensor", {
        "entity_id": "switch.sf_ac5_outlet_1", "source": "external",
        "temp_entity": "sensor.ext_t"}, blocking=True)
    await hass.async_block_till_done()
    assert entry.options["strip_sensors"][STRIP_LC] == {"source": "external",
                                                        "temp": "sensor.ext_t", "humi": ""}
    assert entry.options["card_options"][STRIP_LC]["temp_source"] == "external"
    assert hass.states.get("sensor.sf_ac5_temperature").state == "21.11"
    await hass.services.async_call(DOMAIN, "set_smart_control", {
        "entity_id": CB_ENTITY, "enabled": True, "settings": {"target": 50}}, blocking=True)
    await hass.async_block_till_done()
    assert entry.options["smart_control"][CB_LC] == {"target": 50, "enabled": True}
    assert json.loads(entry.options["card_options"][CB_LC]["smart"])["target"] == 50
    assert CB_LC in entry.runtime_data.control.smart
    await hass.services.async_call(DOMAIN, "set_outlet_env", {
        "entity_id": OUTLET_SUB, "enabled": True, "mode": "Light Env", "direction": "Day"},
        blocking=True)
    await hass.async_block_till_done()
    assert entry.options["outlet_env"][STRIP_LC]["1"]["mode"] == "Light Env"
    assert 1 in entry.runtime_data.outlet_env.outlets[STRIP_LC]
    await hass.services.async_call(DOMAIN, "set_outlet_env", {
        "entity_id": OUTLET_SUB, "enabled": False}, blocking=True)
    await hass.async_block_till_done()
    assert STRIP_LC not in entry.options["outlet_env"]
    await unload(hass, entry)


@pytest.mark.parametrize("service", ["ai_learn", "ai_reseed", "ai_delete_profile"])
async def test_optional_features_report_unavailable(hass: HomeAssistant, service: str) -> None:
    entry = await setup_entry(hass)
    with pytest.raises(HomeAssistantError) as err:
        await hass.services.async_call(DOMAIN, service, {}, blocking=True)
    assert err.value.translation_key == "feature_unavailable"
    await unload(hass, entry)


async def test_apply_bundle_aliases_and_unknown_module(hass: HomeAssistant) -> None:
    entry, cb, _ = await _two_devices(hass)
    await hass.services.async_call(DOMAIN, "apply_bundle", {
        "entity_id": CB_ENTITY, "module": "nope", "settings": {}}, blocking=True)
    assert not [r for r in cb.sent if r["method"] == "setConfigField"]
    await unload(hass, entry)
