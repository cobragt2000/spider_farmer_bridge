"""Helpers of the options flow: device lists, accessory decisions, device migration.

Port of original and migrate.py.
"""
from __future__ import annotations

import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from ..const import CONF_COMPONENTS, CONF_DEVICE_SLOTS, DOMAIN
from .descriptions import TOGGLEABLE_BLOCKS
from .entities import device_mac, find_device

_LOGGER = logging.getLogger(__name__)


def runtime_of(entry: ConfigEntry) -> Any:
    rt = getattr(entry, "runtime_data", None)
    return rt if rt is not None and not getattr(rt, "stopped", True) else None


def device_names(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, str]:
    """{mac: name} of the controllers that still exist."""
    out: dict[str, str] = {}
    for device in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id):
        if mac := device_mac(device):
            out[mac] = device.name_by_user or device.name or mac
    return out


def present_macs(hass: HomeAssistant, entry: ConfigEntry) -> set[str]:
    return set(device_names(hass, entry))


def soil_hosts(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, str]:
    """serial (lower) -> slot of the panel its readings live under."""
    slots = (entry.options or {}).get(CONF_DEVICE_SLOTS, {})
    out: dict[str, str] = {}
    for e in er.async_get(hass).entities.values():
        uid = e.unique_id or ""
        if e.platform != DOMAIN or not uid.startswith("ggs_") or "_soil_" not in uid:
            continue
        mac_part = uid[4:].split("_soil_", 1)[0]
        body = uid[4 + len(mac_part) + len("_soil_"):]
        serial, _, sfx = body.rpartition("_")
        if sfx in ("temperature", "moisture", "ec"):
            out[serial.lower()] = slots.get(mac_part, "")
    return out


def toggle_macs(hass: HomeAssistant, entry: ConfigEntry) -> list[str]:
    """Controllers offered in the accessories step, by slot; SE lights excluded."""
    slots = (entry.options or {}).get(CONF_DEVICE_SLOTS, {})
    macs: set[str] = set()
    for e in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
        if (e.unique_id or "").startswith("ggs_"):
            macs.add((e.unique_id or "")[4:].partition("_")[0])
    macs |= set((entry.options or {}).get(CONF_COMPONENTS, {}))
    macs |= set(slots)
    macs &= present_macs(hass, entry)
    return [m for m in sorted(macs, key=lambda m: slots.get(m, m))
            if not str(slots.get(m, "")).startswith("se")]


def device_toggle_blocks(hass: HomeAssistant, entry: ConfigEntry, mac: str) -> list[str]:
    """Accessories this controller reports or has a decision for."""
    uids = {e.unique_id for e in er.async_entries_for_config_entry(er.async_get(hass),
                                                                   entry.entry_id)
            if (e.unique_id or "").startswith(f"ggs_{mac}_")}
    present = {b for b, uid in (("light", "light_1"), ("light2", "light_2"), ("fan", "fan"))
               if f"ggs_{mac}_{uid}" in uids}
    decided = set((entry.options or {}).get(CONF_COMPONENTS, {}).get(mac, {}))
    blocks = present | (decided & set(TOGGLEABLE_BLOCKS))
    return [b for b in TOGGLEABLE_BLOCKS if b in blocks]


def component_enabled(entry: ConfigEntry, mac: str, block: str) -> bool:
    return (entry.options or {}).get(CONF_COMPONENTS, {}).get(mac, {}).get(block, True) is not False


def apply_component_decisions(hass: HomeAssistant, entry: ConfigEntry,
                              decisions: dict[tuple[str, str], bool]) -> None:
    """Persist decisions, tear down hidden accessories, reload."""
    comps = {m: dict(v) for m, v in (entry.options or {}).get(CONF_COMPONENTS, {}).items()}
    touched = set()
    for (mac, block), val in decisions.items():
        comps.setdefault(mac, {})[block] = bool(val)
        touched.add(mac)
    hass.config_entries.async_update_entry(entry, options={**(entry.options or {}),
                                                           CONF_COMPONENTS: comps})
    if (rt := runtime_of(entry)) is not None:
        for mac in touched:
            rt.discovery.prune_toggled(mac, rt.discovery.type_for_mac(mac))
    hass.config_entries.async_schedule_reload(entry.entry_id)


