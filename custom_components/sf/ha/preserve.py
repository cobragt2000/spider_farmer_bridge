"""Customisations that survive removing and re-adding the integration.

Port of original preserve.py. ``/config/sf/preserved_registry.json`` (schema version 1) keeps entity
and device customisations keyed by unique id / device identifier. Changes against the original code
: the registries are read on the event loop and only the file write runs in the
executor (the original code read them from an executor thread); ``disabled_by``/``hidden_by`` are
restored too (they were captured but never applied); the snapshot is applied to each entity and
device once, when its registry entry is created (also for devices that join after the startup
grace). Entries that already existed when the entry was set up are never touched: HA does not
unload entries when it stops, so after a restart the file is as old as the last reload, and
re-applying it re-hid entities or re-filled names the user had cleared since.
"""
from __future__ import annotations

import contextlib
import json
import logging
import os
from typing import Any

from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from ..const import DOMAIN, PRESERVE_FILE, SF_DIR

_LOGGER = logging.getLogger(__name__)


def snapshot_path(hass: HomeAssistant) -> str:
    return hass.config.path(SF_DIR, PRESERVE_FILE)


@callback
def build_snapshot(hass: HomeAssistant, entry_id: str) -> dict[str, Any]:
    """Entity + device customisations of this entry."""
    entities: dict[str, dict[str, Any]] = {}
    entity_ids: list[str] = []
    for e in er.async_entries_for_config_entry(er.async_get(hass), entry_id):
        uid = e.unique_id or ""
        if not uid.startswith("ggs_"):
            continue
        entity_ids.append(e.entity_id)
        cust: dict[str, Any] = {}
        if e.name is not None:
            cust["name"] = e.name
        if e.icon is not None:
            cust["icon"] = e.icon
        if e.area_id is not None:
            cust["area_id"] = e.area_id
        if e.disabled_by is not None:
            cust["disabled_by"] = str(e.disabled_by)
        if e.hidden_by is not None:
            cust["hidden_by"] = str(e.hidden_by)
        if cust:
            cust["entity_id"] = e.entity_id
            entities[uid] = cust
    devices: dict[str, dict[str, Any]] = {}
    for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry_id):
        ident = next((i for dom, i in d.identifiers if dom == DOMAIN and i.startswith("ggs_")),
                     None)
        if ident is None:
            continue
        cust = {}
        if d.name_by_user is not None:
            cust["name_by_user"] = d.name_by_user
        if d.area_id is not None:
            cust["area_id"] = d.area_id
        if cust:
            devices[ident] = cust
    return {"version": 1, "entry_id": entry_id, "entities": entities, "devices": devices,
            "all_entity_ids": entity_ids}


def write_snapshot(path: str, data: dict[str, Any]) -> None:
    """Executor job: write the snapshot built on the loop."""
    if not data["entities"] and not data["devices"] and not data["all_entity_ids"]:
        return
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except OSError as exc:
        _LOGGER.warning("Could not write preservation snapshot: %s", exc)


def load_snapshot(path: str) -> dict[str, Any] | None:
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def delete_snapshot(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        pass
    except OSError as exc:
        _LOGGER.warning("Could not delete preservation snapshot: %s", exc)
    with contextlib.suppress(OSError):
        os.rmdir(os.path.dirname(path))


@callback
def registry_keys(hass: HomeAssistant, entry_id: str) -> tuple[set[str], set[str]]:
    """(entity unique ids, device identifiers) the registries hold for this entry right now."""
    uids = {e.unique_id for e in er.async_entries_for_config_entry(er.async_get(hass), entry_id)
            if e.unique_id}
    idents = {i for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry_id)
              for dom, i in d.identifiers if dom == DOMAIN}
    return uids, idents


class Preserver:
    """Applies a loaded snapshot to entities and devices as they are created."""

    def __init__(self, hass: HomeAssistant, entry_id: str, snap: dict[str, Any],
                 known: tuple[set[str], set[str]] = (set(), set())) -> None:
        self.hass = hass
        self.entry_id = entry_id
        self.snap = snap
        # Registry entries that existed before setup: not created now, never filled.
        self._done: set[str] = set(known[0]) | {f"dev:{i}" for i in known[1]}

    def start(self) -> CALLBACK_TYPE:
        self.apply()

        @callback
        def _created(event: Event[Any]) -> None:
            if event.data.get("action") == "create":
                self.apply()

        unsub_e = self.hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, _created)
        unsub_d = self.hass.bus.async_listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, _created)

        def _unsub() -> None:
            unsub_e()
            unsub_d()

        return _unsub

    @callback
    def apply(self) -> int:
        """Fill empty fields of newly created entities/devices."""
        ent_reg = er.async_get(self.hass)
        applied = 0
        ents: dict[str, Any] = self.snap.get("entities", {})
        for e in er.async_entries_for_config_entry(ent_reg, self.entry_id):
            uid = e.unique_id or ""
            cust = ents.get(uid)
            if not cust or uid in self._done:
                continue
            self._done.add(uid)
            updates: dict[str, Any] = {}
            for key in ("name", "icon", "area_id"):
                if cust.get(key) and getattr(e, key) is None:
                    updates[key] = cust[key]
            if cust.get("disabled_by") and e.disabled_by is None:
                updates["disabled_by"] = er.RegistryEntryDisabler(cust["disabled_by"])
            if cust.get("hidden_by") and e.hidden_by is None:
                updates["hidden_by"] = er.RegistryEntryHider(cust["hidden_by"])
            if updates:
                try:
                    ent_reg.async_update_entity(e.entity_id, **updates)
                    applied += 1
                except (ValueError, KeyError):
                    pass
        dev_reg = dr.async_get(self.hass)
        devs: dict[str, Any] = self.snap.get("devices", {})
        for d in dr.async_entries_for_config_entry(dev_reg, self.entry_id):
            ident = next((i for dom, i in d.identifiers if dom == DOMAIN
                          and i.startswith("ggs_")), None)
            cust = devs.get(ident or "")
            if not cust or f"dev:{ident}" in self._done:
                continue
            self._done.add(f"dev:{ident}")
            dupdates = {k: cust[k] for k in ("name_by_user", "area_id")
                        if cust.get(k) and getattr(d, k) is None}
            if dupdates:
                try:
                    dev_reg.async_update_device(d.id, **dupdates)
                    applied += 1
                except (ValueError, KeyError):
                    pass
        if applied:
            _LOGGER.info("Restored %d preserved customizations", applied)
        return applied


async def async_handle_removal(hass: HomeAssistant, preserve: bool) -> None:
    """Removal: keep the snapshot, or purge recorder data and the snapshot."""
    path = snapshot_path(hass)
    snap = await hass.async_add_executor_job(load_snapshot, path)
    if preserve:
        return
    entity_ids = list(snap.get("all_entity_ids", [])) if snap else []
    if entity_ids and hass.services.has_service("recorder", "purge_entities"):
        try:
            await hass.services.async_call("recorder", "purge_entities",
                                           {"entity_id": entity_ids, "keep_days": 0},
                                           blocking=True)
        except Exception as exc:
            _LOGGER.warning("recorder purge_entities failed: %s", exc)
    if entity_ids:
        try:
            from homeassistant.components.recorder import get_instance  # noqa: PLC0415
            instance = get_instance(hass)
            if instance is not None and hasattr(instance, "async_clear_statistics"):
                instance.async_clear_statistics(list(entity_ids))
        except Exception as exc:
            _LOGGER.debug("statistics clear skipped: %s", exc)
    await hass.async_add_executor_job(delete_snapshot, path)
