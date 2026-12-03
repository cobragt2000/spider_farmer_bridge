"""Keep-offline, startup grace, soil staleness, restore guard, preserve."""
from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from custom_components.sf.const import DOMAIN

from .kit import CB, CB_FRAME, CB_LC, device, frame, isolate, make_entry, setup_entry, unload

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import async_fire_time_changed, mock_restore_cache
except ImportError:  # older cores
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        async_fire_time_changed,
        mock_restore_cache,
    )

CB2 = "0A1B2C3D4E02"


async def test_offline_device_survives_restart_until_grace(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    assert hass.states.get("sensor.sf_dp1_temperature").state == "24.5"
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    st = hass.states.get("sensor.sf_dp1_temperature")
    assert st.state == "24.5"                         # recreated from the registry, restored
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=121))
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_temperature").state == "unavailable"
    await unload(hass, entry)


async def test_keep_offline_off_prunes_unseen_devices_only(hass: HomeAssistant) -> None:
    entry = make_entry(keep_offline_entities=False)
    await setup_entry(hass, entry)
    await device(hass, entry, CB)
    await device(hass, entry, CB2)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    await device(hass, entry, CB)                     # only CB comes back
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=121))
    await hass.async_block_till_done()
    devs = {i for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id)
            for _, i in d.identifiers}
    # The connected panel keeps its Environment sub-device (the original code removed it).
    assert devs == {f"ggs_{CB_LC}", f"ggs_{CB_LC}_env"}
    await unload(hass, entry)


async def test_soil_probe_goes_stale(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB, {**CB_FRAME, "sensors": [{"id": "AA11",
                                                                  "tempSoil": 20.5}]})
    assert hass.states.get("sensor.sf_dp1_soil1_temperature").state == "20.5"
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=200))
    entry.runtime_data.adapter._soil_seen = {
        k: v - 200 for k, v in entry.runtime_data.adapter._soil_seen.items()}
    entry.runtime_data.adapter._check_soil()
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_soil1_temperature").state == "unavailable"
    frame(entry, link, "getDevSta", {**CB_FRAME, "sensors": [{"id": "AA11", "tempSoil": 21}]})
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_soil1_temperature").state == "21"
    await unload(hass, entry)


async def test_restore_guard_skips_another_devices_state(hass: HomeAssistant) -> None:
    mock_restore_cache(hass, [
        State("sensor.sf_dp1_humidity", "40.0", {"sf_device": "ffffffffffff"}),
        State("sensor.sf_dp1_temperature", "30.0", {"sf_device": CB_LC,
                                                    "unit_of_measurement": "°C"}),
    ])
    isolate(hass)
    entry = make_entry()
    entry.add_to_hass(hass)
    dev = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, f"ggs_{CB_LC}")},
        name="SF Display Panel 4E01", model="Display Panel")
    reg = er.async_get(hass)
    for key in ("humidity", "temperature"):
        reg.async_get_or_create("sensor", DOMAIN, f"ggs_{CB_LC}_{key}", config_entry=entry,
                                device_id=dev.id, suggested_object_id=f"sf_dp1_{key}")
    hass.config_entries.async_update_entry(entry, options={**entry.options,
                                                           "device_slots": {CB_LC: "dp1"}})
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_dp1_temperature").state == "30.0"
    assert hass.states.get("sensor.sf_dp1_humidity").state == "unknown"
    await unload(hass, entry)


async def test_preserve_restores_names_on_reinstall(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    reg = er.async_get(hass)
    reg.async_update_entity("sensor.sf_dp1_temperature", name="Tent air")
    await unload(hass, entry)
    path = Path(hass.config.path("sf", "preserved_registry.json"))
    snap = json.loads(path.read_text())  # noqa: ASYNC240
    assert snap["version"] == 1
    assert snap["entities"][f"ggs_{CB_LC}_temperature"]["name"] == "Tent air"
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert path.exists()  # noqa: ASYNC240 - preserve_on_remove defaults to on
    entry2 = await setup_entry(hass)
    await device(hass, entry2, CB)
    assert reg.async_get("sensor.sf_dp1_temperature").name == "Tent air"
    await unload(hass, entry2)