def _move_entities(ent_reg: er.EntityRegistry, old_device_id: str, new_device_id: str,
                   prefix_old: str, prefix_new: str) -> tuple[int, list[str]]:
    """Re-key the entities of one device onto the replacement; its duplicates are removed."""
    moved = 0
    errors: list[str] = []
    for entity in list(er.async_entries_for_device(ent_reg, old_device_id,
                                                   include_disabled_entities=True)):
        uid = entity.unique_id or ""
        if not uid.startswith(prefix_old):
            continue
        new_uid = prefix_new + uid[len(prefix_old):]
        dup = ent_reg.async_get_entity_id(entity.domain, DOMAIN, new_uid)
        if dup and dup != entity.entity_id:
            ent_reg.async_remove(dup)
        try:
            ent_reg.async_update_entity(entity.entity_id, new_unique_id=new_uid,
                                        device_id=new_device_id)
            moved += 1
        except (ValueError, KeyError) as exc:
            errors.append(f"{entity.entity_id}: {exc}")
    return moved, errors


def migrate_device(hass: HomeAssistant, entry: ConfigEntry, old_device_id: str,
                   new_device_id: str) -> tuple[int, list[str]]:
    """Move the old device's entity identities onto its replacement (original migrate.py)."""
    dev_reg = dr.async_get(hass)
    ent_reg = er.async_get(hass)
    old_dev, new_dev = dev_reg.async_get(old_device_id), dev_reg.async_get(new_device_id)
    if old_dev is None or new_dev is None:
        return 0, ["source or target device no longer exists"]
    old_mac, new_mac = device_mac(old_dev), device_mac(new_dev)
    if not old_mac or not new_mac:
        return 0, ["could not determine device MACs"]
    if old_mac == new_mac:
        return 0, ["source and target are the same device"]
    if old_dev.model and new_dev.model and old_dev.model != new_dev.model:
        return 0, [f"device type mismatch: {old_dev.model} -> {new_dev.model}"]
    prefix_old, prefix_new = f"ggs_{old_mac}_", f"ggs_{new_mac}_"
    migrated, errors = _move_entities(ent_reg, old_device_id, new_device_id, prefix_old,
                                      prefix_new)
    # The Environment targets live on the sub-device ggs_<mac>_env (the original code left
    # them, with their history, on an orphaned sub-device under the old MAC).
    old_env = find_device(dev_reg, f"ggs_{old_mac}_env", entry.entry_id)
    if old_env is not None:
        new_env = find_device(dev_reg, f"ggs_{new_mac}_env", entry.entry_id)
        if new_env is None:
            new_env = dev_reg.async_get_or_create(
                config_entry_id=entry.entry_id, identifiers={(DOMAIN, f"ggs_{new_mac}_env")},
                manufacturer=old_env.manufacturer, model=old_env.model,
                name=f"{new_dev.name or new_mac} Environment")
            dev_reg.async_update_device(new_env.id, via_device_id=new_device_id)
        moved, env_errors = _move_entities(ent_reg, old_env.id, new_env.id, prefix_old,
                                           prefix_new)
        migrated += moved
        errors += env_errors
        if not env_errors:
            dev_reg.async_remove_device(old_env.id)
    if migrated and not errors:
        dev_reg.async_remove_device(old_device_id)
        slots = dict((entry.options or {}).get(CONF_DEVICE_SLOTS, {}))
        if old_mac in slots:
            slots[new_mac] = slots.pop(old_mac)
            hass.config_entries.async_update_entry(
                entry, options={**(entry.options or {}), CONF_DEVICE_SLOTS: slots})
    _LOGGER.info("Device migration %s -> %s: %d entities moved, %d errors", old_mac, new_mac,
                 migrated, len(errors))
    return migrated, errors
