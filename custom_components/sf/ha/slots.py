"""Logical slots (dp1, ac5, st1 …) and soil slots (soil1 …), and the slot reconcile.

Slots drive entity ids (``sensor.sf_dp1_temperature``) and live in ``entry.options``
(``device_slots``, ``soil_slots``). Assignment follows the original code. The reconcile
computes every expected entity id with :func:`naming.object_id` from the English reference name of
the field (the *field index* below) instead of the registry's translated ``original_name``, so a
German installation keeps its ids.
"""
from __future__ import annotations

import logging
import re
import time
from collections.abc import Mapping
from types import MappingProxyType
from typing import TYPE_CHECKING

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.util import slugify

from ..const import CONF_DEVICE_SLOTS, CONF_SOIL_SLOTS, DOMAIN, OBJECT_PREFIX
from ..core.api import TempUnit
from . import descriptions as desc
from . import naming

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
_MARK = "zzslotzz"


def _build_field_index() -> Mapping[str, str]:
    """field -> object id without its ``sf_{slot}_`` prefix, for every field any type can have."""
    index: dict[str, str] = {}
    descs: list[desc.SfEntityDescription] = []
    for dtype in ("cb", "ps5", "ps10", "st", "lc", "se"):
        ref = desc.DeviceRef.of("0a1b2c3d4e5f", dtype, _MARK)
        descs += desc.build_device_entities(ref, desc.Evidence(), TempUnit.CELSIUS)
        descs += desc.env_entities(ref, TempUnit.CELSIUS)
        descs += desc.air_calibration_entities(ref, TempUnit.CELSIUS)
        descs += [desc.alarms_entity(ref), desc.alarm_settings_entity(ref),
                  *desc.plan_entities(ref)]
        for n in range(1, 11):
            descs.append(desc.outlet_mode_select(ref, n))
            for mode in desc.OUTLET_MODE_NAMES:
                descs += desc.outlet_mode_config(ref, n, mode)
    for d in descs:
        obj = d.object_id_wanted
        index.setdefault(d.key, obj[len(f"{OBJECT_PREFIX}{_MARK}_"):])
    return MappingProxyType(index)


FIELD_INDEX: Mapping[str, str] = _build_field_index()


def expected_entity_id(domain: str, fld: str, slot: str | None,
                       soil_slots: Mapping[str, str]) -> str | None:
    """The entity id the field has for ``slot``; None when it can not be decided."""
    if not slot:
        return None
    if fld.startswith("soil_avg_"):
        suffix = fld[len("soil_avg_"):]
        if suffix not in naming.SOIL_READINGS:
            return None
        return f"{domain}.{OBJECT_PREFIX}{slot}_soil_avg_{suffix}"
    soil = naming.split_soil_field(fld)
    if soil is not None:
        soil_slot = soil_slots.get(soil[0].lower())
        return f"{domain}.{OBJECT_PREFIX}{slot}_{soil_slot}_{soil[1]}" if soil_slot else None
    rest = FIELD_INDEX.get(fld)
    if rest is None:
        return None
    return f"{domain}.{slugify(f'{OBJECT_PREFIX}{slot}_{rest}')}"


def two_phase_rename(hass: HomeAssistant, planned: list[tuple[str, str]],
                     temp_prefix: str = f"{OBJECT_PREFIX}migtmp") -> int:
    """Collision-safe renames: park every mover on a temp id, then move to the target.

    One implementation for the four copies in the original code.
    """
    if not planned:
        return 0
    reg = er.async_get(hass)
    stamp = int(time.time())
    parked: list[tuple[str, str, str]] = []
    for i, (cur, final) in enumerate(planned):
        temp = f"{cur.split('.', 1)[0]}.{temp_prefix}_{stamp}_{i}"
        try:
            reg.async_update_entity(cur, new_entity_id=temp)
            parked.append((temp, final, cur))
        except (ValueError, KeyError) as exc:
            _LOGGER.warning("rename park failed %s: %s", cur, exc)
    done = 0
    for temp, final, cur in parked:
        if reg.async_get(final) is not None:
            _LOGGER.error("rename target %s occupied; %s left on %s", final, cur, temp)
            continue
        try:
            reg.async_update_entity(temp, new_entity_id=final)
            done += 1
        except (ValueError, KeyError) as exc:
            _LOGGER.error("rename finalize failed %s -> %s: %s", cur, final, exc)
    return done


def reconcile_registry(hass: HomeAssistant, entry_id: str | None, slots: Mapping[str, str],
                       soil_slots: Mapping[str, str] | None = None) -> int:
    """Rename every ``sf_*`` entity of the entry to the id its slot dictates.

    original ``reconcile_registry_to_slots``. Entities a user renamed to something not
    starting with ``sf_`` are left alone, as before.
    """
    soil = dict(soil_slots or {})
    if not slots and not soil:
        return 0
    reg = er.async_get(hass)
    planned: list[tuple[str, str]] = []
    for entity in list(reg.entities.values()):
        if entity.platform != DOMAIN or (entry_id and entity.config_entry_id != entry_id):
            continue
        parts = naming.split_unique_id(entity.unique_id or "")
        if parts is None or not entity.entity_id.split(".", 1)[1].startswith(OBJECT_PREFIX):
            continue
        mac, fld = parts
        final = expected_entity_id(entity.domain, fld, slots.get(mac), soil)
        if final and final != entity.entity_id:
            planned.append((entity.entity_id, final))
    done = two_phase_rename(hass, planned)
    if done:
        _LOGGER.info("Reconciled %d entity ids to slots", done)
    return done


