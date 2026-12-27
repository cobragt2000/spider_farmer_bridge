"""Entity creation, removal and the keep-offline restore.

Port of the original bus's entity factory: ``_add_defs``, ``platform_ready``, ``_remove_entity``, ``_prune_uids``,
``restore_registered_entities`` and the offline-device prune.
Platforms register an *adder* per platform; descriptions created before a platform is ready
wait in a queue.
"""
from __future__ import annotations

import logging
import re
from collections import defaultdict
from collections.abc import Callable, Iterable
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from ..const import (
    CONF_COMPONENTS,
    CONF_DEVICE_SLOTS,
    CONF_OUTLET_ENV,
    CONF_SMART_CONTROL,
    CONF_SOIL_SLOTS,
    CONF_SOIL_TYPES,
    CONF_STRIP_SENSORS,
    DOMAIN,
    OBJECT_PREFIX,
)
from . import descriptions as desc
from . import naming
from .descriptions import DeviceRef, Evidence, SfEntityDescription

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

Adder = Callable[[list[SfEntityDescription]], None]
_MAC_OPTION_MAPS = (CONF_DEVICE_SLOTS, CONF_COMPONENTS, CONF_STRIP_SENSORS, CONF_SMART_CONTROL,
                    CONF_OUTLET_ENV)


def find_device(reg: dr.DeviceRegistry, ident: str, entry_id: str) -> dr.DeviceEntry | None:
    """This entry's device; ``async_get_device`` goes away in Home Assistant 2027.9."""
    fn = getattr(reg, "async_get_device_by_identifier", None)
    if fn is not None:
        return fn((DOMAIN, ident), entry_id)  # type: ignore[no-any-return]
    return reg.async_get_device(identifiers={(DOMAIN, ident)})


def device_mac(device: dr.DeviceEntry) -> str | None:
    """MAC of one of our controller devices (identifier ``ggs_{mac}``), None for sub-devices."""
    for dom, ident in device.identifiers:
        if dom == DOMAIN and str(ident).startswith("ggs_") and "_" not in str(ident)[4:]:
            return str(ident)[4:]
    return None


def owner_mac(device: dr.DeviceEntry) -> str | None:
    """MAC of the controller a device belongs to, also for its ``ggs_{mac}_env`` sub-device."""
    for dom, ident in device.identifiers:
        if dom == DOMAIN and str(ident).startswith("ggs_"):
            return str(ident)[4:].split("_", 1)[0]
    return None


