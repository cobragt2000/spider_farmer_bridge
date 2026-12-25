"""Where adaptive climate reads its inputs: the entity registry and the hub state.

The original code read ``hass.states`` by building entity ids and card options from the attributes of
``sensor.sf_<slot>_alarm_settings``. Here ("Adaptive climate: inputs"):

- "is this input there" = the registry has an enabled entity of the integration with unique_id
  ``ggs_<mac>_<field>`` in that domain (renamed entities keep working);
- live values come from the hub state (``rt.adapter.cached``); an offline device or bridge reads as
  unknown (the original code stored "unavailable" devices as off, Low). Our air
  temperature is wire °C, which is what the store keeps anyway;
- card options come from the entry options ``card_options[mac]``;
- recorder history (store off) is read for the registry's current entity ids;
- foreign entities of a zone and the intake references stay plain HA entity ids.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from ...const import CONF_CARD_OPTIONS, DOMAIN
from .classify import Ref
from .targets import Follow, follow

if TYPE_CHECKING:
    from ...runtime import SfRuntime


class HubView:
    """A :class:`~.classify.PanelView` over one entry's registry and hub state."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self._reg = er.async_get(hass)
        self._mac_of: dict[str, str] = {}
        self.refresh()

    def refresh(self) -> None:
        """Re-read the slot map (cheap; once per pass)."""
        self._mac_of = {slot: mac for mac, slot in self.slots().items()}

    def slots(self) -> dict[str, str]:
        """mac -> slot of every device of this run."""
        return dict(self.rt.slots.cache)

    def mac(self, slot: str) -> str | None:
        return self._mac_of.get(slot)

    def entity_id(self, ref: Ref) -> str | None:
        """The current entity id behind ``ref`` (None when it has no enabled entity)."""
        if ref.external:
            return ref.key
        mac = self._mac_of.get(ref.slot)
        if mac is None:
            return None
        eid = self._reg.async_get_entity_id(ref.domain, DOMAIN, f"ggs_{mac}_{ref.key}")
        if eid is None:
            return None
        entry = self._reg.async_get(eid)
        return eid if entry is not None and entry.disabled_by is None else None

    def present(self, ref: Ref) -> bool:
        if ref.external:
            return self.hass.states.get(ref.key) is not None
        return self.entity_id(ref) is not None

    def state(self, ref: Ref) -> Any:
        if ref.external:
            st = self.hass.states.get(ref.key)
            return st.state if st is not None else None
        mac = self._mac_of.get(ref.slot)
        if mac is None:
            return None
        adapter = self.rt.adapter
        if not adapter.available or not adapter.device_online(mac):
            return None
        return adapter.cached(mac, ref.key)

    def foreign(self, entity_id: str) -> tuple[Any, Any]:
        """(state, unit) of a foreign entity (intake references)."""
        st = self.hass.states.get(entity_id) if entity_id else None
        if st is None:
            return None, None
        return st.state, st.attributes.get("unit_of_measurement")

    def card_options(self, slot: str) -> Mapping[str, Any]:
        mac = self._mac_of.get(slot)
        if mac is None:
            return {}
        co = (self.rt.options.current().get(CONF_CARD_OPTIONS) or {}).get(mac)
        return co if isinstance(co, Mapping) else {}

    def follow(self, slot: str) -> Follow:
        """The Environment / plan targets and leaf offset in force on ``slot``."""
        mac = self._mac_of.get(slot)
        if mac is None:
            return Follow()
        now = dt_util.now()
        return follow(lambda fld: self.rt.adapter.cached(mac, fld),
                      fahrenheit=str(self.rt.unit).upper().endswith("F"),
                      now_min=now.hour * 60 + now.minute)

    def display_unit(self, ref: Ref | None) -> str:
        """The unit HA shows our temperature in: the entity's unit override, else the system unit
        (the original code read the state's ``unit_of_measurement``)."""
        eid = self.entity_id(ref) if ref is not None else None
        entry = self._reg.async_get(eid) if eid else None
        if entry is not None:
            options: Mapping[str, Any] = entry.options
            unit = (options.get("sensor") or {}).get("unit_of_measurement")
            if unit:
                return str(unit)
        return str(self.hass.config.units.temperature_unit)
