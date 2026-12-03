"""External air sensor mirror for strips (option ``strip_sensors``).

Port of. A strip set to ``source: external`` borrows a third-party temperature /
humidity entity; its readings are mirrored onto the strip's ``temperature`` / ``humidity`` / ``vpd``
values (temperature as wire °C) and the device's own readings of those fields are dropped so the
two never fight (v3.19.306). The listeners belong to this entry and are cancelled on unload; the original code never cancelled them, so every reload added another copy.
"""
from __future__ import annotations

import math
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_state_change_event

from ..ha import descriptions as desc
from ..ha.descriptions import Evidence

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_KEEP = ("temperature", "humidity", "vpd", "leaf_vpd", "leaf_offset", "leaf_offset_night",
         "leaf_vpd_min", "leaf_vpd_max")


def svp(tc: float) -> float:
    """Saturation vapour pressure in kPa at ``tc`` °C (Tetens)."""
    return 0.6108 * math.exp(17.27 * tc / (tc + 237.3))


class ExternalMirror:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.ext_air: set[str] = set()
        self.fields: dict[str, set[str]] = {}
        self._cancels: dict[str, CALLBACK_TYPE] = {}

    def suppressed(self, mac: str, fld: str) -> bool:
        """The device's own reading of a field the mirror owns."""
        return fld in self.fields.get(mac, ())

    def stop(self) -> None:
        for cancel in self._cancels.values():
            cancel()
        self._cancels.clear()

    def apply(self, strip_sensors: Mapping[str, Any]) -> None:
        """(Re)configure from the option."""
        rt = self.rt
        wanted = {
            mac.replace(":", "").lower(): cfg for mac, cfg in (strip_sensors or {}).items()
            if isinstance(cfg, dict) and cfg.get("source") == "external"
            and (cfg.get("temp") or cfg.get("humi"))
        }
        prev = set(self.ext_air)
        self.ext_air = set(wanted)
        self.fields = {}
        for mac, cfg in wanted.items():
            fs: set[str] = set()
            if cfg.get("temp"):
                fs.add("temperature")
            if cfg.get("humi"):
                fs.add("humidity")
            if cfg.get("temp") and cfg.get("humi"):
                fs.add("vpd")
            self.fields[mac] = fs
        for mac in [m for m in self._cancels if m not in wanted]:
            self._cancels.pop(mac)()
        for mac in prev - set(wanted):
            rt.outlet_env.release_all(mac)
        if not rt.keep_offline:
            for mac in prev - set(wanted):
                rt.entities.prune_uids({f"ggs_{mac}_temperature", f"ggs_{mac}_humidity",
                                        f"ggs_{mac}_vpd"})
                rt.discovery.prune_strip_extras(mac, rt.discovery.type_for_mac(mac))
        for mac, cfg in wanted.items():
            self._start(mac, cfg.get("temp") or None, cfg.get("humi") or None)

    def _start(self, mac: str, temp_id: str | None, humi_id: str | None) -> None:
        rt = self.rt
        dtype = rt.discovery.type_for_mac(mac)
        blocks = set()
        if temp_id:
            blocks.add("sensor:temp")
        if humi_id:
            blocks.add("sensor:humi")
        if temp_id and humi_id:
            blocks.add("sensor:vpd")
        defs = [d for d in desc.build_device_entities(rt.discovery.ref(mac, dtype),
                                                      Evidence(frozenset(blocks)), rt.unit,
                                                      include_outlets=False)
                if d.key in _KEEP]
        rt.entities.add_fresh(defs)
        rt.discovery.ensure_env_device(mac, dtype)
        if mac in self._cancels:
            self._cancels.pop(mac)()

        @callback
        def _changed(_event: Event[Any]) -> None:
            self.publish(mac, temp_id, humi_id)

        watch = [x for x in (temp_id, humi_id) if x]
        self._cancels[mac] = async_track_state_change_event(self.hass, watch, _changed)
        self.publish(mac, temp_id, humi_id)

    @callback
    def publish(self, mac: str, temp_id: str | None, humi_id: str | None) -> None:
        """Mirror the external readings and derive VPD."""
        adapter = self.rt.adapter
        air_c = rh = None
        if temp_id and (st := self.hass.states.get(temp_id)) is not None:
            try:
                val = float(st.state)
            except (ValueError, TypeError):
                val = None
            if val is not None:
                unit = st.attributes.get("unit_of_measurement") or "°C"
                air_c = (val - 32.0) / 1.8 if ("F" in unit or "℉" in unit) else val
                adapter.publish(mac, "temperature", f"{air_c:.2f}")
        if humi_id and (st := self.hass.states.get(humi_id)) is not None:
            try:
                rh = float(st.state)
            except (ValueError, TypeError):
                rh = None
            if rh is not None:
                adapter.publish(mac, "humidity", f"{rh:.1f}")
        if air_c is not None and rh is not None:
            vpd = max(0.0, svp(air_c) * (1.0 - rh / 100.0))
            adapter.publish(mac, "vpd", f"{vpd:.2f}")
