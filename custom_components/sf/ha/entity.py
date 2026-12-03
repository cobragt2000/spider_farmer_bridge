"""Base class of every controller entity.

Port of original entity.py. Kept: the forced slot-based entity id, ``has_entity_name`` with the
translation key, the ``sf_device`` ownership attribute, the restore guard (a restored state is used
only when its ``sf_device`` is this device, so a slot swap never resurrects the other device's
values), availability = bridge up AND device online AND (for soil probes) probe
fresh, with the 120 s startup grace. Values arrive from the entry's adapter, not from global
dispatcher signals.
"""
from __future__ import annotations

import contextlib
import logging
from collections.abc import Sequence
from typing import TYPE_CHECKING, Any

from homeassistant.core import State, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.entity import Entity, EntityCategory
from homeassistant.helpers.restore_state import RestoreEntity
from homeassistant.helpers.translation import async_get_cached_translations

from ..const import DOMAIN, MANUFACTURER
from ..core.api import Command
from . import naming
from .descriptions import SfEntityDescription

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
DeviceInfo = dr.DeviceInfo
_DEVICE_TRANSLATION = "translation_placeholders" in getattr(DeviceInfo, "__annotations__", {})
_SOIL_WORD = {"temperature": "Temperature", "moisture": "Moisture", "ec": "EC"}


def platform_text(entity: Entity, key: str, **placeholders: str) -> str | None:
    """Translated entity name for ``key``; None when unknown."""
    source: Any = getattr(entity, "platform_data", None)
    if getattr(source, "platform_translations", None) is None:
        source = getattr(entity, "platform", None)
    translations = getattr(source, "platform_translations", None) or {}
    domain = getattr(source, "domain", None)
    text = translations.get(f"component.{DOMAIN}.entity.{domain}.{key}.name") if domain else None
    if not text:
        return None
    try:
        return str(text.format(**placeholders))
    except (KeyError, IndexError, ValueError):
        return None


