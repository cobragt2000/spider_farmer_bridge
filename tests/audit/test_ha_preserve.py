"""AUDIT (HA layer): the preserve snapshot is re-applied on every start.

``async_setup_entry`` starts a ``Preserver`` whenever ``/config/sf/preserved_registry.json``
exists, and ``async_unload_entry`` rewrites that file on every unload (preserve_on_remove defaults
to on). Home Assistant does not unload config entries when it stops, so after a restart the file
is as old as the last reload/unload. The rewrite added ``disabled_by``/``hidden_by`` to what is
applied, so a customisation the user undid since then comes back.
"""
from __future__ import annotations

from pathlib import Path

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from tests.ha.conftest import _enable, hass_config_dir  # noqa: F401 - fixtures
from tests.ha.kit import CB, device, setup_entry, unload

EID = "sensor.sf_dp1_co2"


async def _restart_without_unload(hass: HomeAssistant, entry, stale: str, path: Path) -> None:
    """HA stop + start: no unload runs at stop, so the snapshot on disk stays ``stale``."""
    await unload(hass, entry)                      # stops the runtime (and rewrites the file)
    path.write_text(stale)  # noqa: ASYNC240 - ... which a real shutdown would not have done
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def test_unhidden_entity_stays_visible_after_a_restart(hass: HomeAssistant) -> None:
    """AUDIT-H4: a stale snapshot does not re-hide an entity the user un-hid since."""
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    reg = er.async_get(hass)
    reg.async_update_entity(EID, hidden_by=er.RegistryEntryHider.USER)
    assert await hass.config_entries.async_reload(entry.entry_id)   # e.g. a Mappings save
    await hass.async_block_till_done()
    path = Path(hass.config.path("sf", "preserved_registry.json"))
    stale = path.read_text()  # noqa: ASYNC240

    reg.async_update_entity(EID, hidden_by=None)                     # user un-hides it
    await _restart_without_unload(hass, entry, stale, path)

    assert reg.async_get(EID).hidden_by is None, "the entity was hidden again by the snapshot"
    await unload(hass, entry)


async def test_cleared_name_is_not_refilled_on_restart(hass: HomeAssistant) -> None:
    """AUDIT-H4: the snapshot is applied once, when an entity is created."""
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    reg = er.async_get(hass)
    reg.async_update_entity(EID, name="Tent CO2")
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    path = Path(hass.config.path("sf", "preserved_registry.json"))
    stale = path.read_text()  # noqa: ASYNC240

    reg.async_update_entity(EID, name=None)
    await _restart_without_unload(hass, entry, stale, path)

    assert reg.async_get(EID).name is None
    await unload(hass, entry)
