"""Naming: one computation for creation and slot reconcile (analyse/2 §5 item 2)."""
from __future__ import annotations

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from custom_components.sf.const import DOMAIN
from custom_components.sf.core.api import TempUnit
from custom_components.sf.ha import descriptions as desc
from custom_components.sf.ha.slots import expected_entity_id, reconcile_registry

from .kit import CB, device, setup_entry, unload

CB2 = "0A1B2C3D4E02"
FRAME = {"sensor": {"temp": 24.5, "humi": 61.0, "co2": 800, "vpd": 1.0, "ppfd": 300,
                    "isDaySensor": 1, "isDayEnvTarget": 1},
         "fan": {"mOnOff": 1, "mLevel": 7}, "blower": {"mOnOff": 1, "mLevel": 50},
         "light": {"mOnOff": 1, "mLevel": 50}, "light2": {"mOnOff": 1, "mLevel": 50},
         "heater": {"mLevel": 0}, "humidifier": {"on": 0}, "dehumidifier": {"mLevel": 0}}


@pytest.mark.parametrize("dtype", ["cb", "ps5", "ps10", "st", "lc", "se"])
def test_reconcile_index_matches_creation_for_every_entity(dtype: str) -> None:
    ref = desc.DeviceRef.of("0a1b2c3d4e5f", dtype, "zz9")
    descs = desc.build_device_entities(ref, desc.Evidence(), TempUnit.FAHRENHEIT)
    descs += desc.env_entities(ref, TempUnit.FAHRENHEIT)
    descs += desc.air_calibration_entities(ref, TempUnit.FAHRENHEIT)
    descs += [desc.alarms_entity(ref), desc.alarm_settings_entity(ref), *desc.plan_entities(ref)]
    descs += desc.soil_entities(ref, "AbC1", "soil2")
    descs += desc.soil_calibration_entities(ref, "AbC1", "soil2", TempUnit.FAHRENHEIT)
    descs += desc.soil_avg_entities(ref)
    for n in (1, 7):
        descs.append(desc.outlet_mode_select(ref, n))
        for mode in desc.OUTLET_MODE_NAMES:
            descs += desc.outlet_mode_config(ref, n, mode, ["Average", "Soil 1"])
    for d in descs:
        assert expected_entity_id(d.platform, d.key, "zz9", {"abc1": "soil2"}) == d.entity_id, d.key


@pytest.mark.parametrize("lang", ["en", "de"])
async def test_reconcile_keeps_ids_in_any_language(hass: HomeAssistant, lang: str) -> None:
    """Reproduction from analyse/test_de_reconcile.py: German renamed 40 entities."""
    hass.config.language = lang
    entry = await setup_entry(hass)
    await device(hass, entry, CB, FRAME)
    reg = er.async_get(hass)
    before = sorted(e.entity_id for e in reg.entities.values() if e.platform == DOMAIN)
    assert len(before) > 100
    assert reconcile_registry(hass, entry.entry_id, dict(entry.options["device_slots"]), {}) == 0
    after = sorted(e.entity_id for e in reg.entities.values() if e.platform == DOMAIN)
    assert after == before
    await unload(hass, entry)


async def test_slot_swap_moves_every_entity(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB, FRAME)
    await device(hass, entry, CB2, FRAME)
    reg = er.async_get(hass)
    assert reg.async_get("fan.sf_dp1_fan").unique_id == "ggs_0a1b2c3d4e01_fan"
    swapped = {"0a1b2c3d4e01": "dp2", "0a1b2c3d4e02": "dp1"}
    assert reconcile_registry(hass, entry.entry_id, swapped, {}) > 100
    assert reg.async_get("fan.sf_dp1_fan").unique_id == "ggs_0a1b2c3d4e02_fan"
    assert reg.async_get("sensor.sf_dp2_vpd").unique_id == "ggs_0a1b2c3d4e01_vpd"
    assert reg.async_get("binary_sensor.sf_dp2_daytime_schedule").unique_id == (
        "ggs_0a1b2c3d4e01_is_day_env_target")
    assert not [e for e in reg.entities.values() if "migtmp" in e.entity_id]
    await unload(hass, entry)


async def test_user_renames_outside_sf_are_kept(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB, FRAME)
    reg = er.async_get(hass)
    reg.async_update_entity("sensor.sf_dp1_temperature", new_entity_id="sensor.tent_temp")
    reconcile_registry(hass, entry.entry_id, {"0a1b2c3d4e01": "dp7"}, {})
    assert reg.async_get("sensor.tent_temp") is not None
    assert reg.async_get("sensor.sf_dp7_humidity") is not None
    await unload(hass, entry)


async def test_soil_slots_are_numbered_per_panel(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB, {**FRAME, "sensors": [{"id": "AA11", "tempSoil": 20}]})
    await device(hass, entry, CB2, {**FRAME, "sensors": [{"id": "BB22", "tempSoil": 20}]})
    assert entry.options["soil_slots"] == {"aa11": "soil1", "bb22": "soil1"}
    assert hass.states.get("sensor.sf_dp1_soil1_temperature") is not None
    assert hass.states.get("sensor.sf_dp2_soil1_temperature") is not None
    await unload(hass, entry)
