"""Soil probes: registration, Pro/Basic type, app labels, calibration states, retiring.

Port of (``note_soil_type``), 2265-2306 (``apply_soil_labels``),
2308-2350 (``register_soil``, ``retire_soil``).
"""
from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Callable, Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant
from homeassistant.helpers import entity_registry as er

from ..const import CONF_SOIL_TYPES, DOMAIN
from ..core.api import DeviceInfo as HubDevice
from . import descriptions as desc

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)


class SoilManager:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.types: dict[str, str] = {}          # serial (lower) -> Pro | Basic
        self.labels: dict[str, str] = {}         # serial -> app label (senConfig)
        self._label_listeners: dict[str, list[Callable[[str], None]]] = defaultdict(list)

    def subscribe_label(self, serial: str, cb: Callable[[str], None]) -> CALLBACK_TYPE:
        self._label_listeners[serial].append(cb)

        def _unsub() -> None:
            if cb in self._label_listeners.get(serial, []):
                self._label_listeners[serial].remove(cb)

        return _unsub

    def stop(self) -> None:
        self._label_listeners.clear()

    def note_soil_type(self, serial: str, firmware: Any) -> None:
        """65535 marks a Basic probe."""
        try:
            fw = int(firmware)
        except (ValueError, TypeError):
            return
        kind = "Basic" if fw == 65535 else "Pro"
        key = str(serial).lower()
        if self.types.get(key) == kind:
            return
        self.types[key] = kind
        stored = dict(self.rt.options.current().get(CONF_SOIL_TYPES) or {})
        if stored.get(key) != kind:
            stored[key] = kind
            self.rt.options.update({CONF_SOIL_TYPES: stored})

    def register_soil(self, device: HubDevice, probe_id: str) -> None:
        """A probe reported for the first time this session."""
        rt = self.rt
        mac, dtype = device.mac, device.type.value
        ref = rt.discovery.ref(mac, dtype)
        rt.entities.add(desc.soil_entities(ref, probe_id, rt.slots.get_soil_slot(probe_id, mac),
                                           self.labels.get(probe_id)))
        if f"ggs_{mac}_soil_avg_temperature" not in rt.entities.registered:
            rt.entities.add(desc.soil_avg_entities(ref))
        is_pro = self.types.get(str(probe_id).lower()) == "Pro"
        rt.entities.add(desc.soil_calibration_entities(
            ref, probe_id, rt.slots.get_soil_slot(probe_id, mac), rt.unit, is_pro))

    def apply_soil_config(self, mac: str, entries: Any, states: Mapping[str, str],
                          labels: Mapping[str, str]) -> None:
        """senConfig: calibration/substrate states and app labels."""
        for fld, value in states.items():
            self.rt.adapter.publish(mac, fld, value)
        for serial, label in labels.items():
            if self.labels.get(serial) == label:
                continue
            self.labels[serial] = label
            for cb in list(self._label_listeners.get(serial, ())):
                cb(label)
            self.rt.diag.bus_event(f"soil_label {serial} -> {label!r}")

    def retire_soil(self, serial: str) -> int:
        """Remove a probe's entities and slot (mapping screen)."""
        reg = er.async_get(self.hass)
        removed = 0
        needle = f"_soil_{serial}_".lower()
        for entity in list(reg.entities.values()):
            if entity.platform == DOMAIN and needle in (entity.unique_id or "").lower():
                reg.async_remove(entity.entity_id)
                self.rt.entities.registered.discard(entity.unique_id)
                removed += 1
        self.rt.slots.forget_soil(serial)
        _LOGGER.info("Retired soil probe %s (%d entities removed)", serial, removed)
        return removed