class SfEntity(RestoreEntity):
    """Common behaviour of every Spider Farmer Bridge entity."""

    _attr_should_poll = False
    _attr_has_entity_name = True

    def __init__(self, rt: SfRuntime, d: SfEntityDescription) -> None:
        self.rt = rt
        self.d = d
        self._attr_unique_id = d.unique_id
        if d.translation_key:
            self._attr_translation_key = d.translation_key
            if d.translation_placeholders:
                self._attr_translation_placeholders = dict(d.translation_placeholders)
        else:
            self._attr_name = d.name
        if d.icon:
            self._attr_icon = d.icon
        if d.entity_category:
            with contextlib.suppress(ValueError):
                self._attr_entity_category = EntityCategory(d.entity_category)
        self.entity_id = d.entity_id
        self._attr_extra_state_attributes = {"sf_device": d.mac}
        self._soil = naming.soil_probe_of(d.key)

    # ── device ─────────────────────────────────────────────────────────────

    @property
    def device_info(self) -> DeviceInfo:
        d = self.d
        if d.device_key:
            ident = {(DOMAIN, f"ggs_{d.mac}_{d.device_key}")}
            if d.device_translation_key and self._device_name_translated():
                return DeviceInfo(identifiers=ident, translation_key=d.device_translation_key,
                                  translation_placeholders=dict(
                                      d.device_translation_placeholders or {}),
                                  manufacturer=MANUFACTURER, model="Environment")
            return DeviceInfo(identifiers=ident, name=f"{d.device.name} Environment",
                              manufacturer=MANUFACTURER, model="Environment")
        name, model = self.rt.entities.display.get(d.mac, (d.device.name, d.device.model))
        return DeviceInfo(identifiers={(DOMAIN, f"ggs_{d.mac}")}, name=name,
                          manufacturer=MANUFACTURER, model=model)

    def _device_name_translated(self) -> bool:
        """HA can name the sub-device from translations."""
        if not _DEVICE_TRANSLATION or self.hass is None:
            return False
        try:
            cached = async_get_cached_translations(self.hass, self.hass.config.language,
                                                   "device", DOMAIN)
        except Exception:  # pragma: no cover - defensive
            return False
        return f"component.{DOMAIN}.device.{self.d.device_translation_key}.name" in cached

    @callback
    def _relink_via_device(self) -> None:
        """Nest the Environment sub-device under its controller."""
        if not self.d.device_key:
            return
        ents = self.rt.entities
        sub = ents.dev_by_ident(f"ggs_{self.d.mac}_{self.d.device_key}")
        parent = ents.dev_by_ident(f"ggs_{self.d.mac}")
        if sub is not None and parent is not None and sub.via_device_id != parent.id:
            dr.async_get(self.hass).async_update_device(sub.id, via_device_id=parent.id)

    # ── values ─────────────────────────────────────────────────────────────

    @property
    def state_keys(self) -> Sequence[str]:
        """Fields this entity shows (the original state topics)."""
        return (self.d.key,)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        rt = self.rt
        if not hasattr(self, "_attr_name") and self.d.translation_key and platform_text(
                self, self.d.translation_key, **dict(self.d.translation_placeholders or {})) is None:
            self._attr_name = self.d.name           # a missing translation must not blank it
        self._relink_via_device()
        rt.entities.live[self.d.unique_id] = self
        self.async_on_remove(self._forget_live)
        self.async_on_remove(rt.adapter.subscribe_availability(self.d.mac, self._refresh))
        keys = list(self.state_keys)
        if keys:
            self.async_on_remove(rt.adapter.subscribe(self.d.mac, keys, self._on_value))
        if self._soil is not None:
            self.async_on_remove(rt.soil.subscribe_label(self._soil[0], self._label_changed))
            if label := rt.soil.labels.get(self._soil[0]):
                self._attr_name = self._soil_named(label)
        seeded = False
        for key in keys:
            cached = rt.adapter.cached(self.d.mac, key)
            if cached is not None:
                self._handle(key, cached)
                seeded = True
        if not seeded:
            last = await self.async_get_last_state()
            if (last is not None and last.state not in ("unknown", "unavailable")
                    and last.attributes.get("sf_device") == self.d.mac):
                self._restore(last)
        self.async_write_ha_state()

    @callback
    def _forget_live(self) -> None:
        if self.rt.entities.live.get(self.d.unique_id) is self:
            self.rt.entities.live.pop(self.d.unique_id, None)

    @callback
    def _on_value(self, key: str, value: str) -> None:
        self._handle(key, value)
        self.async_write_ha_state()

    @callback
    def _refresh(self) -> None:
        self.async_write_ha_state()

    def _soil_named(self, label: str) -> str:
        assert self._soil is not None
        suffix = self._soil[1]
        return (platform_text(self, f"soil_named_{suffix}", label=label)
                or f"{label} {_SOIL_WORD[suffix]}")

    @callback
    def _label_changed(self, label: str) -> None:
        self._attr_name = self._soil_named(label)
        if self.hass is not None:
            self.async_write_ha_state()

    @property
    def available(self) -> bool:
        adapter = self.rt.adapter
        if not (adapter.available and adapter.device_online(self.d.mac)):
            return False
        if self._soil is not None:
            return adapter.probe_online(self.d.mac, self._soil[0])
        return True

    # ── subclass hooks ─────────────────────────────────────────────────────

    @callback
    def _handle(self, key: str, value: str) -> None:
        raise NotImplementedError

    @callback
    def _restore(self, last: State) -> None:
        """Default: feed the last state through the value handler."""
        self._handle(self.d.key, last.state)

    async def _command(self, value: str, subfield: str | None = None) -> None:
        fld = self.d.command_field or self.d.key
        await self.rt.gate.execute(Command(self.d.mac, fld, subfield, value))


def on_off(value: str) -> bool | None:
    v = (value or "").strip().upper()
    return v == "ON" if v in ("ON", "OFF") else None
