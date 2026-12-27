"""AUDIT (options flow "Migrate device"): the Environment sub-device is not migrated (inherited)."""
from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from custom_components.sf.const import DOMAIN
from custom_components.sf.ha.flow_helpers import migrate_device
from tests.ha.conftest import _enable, hass_config_dir  # noqa: F401 - fixtures
from tests.ha.kit import CB, CB_LC, device, setup_entry, unload

NEW = "0A1B2C3D4E02"
NEW_LC = NEW.lower()


async def test_migration_moves_the_environment_targets_too(hass: HomeAssistant) -> None:
    """(inherited) The Environment sub-device's entities are migrated as well."""
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    await device(hass, entry, NEW)
    ereg = er.async_get(hass)
    lookup = entry.runtime_data.entities.dev_by_ident
    old_dev, new_dev = lookup(f"ggs_{CB_LC}"), lookup(f"ggs_{NEW_LC}")
    eid = ereg.async_get_entity_id("number", DOMAIN, f"ggs_{CB_LC}_env_temp_day")
    assert eid == "number.sf_dp1_env_temp_day"
    migrated, problems = migrate_device(hass, entry, old_dev.id, new_dev.id)
    assert migrated and not problems
    assert ereg.async_get(eid).unique_id == f"ggs_{NEW_LC}_env_temp_day", (
        "the history-carrying env entity was left on the old MAC")
    assert lookup(f"ggs_{CB_LC}_env") is None, "orphaned Environment device"
    assert ereg.async_get(eid).device_id == lookup(f"ggs_{NEW_LC}_env").id
    assert ereg.async_get("number.sf_dp2_env_temp_day") is None, "replacement's duplicate kept"
    await unload(hass, entry)


async def test_migration_creates_the_missing_environment_device(hass: HomeAssistant) -> None:
    """A replacement without an Environment sub-device of its own gets one, linked to it."""
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    await device(hass, entry, NEW)
    lookup = entry.runtime_data.entities.dev_by_ident
    old_dev, new_dev = lookup(f"ggs_{CB_LC}"), lookup(f"ggs_{NEW_LC}")
    dr.async_get(hass).async_remove_device(lookup(f"ggs_{NEW_LC}_env").id)
    await hass.async_block_till_done()
    migrated, problems = migrate_device(hass, entry, old_dev.id, new_dev.id)
    assert migrated and not problems
    env = lookup(f"ggs_{NEW_LC}_env")
    assert env.via_device_id == new_dev.id
    assert er.async_get(hass).async_get("number.sf_dp1_env_temp_day").device_id == env.id
    await unload(hass, entry)