class SlotManager:
    """Assigns and remembers slots for this entry."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.cache: dict[str, str] = {}
        self.soil_cache: dict[str, str] = {}
        self.soil_attach: dict[str, str] = {}       # serial -> mac (this run)

    def _stored(self, key: str) -> dict[str, str]:
        return dict(self.rt.options.current().get(key) or {})

    def get_slot(self, mac_raw: str, dtype: str | None) -> str:
        mac = naming_mac(mac_raw)
        t = (dtype or "").lower()
        if t in ("ps5", "ps10"):
            bad = self.cache.get(mac) or self._stored(CONF_DEVICE_SLOTS).get(mac)
            if bad is not None and not naming.slot_fits_type(bad, t):
                _LOGGER.warning("Re-slotting strip %s: %r is not a valid %s slot", mac, bad, t)
                self.cache.pop(mac, None)
                slots = self._stored(CONF_DEVICE_SLOTS)
                if slots.pop(mac, None) is not None:
                    self.rt.options.update({CONF_DEVICE_SLOTS: slots})
        if mac in self.cache:
            stored = self._stored(CONF_DEVICE_SLOTS)
            if mac not in stored:
                self.rt.options.update({CONF_DEVICE_SLOTS: {**stored, **self.cache}})
            return self.cache[mac]
        slots = self._stored(CONF_DEVICE_SLOTS)
        self.cache.update(slots)
        if mac in slots:
            return slots[mac]
        taken = set(slots.values())
        n = 1
        while naming.slot_name(t, n) in taken:
            n += 1
        slot = naming.slot_name(t, n)
        slots[mac] = slot
        self.cache[mac] = slot
        self.rt.options.update({CONF_DEVICE_SLOTS: slots})
        _LOGGER.info("Assigned slot %s to device %s (%s)", slot, mac, t)
        self.rt.diag.bus_event(f"slot {mac} -> {slot}")
        return slot

    def drop_slot(self, mac_raw: str) -> None:
        """Forget a slot so a retyped device gets one of its new type."""
        mac = naming_mac(mac_raw)
        self.cache.pop(mac, None)
        slots = self._stored(CONF_DEVICE_SLOTS)
        if mac in slots:
            slots.pop(mac)
            self.rt.options.update({CONF_DEVICE_SLOTS: slots})

    def _serials_on_mac(self, mac: str) -> set[str]:
        prefix = f"ggs_{mac}_soil_"
        out: set[str] = set()
        for entity in er.async_get(self.hass).entities.values():
            uid = entity.unique_id or ""
            if entity.platform == DOMAIN and uid.startswith(prefix):
                serial, _, suffix = uid[len(prefix):].rpartition("_")
                if suffix in naming.SOIL_READINGS:
                    out.add(serial.lower())
        return out

    def get_soil_slot(self, sensor_id: str, mac_raw: str = "") -> str:
        """Per-panel probe numbering."""
        serial = naming.soil_key(sensor_id)
        mac = naming_mac(mac_raw) if mac_raw else ""
        stored = self._stored(CONF_SOIL_SLOTS)
        slots = {**stored, **self.soil_cache}

        def taken_on_mac() -> set[str]:
            if not mac:
                return set(slots.values())
            peers = self._serials_on_mac(mac) | {
                s for s, m in self.soil_attach.items() if m == mac}
            return {slots[s] for s in peers if s in slots and s != serial}

        slot = slots.get(serial)
        if slot is not None and slot in taken_on_mac():
            slot = None
        if slot is None:
            taken = taken_on_mac()
            n = 1
            while f"soil{n}" in taken:
                n += 1
            slot = f"soil{n}"
            _LOGGER.info("Assigned slot %s to soil probe %s", slot, serial)
            self.rt.diag.bus_event(f"soil_slot {serial} -> {slot}")
        if slots.get(serial) != slot or serial not in stored:
            slots[serial] = slot
            self.rt.options.update({CONF_SOIL_SLOTS: slots})
        self.soil_cache[serial] = slot
        if mac:
            self.soil_attach[serial] = mac
        return slot

    def forget_soil(self, serial: str) -> None:
        for key in [k for k in self.soil_cache if k.lower() == serial.lower()]:
            self.soil_cache.pop(key, None)
        slots = self._stored(CONF_SOIL_SLOTS)
        popped = [k for k in slots if k.lower() == serial.lower()]
        if popped:
            for k in popped:
                slots.pop(k)
            self.rt.options.update({CONF_SOIL_SLOTS: slots})

    def soil_options(self) -> list[str]:
        """Drip-irrigation choices from the detected probes."""
        slots = {**self._stored(CONF_SOIL_SLOTS), **self.soil_cache}

        def _key(slot: str) -> tuple[int, int | str]:
            tail = slot[4:] if slot.startswith("soil") else slot
            return (0, int(tail)) if tail.isdigit() else (1, slot)

        labels = [naming.soil_display_label(s) for s in sorted(set(slots.values()), key=_key)]
        return ["Average", *labels]


def naming_mac(raw: str) -> str:
    return re.sub(r"[:\-]", "", raw).lower()
