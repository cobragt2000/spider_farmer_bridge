"""Device registration and evidence-based entity groups.

Port of the original bus's discovery callbacks: ``register_device``,
``retype_device``, ``blocks_seen``, ``prune_blocks``,
the Environment sub-device, strip nesting, the retype repair
 and the hotspot name map.
"""
from __future__ import annotations

import json
import logging
import os
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from ..const import DOMAIN, HOTSPOT_MAP_PATH, MANUFACTURER
from ..core.api import DeviceInfo as HubDevice
from . import descriptions as desc
from .descriptions import DeviceRef, Evidence
from .slots import expected_entity_id

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

# Sensor-derived groups that do not belong on an outlet-only strip.
_STRIP_PHANTOM_SUFFIXES = (
    "leaf_vpd", "leaf_offset", "leaf_offset_night", "leaf_vpd_min", "leaf_vpd_max",
    "plan", "plan_enabled", "cal_air_temp", "cal_air_humidity", "cal_ppfd", "cal_co2",
)


class Discovery:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.air_seen: set[str] = set()      # macs that reported temp/humi
        self.co2_seen: set[str] = set()      # macs whose own sensor reports CO2
        self._hotspot_blob = ""

    # ── helpers ────────────────────────────────────────────────────────────

    def type_for_mac(self, mac: str) -> str:
        """Type from the registered model; panel when unknown."""
        _, model = self.rt.entities.display.get(mac, ("", ""))
        return desc.MODEL_TO_TYPE.get(model, "cb")

    def ref(self, mac: str, dtype: str | None) -> DeviceRef:
        return DeviceRef.of(mac, dtype, self.rt.slots.get_slot(mac, dtype))

    def ref_for_mac(self, mac: str) -> DeviceRef:
        return self.ref(mac, self.type_for_mac(mac))

    def strip_without_air(self, mac: str) -> bool:
        """A strip that has not reported an air sensor this session."""
        return self.type_for_mac(mac) in ("ps5", "ps10", "st") and mac not in self.air_seen

    # ── registration ───────────────────────────────────────────────────────

    def register_device(self, device: HubDevice) -> None:
        mac, dtype = device.mac, device.type.value
        self.rt.entities.display[mac] = (desc.device_name(mac, dtype), desc.device_model(dtype))
        self._write_hotspot_map()
        self._repair_if_retyped(mac, dtype)
        self.update_strip_nesting(mac, dtype)
        self.ensure_env_device(mac, dtype)

    def retype_device(self, device: HubDevice) -> None:
        """Stronger evidence replaced a tentative type."""
        mac = device.mac
        _LOGGER.warning("Retyping device %s to %s — earlier detection was wrong", mac,
                        device.type.value)
        self.rt.diag.bus_event(f"retype {mac} -> {device.type.value}")
        ents = self.rt.entities
        ents.pruned = {u for u in ents.pruned if not u.startswith(f"ggs_{mac}_")}
        self.rt.slots.drop_slot(mac)
        self.register_device(device)

    def _repair_if_retyped(self, mac: str, dtype: str) -> None:
        """Fix a registry entry left with the wrong type by an earlier run.

        The original code renamed soil numbers into the ``sensor.`` domain; here
        soil entities keep their domain and get the id the slot reconcile computes.
        """
        name, model = desc.device_name(mac, dtype), desc.device_model(dtype)
        device = self.rt.entities.dev_by_ident(f"ggs_{mac}")
        if device is None or (device.name == name and device.model == model):
            return
        _LOGGER.warning("Device ggs_%s is registered as %r (%s) but is %r (%s); repairing", mac,
                        device.name, device.model, name, model)
        ref = self.ref(mac, dtype)
        wanted = {d.unique_id: d for d in desc.build_device_entities(
            ref, Evidence(None, self.rt.toggles(mac)), self.rt.unit,
            cloud=self.rt.cloud_fw.configured)}
        ent_reg = er.async_get(self.hass)
        soil_slots = dict(self.rt.options.current().get("soil_slots") or {})
        for entry in list(er.async_entries_for_device(ent_reg, device.id,
                                                      include_disabled_entities=True)):
            uid = entry.unique_id or ""
            if not uid.startswith(f"ggs_{mac}_"):
                continue
            target = wanted.get(uid)
            if target is not None:
                self.rt.entities.rename(entry.entity_id, target.entity_id)
            elif "_soil_" in uid:
                want = expected_entity_id(entry.domain, uid[len(f"ggs_{mac}_"):], ref.slot,
                                          soil_slots)
                if want:
                    self.rt.entities.rename(entry.entity_id, want)
            else:
                _LOGGER.info("Removing stale entity %s (%s)", entry.entity_id, uid)
                ent_reg.async_remove(entry.entity_id)
                self.rt.entities.registered.discard(uid)
        dr.async_get(self.hass).async_update_device(device.id, name=name, model=model)

    def update_strip_nesting(self, mac: str, dtype: str) -> None:
        """Nest a strip under the panel hosting it, or top-level."""
        if dtype not in ("ps5", "ps10"):
            return
        strip = self.rt.entities.dev_by_ident(f"ggs_{mac}")
        if strip is None:
            return
        host = self.rt.hub.host_panel_for_strip(mac) if self.rt.hub is not None else None
        parent = self.rt.entities.dev_by_ident(f"ggs_{host}") if host else None
        want = parent.id if parent else None
        if strip.via_device_id != want:
            dr.async_get(self.hass).async_update_device(strip.id, via_device_id=want)

    def _write_hotspot_map(self) -> None:
        """mac -> name map for the hotspot add-on, rewritten only on change."""
        data = {m: {"name": n, "model": mo} for m, (n, mo) in self.rt.entities.display.items()}
        blob = json.dumps(data, sort_keys=True)
        if blob == self._hotspot_blob:
            return
        self._hotspot_blob = blob
        path = self.hass.config.path(HOTSPOT_MAP_PATH)

        def _write() -> None:
            try:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(blob)
            except OSError:
                pass       # the add-on integration is best effort

        self.hass.async_add_executor_job(_write)

    # ── evidence ───────────────────────────────────────────────────────────

    def blocks_seen(self, device: HubDevice, seen: frozenset[str]) -> None:
        mac, dtype = device.mac, device.type.value
        self.update_strip_nesting(mac, dtype)
        blocks = frozenset(seen) & frozenset(desc.EVIDENCE_BLOCKS)
        if {"sensor:temp", "sensor:humi"} & blocks:
            self.air_seen.add(mac)
        if "sensor:co2" in blocks:
            self.co2_seen.add(mac)
        self.ensure_env_device(mac, dtype)
        if not blocks:
            return
        toggles = self.rt.toggles(mac)
        if any(toggles.get(b) is False for b in desc.TOGGLEABLE_BLOCKS if b in blocks):
            self.prune_toggled(mac, dtype)
        defs = desc.build_device_entities(self.ref(mac, dtype), Evidence(blocks, toggles),
                                          self.rt.unit, include_outlets=False,
                                          cloud=self.rt.cloud_fw.configured)
        self.rt.entities.add_fresh(defs)

    def prune_blocks(self, device: HubDevice, evidence: frozenset[str]) -> None:
        """Remove phantom groups the device never reports, only with keep-offline off."""
        if self.rt.keep_offline:
            return
        mac, dtype = device.mac, device.type.value
        ref = DeviceRef.of(mac, dtype, None)
        toggles = self.rt.toggles(mac)
        ev = frozenset(evidence) & frozenset(desc.EVIDENCE_BLOCKS)
        keep = {d.unique_id for d in desc.build_device_entities(
            ref, Evidence(ev, toggles), self.rt.unit, include_outlets=False)}
        if mac in self.rt.mirror.ext_air:
            keep |= {d.unique_id for d in desc.build_device_entities(
                ref, Evidence(frozenset({"sensor:temp", "sensor:humi", "sensor:vpd"}), toggles),
                self.rt.unit, include_outlets=False)}
        removed = 0
        for block in desc.EVIDENCE_BLOCKS:
            if block not in evidence:
                removed += self.rt.entities.prune_defs(desc.build_device_entities(
                    ref, Evidence(frozenset({block})), self.rt.unit, include_outlets=False), keep)
        if removed:
            _LOGGER.info("Pruned %d phantom entities from %s", removed, mac)

    def sync_cloud_entities(self) -> None:
        """Create or remove the account-only firmware ``update`` entity on every known
        controller when a Spider Farmer account is added or removed."""
        configured = self.rt.cloud_fw.configured
        for mac in self.rt.entities.registry_macs():
            dtype = self.type_for_mac(mac)
            if dtype not in ("cb", "ps5", "ps10", "st", "se"):
                continue
            defs = [d for d in desc.build_device_entities(
                        self.ref(mac, dtype), Evidence(None, self.rt.toggles(mac)),
                        self.rt.unit, cloud=True)
                    if d.platform == "update"]
            if not defs:
                continue
            if configured:
                self.rt.entities.add_fresh(defs)
            else:
                self.rt.entities.prune_defs(defs, set())

    def prune_toggled(self, mac: str, dtype: str) -> int:
        """Remove entities of accessories hidden in the options."""
        ref = self.ref(mac, dtype)
        keep = {d.unique_id for d in desc.build_device_entities(
            ref, Evidence(None, self.rt.toggles(mac)), self.rt.unit, include_outlets=False)}
        all_on = {b: True for b in desc.TOGGLEABLE_BLOCKS}
        return self.rt.entities.prune_defs(desc.build_device_entities(
            ref, Evidence(None, all_on), self.rt.unit, include_outlets=False), keep)

    # ── Environment sub-device ────────────────────────────────

    def ensure_env_device(self, mac: str, dtype: str) -> None:
        if dtype not in ("cb", "ps5", "ps10", "st"):
            return
        ext_air = self.rt.mirror.ext_air
        if dtype in ("ps5", "ps10", "st") and mac not in self.air_seen and mac not in ext_air:
            if not self.rt.keep_offline:
                self.prune_strip_extras(mac, dtype)
            return
        include_co2 = mac not in ext_air or mac in self.co2_seen
        ents = self.rt.entities
        ref = self.ref(mac, dtype)
        if f"ggs_{mac}_env_temp_day" not in ents.registered:
            dr.async_get(self.hass).async_get_or_create(
                config_entry_id=self.rt.entry.entry_id, identifiers={(DOMAIN, f"ggs_{mac}")},
                name=ref.name, manufacturer=MANUFACTURER, model=ref.model)
            ents.add(desc.env_entities(ref, self.rt.unit, include_co2))
        elif include_co2 and f"ggs_{mac}_env_co2_day" not in ents.registered:
            ents.add_fresh([d for d in desc.env_entities(ref, self.rt.unit, True)
                            if d.key.startswith("env_co2")])
        if not include_co2:
            ents.prune_uids({f"ggs_{mac}_env_co2_day", f"ggs_{mac}_env_co2_night",
                             f"ggs_{mac}_env_co2_deadband"})

    def prune_strip_extras(self, mac: str, dtype: str) -> int:
        """Sensor-derived phantoms of an outlet-only strip."""
        targets = {f"ggs_{mac}_{sfx}" for sfx in _STRIP_PHANTOM_SUFFIXES}
        targets |= {d.unique_id for d in desc.env_entities(DeviceRef.of(mac, dtype, None),
                                                           self.rt.unit)}
        return self.rt.entities.prune_uids(targets)

    # ── lazily created groups ──────────────────────────────────────────────

    def apply_air_calibration(self, mac: str, states: Mapping[str, str]) -> None:
        """Air calibration offsets."""
        ents = self.rt.entities
        if (f"ggs_{mac}_cal_air_temp" not in ents.registered and mac in ents.display
                and not self.strip_without_air(mac)):
            ents.add(desc.air_calibration_entities(self.ref_for_mac(mac), self.rt.unit))
        for fld, value in states.items():
            self.rt.adapter.publish(mac, fld, value)

    def apply_alarm_settings(self, mac: str, decoded: Mapping[str, Any] | None) -> None:
        """Alarm thresholds for the card's Alerts tab."""
        if decoded is None:
            return
        ents = self.rt.entities
        if f"ggs_{mac}_alarm_settings" not in ents.registered and mac in ents.display:
            ents.add([desc.alarm_settings_entity(self.ref_for_mac(mac))])
        self.rt.adapter.publish(mac, "alarm_settings", json.dumps(decoded))
