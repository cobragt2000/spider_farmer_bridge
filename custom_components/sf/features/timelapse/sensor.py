"""``sensor.sf_timelapse_<slug>``: one status sensor per instance.

State ``capturing``/``idle`` (translated through ``translation_keytimelapse``), every
``status`` field as an attribute, unique_id ``<entry_id>_timelapse_<tl_id>``. The English name
at registration keeps the entity_id; the ``name`` property stays the original English
``SF Timelapse <name>`` (it always won over the translated name there too).

Changed: updates come from the feature's own listener lists instead of global dispatcher
signals, and the per-frame attributes are kept out of the recorder (``_unrecorded_attributes``);
every attribute key is still present on the state.
"""
from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.util import slugify

from ...const import OBJECT_PREFIX

if TYPE_CHECKING:
    from .feature import Timelapse

# Attributes that change with every frame or export; recording them wrote a new attribute row
# per frame (Low: "about 27 changing attributes per frame").
UNRECORDED = frozenset({"frame_count", "last_capture", "next_capture", "last_error",
                        "export_running", "last_export", "last_export_error"})


class SfTimelapseSensor(SensorEntity):
    _attr_has_entity_name = False
    _attr_icon = "mdi:camera-timer"
    _attr_should_poll = False
    _attr_translation_key = "timelapse"
    _unrecorded_attributes = UNRECORDED

    def __init__(self, feature: Timelapse, tl_id: str) -> None:
        self._feature = feature
        self._tl_id = tl_id
        ctrl = feature.get(tl_id)
        self._attr_name = f"SF Timelapse {ctrl.name if ctrl else tl_id}"
        self._attr_unique_id = f"{feature.entry_id}_timelapse_{tl_id}"
        if OBJECT_PREFIX != "sf_":
            # A variant (variant.py): the English name would give the original's
            # sensor.sf_timelapse_<slug>; the cards look for <prefix>timelapse_<slug>.
            self.entity_id = f"sensor.{OBJECT_PREFIX}timelapse_{slugify(ctrl.name if ctrl else tl_id)}"
        self._removing = False

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(self._feature.subscribe(self._tl_id, self._update))
        self.async_on_remove(self._feature.subscribe_instances(self._update))

    @callback
    def _update(self) -> None:
        # Instance removed: drop the entity and its registry entry, no "unavailable" ghost.
        if self._tl_id not in self._feature.ids():
            if not self._removing:
                self._removing = True
                self.hass.async_create_task(self._remove_self(), "sf-timelapse-sensor-remove")
            return
        self.async_write_ha_state()

    async def _remove_self(self) -> None:
        await self.async_remove(force_remove=True)
        reg = er.async_get(self.hass)
        if self.entity_id and reg.async_get(self.entity_id):
            reg.async_remove(self.entity_id)

    @property
    def available(self) -> bool:
        return self._feature.get_exact(self._tl_id) is not None

    @property
    def name(self) -> str:
        c = self._feature.get_exact(self._tl_id)
        return f"SF Timelapse {c.name if c else self._tl_id}"

    @property
    def native_value(self) -> str:
        c = self._feature.get_exact(self._tl_id)
        return "capturing" if (c and c.capturing) else "idle"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        c = self._feature.get_exact(self._tl_id)
        return c.status() if c else {}