class EntityManager:
    """Creates entities from descriptions and removes them again."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.registered: set[str] = set()      # unique ids created this run
        self.pruned: set[str] = set()          # unique ids removed on purpose
        self._ready: dict[str, Adder] = {}
        self._pending: dict[str, list[SfEntityDescription]] = defaultdict(list)
        self.live: dict[str, Any] = {}         # unique id -> entity object (while added)
        # mac -> (device name, model) as last registered (device_display)
        self.display: dict[str, tuple[str, str]] = {}

    @property
    def entry_id(self) -> str:
        return self.rt.entry.entry_id

    # ── platforms ──────────────────────────────────────────────────────────

    @callback
    def platform_ready(self, platform: str, adder: Adder) -> None:
        self._ready[platform] = adder
        pending = self._pending.pop(platform, [])
        if pending:
            adder(pending)

    def stop(self) -> None:
        self._ready.clear()
        self._pending.clear()
        self.live.clear()

    # ── registry helpers ───────────────────────────────────────────────────

    def dev_by_ident(self, ident: str) -> dr.DeviceEntry | None:
        """Entry-scoped lookup where the core has it."""
        return find_device(dr.async_get(self.hass), ident, self.entry_id)

    def rename(self, current: str, wanted: str) -> bool:
        if current == wanted:
            return False
        try:
            er.async_get(self.hass).async_update_entity(current, new_entity_id=wanted)
        except (ValueError, KeyError) as exc:
            _LOGGER.warning("Could not rename %s -> %s: %s", current, wanted, exc)
            return False
        _LOGGER.info("Renamed %s -> %s", current, wanted)
        return True

    # ── creation ───────────────────────────────────────────────────────────

    def add(self, items: Iterable[SfEntityDescription]) -> None:
        """original ``_add_defs``."""
        defs = list(items)
        if not self.rt.ai_enabled:
            defs = [d for d in defs if d.key != "ai_confidence"]
        reg = er.async_get(self.hass)
        new: dict[str, list[SfEntityDescription]] = defaultdict(list)
        for d in defs:
            existing = reg.async_get_entity_id(d.platform, DOMAIN, d.unique_id)
            if existing:
                wanted = d.entity_id
                if (existing != wanted and existing.split(".", 1)[1].startswith(OBJECT_PREFIX)
                        and reg.async_get(wanted) is None):
                    self.rename(existing, wanted)
            if d.unique_id in self.registered or d.unique_id in self.pruned:
                continue
            self.registered.add(d.unique_id)
            new[d.platform].append(d)
        for platform, plat_defs in new.items():
            adder = self._ready.get(platform)
            if adder is not None:
                adder(plat_defs)
            else:
                self._pending[platform].extend(plat_defs)

    def add_fresh(self, defs: Iterable[SfEntityDescription]) -> None:
        """Create even if pruned before (``_pruned.discard`` then ``_add_defs``)."""
        todo = [d for d in defs if d.unique_id not in self.registered]
        for d in todo:
            self.pruned.discard(d.unique_id)
        if todo:
            self.add(todo)

    # ── removal ────────────────────────────────────────────────────────────

    def remove(self, platform: str, uid: str) -> None:
        """Remove so the entity disappears from the UI."""
        reg = er.async_get(self.hass)
        ent = self.live.get(uid)
        if ent is not None:
            self.hass.async_create_task(ent.async_remove())
        eid = reg.async_get_entity_id(platform, DOMAIN, uid)
        if eid and reg.async_get(eid):
            reg.async_remove(eid)
        self.registered.discard(uid)
        self.pruned.discard(uid)

    def prune_uids(self, uids: set[str]) -> int:
        """original ``_prune_uids``."""
        reg = er.async_get(self.hass)
        removed = 0
        for entity in list(reg.entities.values()):
            if entity.platform != DOMAIN or entity.unique_id not in uids:
                continue
            reg.async_remove(entity.entity_id)
            self.registered.discard(entity.unique_id)
            self.pruned.add(entity.unique_id)
            removed += 1
        return removed

    def prune_defs(self, defs: Iterable[SfEntityDescription], keep: set[str]) -> int:
        """Mark ``defs`` pruned and remove their registry entries (prune_blocks/_toggled)."""
        reg = er.async_get(self.hass)
        removed = 0
        for d in defs:
            if d.unique_id in keep:
                continue
            self.pruned.add(d.unique_id)
            eid = reg.async_get_entity_id(d.platform, DOMAIN, d.unique_id)
            if eid:
                reg.async_remove(eid)
                self.registered.discard(d.unique_id)
                removed += 1
        return removed

    def forget_device(self, mac: str) -> None:
        """Runtime state of a deleted device; the slot is kept."""
        prefix = f"ggs_{mac}_"
        self.registered = {u for u in self.registered if not u.startswith(prefix)}
        self.pruned = {u for u in self.pruned if not u.startswith(prefix)}
        self.rt.adapter.forget(mac)

    # ── keep-offline restore ────────────────────────

    def restore_registered(self) -> int:
        """Recreate entity objects for everything this entry has in the registry."""
        if not self.rt.keep_offline:
            return 0
        dev_reg = dr.async_get(self.hass)
        ent_reg = er.async_get(self.hass)
        restored = 0
        for device in dr.async_entries_for_config_entry(dev_reg, self.entry_id):
            mac = device_mac(device)
            dtype = desc.MODEL_TO_TYPE.get(device.model or "")
            if not mac or not dtype:
                continue
            self.display[mac] = (device.name or mac, device.model or "")
            existing = {e.unique_id for e in er.async_entries_for_device(
                ent_reg, device.id, include_disabled_entities=True)
                if (e.unique_id or "").startswith("ggs_")}
            if existing:
                defs = self._restorable(mac, dtype, existing)
                if defs:
                    self.add(defs)
                    restored += len(defs)
        if restored:
            _LOGGER.info("Restored %d entities from the registry (keep-offline)", restored)
        return restored

    def _restorable(self, mac: str, dtype: str, existing: set[str]
                    ) -> list[SfEntityDescription]:
        rt = self.rt
        slot = rt.slots.get_slot(mac, dtype)
        ref = DeviceRef.of(mac, dtype, slot)
        defs = [d for d in desc.build_device_entities(
            ref, Evidence(None, rt.toggles(mac)), rt.unit,
            cloud=rt.cloud_fw.configured) if d.unique_id in existing]
        covered = {d.unique_id for d in defs}
        serials: set[str] = set()
        soil_cal: dict[str, set[str]] = {}
        cal_re = re.compile(rf"^ggs_{mac}_soil_(.+?)_(cal_temp|cal_moisture|cal_ec|substrate)$")
        for uid in existing:
            if m := cal_re.match(uid):
                soil_cal.setdefault(m.group(1), set()).add(m.group(2))
            elif uid not in covered and uid.startswith(f"ggs_{mac}_soil_"):
                body = uid[len(f"ggs_{mac}_soil_"):]
                serial, _, suffix = body.rpartition("_")
                if (not body.startswith("avg_") and serial
                        and suffix in naming.SOIL_READINGS):
                    serials.add(serial)
        for serial in sorted(serials):
            defs += desc.soil_entities(ref, serial, rt.slots.get_soil_slot(serial, mac))
        covered = {d.unique_id for d in defs}
        cal: list[SfEntityDescription] = []
        if any(u.startswith(f"ggs_{mac}_cal_") for u in existing):
            cal += desc.air_calibration_entities(ref, rt.unit)
        for serial, kinds in soil_cal.items():
            cal += desc.soil_calibration_entities(ref, serial, rt.slots.get_soil_slot(serial, mac),
                                                  rt.unit, "substrate" in kinds)
        defs += [d for d in cal if d.unique_id in existing and d.unique_id not in covered]
        have = {d.unique_id for d in defs}
        defs += [d for d in desc.plan_entities(ref)
                 if d.unique_id in existing and d.unique_id not in have]
        return defs

    # ── keep-offline off: whole-device prune ────────

    def registry_macs(self) -> set[str]:
        out: set[str] = set()
        for device in dr.async_entries_for_config_entry(dr.async_get(self.hass), self.entry_id):
            if mac := device_mac(device):
                out.add(mac)
        return out

    def prune_offline_devices(self) -> int:
        rt = self.rt
        if rt.keep_offline:
            return 0
        dev_reg = dr.async_get(self.hass)
        ent_reg = er.async_get(self.hass)
        removed = 0
        for device in list(dr.async_entries_for_config_entry(dev_reg, self.entry_id)):
            # Sub-devices follow their controller; the original code read "{mac}_env" as a MAC that
            # never reports and so deleted the Environment device of connected panels too.
            mac = owner_mac(device)
            if not mac or mac in rt.adapter.device_available:
                continue
            if rt.hub is not None and rt.hub.has_session(mac):
                continue
            for ent in list(er.async_entries_for_device(ent_reg, device.id,
                                                        include_disabled_entities=True)):
                ent_reg.async_remove(ent.entity_id)
            dev_reg.async_remove_device(device.id)
            if device_mac(device) is not None:
                self.forget_device(mac)
                removed += 1
        if removed:
            _LOGGER.info("Removed %d offline device(s) not seen this session", removed)
        keep = self.registry_macs() | set(rt.adapter.device_available)
        opts = rt.options.current()
        orphans: set[str] = set()
        for key in _MAC_OPTION_MAPS:
            d = opts.get(key)
            if isinstance(d, dict):
                orphans |= {m for m in d if naming_mac(m) not in keep}
        if orphans:
            self.purge_device_options(orphans)
        self.purge_orphan_soil()
        return removed

    def purge_device_options(self, macs: Iterable[str]) -> bool:
        """Erase every option trace of removed MACs."""
        gone = {naming_mac(m) for m in macs}
        if not gone:
            return False
        opts = self.rt.options.current()
        changes: dict[str, Any] = {}
        for key in _MAC_OPTION_MAPS:
            d = opts.get(key)
            if isinstance(d, dict):
                kept = {m: v for m, v in d.items() if naming_mac(m) not in gone}
                if len(kept) != len(d):
                    changes[key] = kept
        if changes:
            self.rt.options.update(changes)
        return bool(changes)

    def purge_orphan_soil(self) -> bool:
        """soil_slots / soil_types of probes without any entity."""
        live: set[str] = set()
        pat = re.compile(r"_soil_(.+?)_(?:temperature|moisture|ec)$")
        for e in er.async_get(self.hass).entities.values():
            m = pat.search((e.unique_id or "").lower()) if e.platform == DOMAIN else None
            if m and m.group(1) != "avg":
                live.add(m.group(1))
        opts = self.rt.options.current()
        changes: dict[str, Any] = {}
        for key in (CONF_SOIL_SLOTS, CONF_SOIL_TYPES):
            d = opts.get(key)
            if isinstance(d, dict):
                kept = {s: v for s, v in d.items() if str(s).lower() in live}
                if len(kept) != len(d):
                    changes[key] = kept
        if changes:
            self.rt.options.update(changes)
        return bool(changes)


def naming_mac(raw: str) -> str:
    return raw.replace(":", "").replace("-", "").lower()
