"""Grow plan: the plan sensor/switch and the running stage's targets and light schedule.

Port of. The stage list comes from getConfigFile (``PlanConfigured``), progress
from every getDevSta (``PlanProgressed``); both republish the merged view. While a plan runs, the
running stage's day/night targets and light schedule are published onto the Environment and light
entities, because the device's base blocks do not change with the plan (v3.19.275, v3.19.303).
"""
from __future__ import annotations

import json
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant

from ..core.devices import target as target_codec
from ..core.devices.units import abs_bound, c_to_disp
from ..ha import descriptions as desc

if TYPE_CHECKING:
    from ..runtime import SfRuntime


class PlanProjection:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self._state: dict[str, dict[str, Any]] = {}

    def apply_plan(self, mac: str, active: bool, stages: list[Any], present: bool) -> None:
        st = self._state.setdefault(mac, {})
        st["active"] = bool(active)
        # Keep the last stage list while the plan is still active (v3.19.174).
        if stages or not active:
            st["stages"] = stages
        if present:
            st["present"] = True
        self._publish(mac)

    def apply_progress(self, mac: str, progress: Mapping[str, Any]) -> None:
        self._state.setdefault(mac, {})["progress"] = dict(progress)
        self._publish(mac)

    def _publish(self, mac: str) -> None:
        rt = self.rt
        st = self._state.get(mac, {})
        progress: dict[str, Any] = st.get("progress") or {}
        active = bool(st["active"]) if "active" in st else bool(progress.get("running"))
        present = bool(st.get("present")) or bool(progress) or bool(st.get("stages"))
        ents = rt.entities
        registered = f"ggs_{mac}_plan" in ents.registered
        if not registered and not (active or present):
            return
        if (not registered and rt.discovery.strip_without_air(mac)
                and mac not in rt.mirror.ext_air):
            return
        if not registered and mac in ents.display:
            ents.add(desc.plan_entities(rt.discovery.ref_for_mac(mac)))
        payload = {"active": active, "stages": st.get("stages") or [], "progress": progress}
        rt.adapter.publish(mac, "plan", json.dumps(payload))
        rt.adapter.publish(mac, "plan_enabled", "ON" if active else "OFF")
        if active and st.get("stages"):
            stage = self._running_stage(st["stages"], progress)
            self._publish_light(mac, stage)
            self._publish_target(mac, stage)

    @staticmethod
    def _running_stage(stages: list[Any], progress: Mapping[str, Any]) -> Mapping[str, Any]:
        sid = progress.get("stageId")
        return next((s for s in stages if s.get("stageId") == sid), stages[0])

    def _publish_target(self, mac: str, stage: Mapping[str, Any]) -> None:
        """The stage's targets onto the Environment entities."""
        tgt: dict[str, dict[str, Any]] = {}
        for blk, day, night, dz in (("temp", "temp_day", "temp_night", "temp_dz"),
                                    ("humi", "humi_day", "humi_night", "humi_dz"),
                                    ("co2", "co2_day", "co2_night", "co2_dz")):
            sub: dict[str, Any] = {}
            if stage.get(day) is not None:
                sub["targetDay"] = stage[day]
            if stage.get(night) is not None:
                sub["targetNight"] = stage[night]
            if stage.get(dz) is not None:
                sub["deadband"] = stage[dz]
            if sub:
                tgt[blk] = sub
        if tgt:
            for fld, val in target_codec.decode(tgt, self.rt.unit).items():
                self.rt.adapter.publish(mac, fld, val)

    def _publish_light(self, mac: str, stage: Mapping[str, Any]) -> None:
        """The stage's light1/light2 schedule onto the light setting entities."""
        unit = self.rt.unit
        floor = abs_bound(59, unit)

        def thr(c: Any) -> str:
            v = c_to_disp(c, unit)
            return str(v) if v is not None and v >= floor else "0"

        for key, num in (("light1", 1), ("light2", 2)):
            light = stage.get(key)
            if not isinstance(light, dict):
                continue
            ppfd_t = int(light.get("ppfd_target", 0) or 0)
            ppfd_lo = int(light.get("ppfd_min", 0) or 0)
            ppfd_hi = int(light.get("ppfd_max", 0) or 0)
            if light.get("mode") == "PPFD":
                ppfd_t = max(20, ppfd_t)
                ppfd_lo = min(100, max(11, ppfd_lo))
                ppfd_hi = 100 if ppfd_hi < ppfd_lo else min(100, ppfd_hi)
            base = f"light_{num}"
            values = {
                f"{base}_go_dark": thr(light.get("go_dark") or 0),
                f"{base}_turn_off": thr(light.get("turn_off") or 0),
                f"{base}_schedule_start": light.get("ts_start", "00:00"),
                f"{base}_schedule_stop": light.get("ts_stop", "00:00"),
                f"{base}_schedule_brightness": str(int(light.get("ts_bri", 0) or 0)),
                f"{base}_fade": str(int(light.get("ts_fade", 0) or 0)),
                f"{base}_ppfd_target": str(ppfd_t),
                f"{base}_ppfd_start": light.get("ppfd_start", "00:00"),
                f"{base}_ppfd_stop": light.get("ppfd_stop", "00:00"),
                f"{base}_ppfd_fade": str(int(light.get("ppfd_fade", 0) or 0)),
                f"{base}_ppfd_min": str(ppfd_lo),
                f"{base}_ppfd_max": str(ppfd_hi),
            }
            for fld, value in values.items():
                self.rt.adapter.publish(mac, fld, value)
