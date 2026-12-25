"""Sensor entities (original sensor.py)."""
from __future__ import annotations

import contextlib
import json
import logging
import math
from collections.abc import Sequence
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.core import State, callback
from homeassistant.util import dt as dt_util

from ...const import CONF_CARD_OPTIONS
from ...core.api import TempUnit
from ..entity import SfEntity

_LOGGER = logging.getLogger(__name__)


class SfSensor(SfEntity, SensorEntity):
    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_native_value = None
        if d.unit:
            self._attr_native_unit_of_measurement = d.unit
        if d.device_class:
            self._attr_device_class = SensorDeviceClass(d.device_class)
        if d.state_class:
            self._attr_state_class = SensorStateClass(d.state_class)
        if d.options:
            self._attr_options = list(d.options)
        if d.precision is not None:
            self._attr_suggested_display_precision = d.precision

    @property
    def _is_numeric(self) -> bool:
        return self.d.state_class == "measurement" and not self.d.options

    @callback
    def _restore(self, last: State) -> None:
        """A temperature is recorded in the display unit; convert back."""
        saved = last.attributes.get("unit_of_measurement")
        if (self._is_numeric and self.d.device_class == "temperature" and self.d.unit and saved
                and saved != self.d.unit):
            try:
                v = float(last.state)
            except (ValueError, TypeError):
                super()._restore(last)
                return
            if saved in ("°F", "℉"):
                v = (v - 32) * 5 / 9
            elif saved == "K":
                v = v - 273.15
            self._handle(self.d.key, f"{round(v, 1)}")
            return
        super()._restore(last)

    @callback
    def _handle(self, key: str, value: str) -> None:
        payload = (value or "").strip()
        if not payload:
            self._attr_native_value = None
            return
        if self._is_numeric:
            try:
                float(payload)
            except ValueError:
                self._attr_native_value = None
                return
            self._attr_native_value = payload   # keep the device's own formatting
        elif self.d.options and payload not in self.d.options:
            _LOGGER.warning("%s: value %r not in enum options %s — ignoring", self.entity_id,
                            payload, self.d.options)
        else:
            self._attr_native_value = payload


def _svp(tc: float) -> float:
    return 0.6108 * math.exp(17.27 * tc / (tc + 237.3))


def _hhmm(value: str | None) -> int | None:
    try:
        hh, mm = str(value).split(":")
        return int(hh) * 60 + int(mm)
    except (AttributeError, ValueError):
        return None


class SfLeafVpdSensor(SfSensor):
    """Leaf VPD derived from air temperature, humidity and the leaf offset.

    The original code read ``sensor.sf_<slot>_temperature`` and siblings by entity id; here the inputs are the hub values and the local offsets of the same device.
    """

    @property
    def state_keys(self) -> Sequence[str]:
        return ("temperature", "humidity", "is_day_env_target", "env_day_start", "env_day_end",
                "leaf_offset", "leaf_offset_night")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self._recompute()
        self.async_write_ha_state()

    @callback
    def _handle(self, key: str, value: str) -> None:
        self._recompute()

    @callback
    def _restore(self, last: State) -> None:
        return  # always recomputed live

    def _is_day(self) -> bool:
        cached = self.rt.adapter.cached
        flag = (cached(self.d.mac, "is_day_env_target") or "").upper()
        if flag in ("ON", "OFF"):
            return flag == "ON"
        s = _hhmm(cached(self.d.mac, "env_day_start"))
        e = _hhmm(cached(self.d.mac, "env_day_end"))
        if s is None or e is None:
            return True
        now = dt_util.now()
        m = now.hour * 60 + now.minute
        return (s <= m < e) if s <= e else (m >= s or m < e)

    def _recompute(self) -> None:
        cached = self.rt.adapter.cached
        mac = self.d.mac
        try:
            air_c = float(cached(mac, "temperature"))  # type: ignore[arg-type]
            rh = float(cached(mac, "humidity"))  # type: ignore[arg-type]
        except (ValueError, TypeError):
            self._attr_native_value = None
            return
        day = self._is_day()
        try:
            offset = float(cached(mac, "leaf_offset" if day else "leaf_offset_night"))  # type: ignore[arg-type]
        except (ValueError, TypeError):
            offset = -2.0 if day else 0.0
        if self.rt.unit is TempUnit.FAHRENHEIT:
            offset /= 1.8                      # the offset is a delta in the HA unit
        leaf_c = air_c + offset
        vpd = _svp(leaf_c) - (rh / 100.0) * _svp(air_c)
        self._attr_native_value = f"{max(0.0, vpd):.2f}"


def _json(value: str, kind: type) -> Any:
    try:
        data = json.loads(value) if value else kind()
    except (ValueError, TypeError):
        data = kind()
    return data if isinstance(data, kind) else kind()


class SfScheduleSensor(SfSensor):
    """State = period count, ``periods`` = the decoded list."""

    @callback
    def _handle(self, key: str, value: str) -> None:
        periods = _json(value, list)
        n = len(periods)
        self._attr_native_value = f"{n} period{'' if n == 1 else 's'}"
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "periods": periods}


class SfAlarmsSensor(SfSensor):
    """State = newest alarm time or 'none'; ``events``/``count``."""

    @callback
    def _handle(self, key: str, value: str) -> None:
        events = _json(value, list)
        latest = events[0] if events and isinstance(events[0], dict) else None
        self._attr_native_value = (latest.get("time") if latest else None) or "none"
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "count": len(events), "events": events}


_AI_KEYS = ("models", "samples", "day", "night", "history_days", "store_enabled", "store_rows",
            "store_recent", "store_recent_s", "store_days", "store_bytes", "store_first",
            "store_last", "device_meta", "steps", "zone", "last_fit", "profiles",
            # added by this build ("Adaptive climate: heat model")
            "thermal", "confidence_parts", "refit_s", "control")


class SfAiSensor(SfSensor):
    """Adaptive-climate confidence; the model summary rides in the attributes."""

    _unrecorded_attributes = frozenset(set(_AI_KEYS) - {"store_enabled"})

    @callback
    def _restore(self, last: State) -> None:
        try:
            conf: float | None = float(last.state)
        except (TypeError, ValueError):
            conf = None
        data: dict[str, Any] = {k: last.attributes[k] for k in _AI_KEYS if k in last.attributes}
        data["confidence"] = conf
        self._handle(self.d.key, json.dumps(data))

    @callback
    def _handle(self, key: str, value: str) -> None:
        data = _json(value, dict)
        conf = data.get("confidence")
        self._attr_native_value = conf if isinstance(conf, int | float) else None
        self._attr_extra_state_attributes = {
            **(self._attr_extra_state_attributes or {}),
            "models": data.get("models", {}), "samples": data.get("samples", 0),
            "day": data.get("day"), "night": data.get("night"),
            "history_days": data.get("history_days", data.get("days")),
            "store_enabled": bool(data.get("store_enabled", False)),
            **{k: data.get(k) for k in ("store_rows", "store_recent", "store_recent_s",
                                        "store_days", "store_bytes", "store_first",
                                        "store_last")},
            "device_meta": data.get("device_meta", {}), "steps": data.get("steps", {}),
            "zone": data.get("zone"), "last_fit": data.get("last_fit"),
            "profiles": data.get("profiles", []),
            "thermal": data.get("thermal"), "confidence_parts": data.get("confidence_parts", {}),
            "refit_s": data.get("refit_s"), "control": data.get("control"),
        }


class SfPlanSensor(SfSensor):
    """Grow plan: state = running stage label / 'active' / 'inactive'."""

    @callback
    def _handle(self, key: str, value: str) -> None:
        data = _json(value, dict)
        active = bool(data.get("active"))
        stages = data.get("stages") if isinstance(data.get("stages"), list) else []
        progress = data.get("progress") if isinstance(data.get("progress"), dict) else {}
        label = None
        cur = progress.get("stageId")
        if cur is not None:
            label = next((s.get("label") for s in stages
                          if isinstance(s, dict) and s.get("stageId") == cur), None)
        if label is None and stages and isinstance(stages[0], dict):
            label = stages[0].get("label")
        self._attr_native_value = (label or "active") if active else "inactive"
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "active": active, "stages": stages,
                                             "progress": progress}

    @callback
    def _restore(self, last: State) -> None:
        stages = last.attributes.get("stages")
        if not isinstance(stages, list):
            super()._restore(last)
            return
        prog = last.attributes.get("progress")
        self._attr_native_value = last.state
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "active": bool(last.attributes.get("active")),
                                             "stages": stages,
                                             "progress": prog if isinstance(prog, dict) else {}}


class SfAlarmSettingsSensor(SfSensor):
    """Alarm thresholds + per-device card options + Wi-Fi link.

    Changes against the original code: ``sf_device`` is kept in the attributes so the restore guard
    works (the original attribute override dropped it), the state and settings are
    restored, and the big attributes are kept out of the recorder.
    """

    _unrecorded_attributes = frozenset({"settings", "card_options"})

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._settings: dict[str, Any] = {}

    @property
    def state_keys(self) -> Sequence[str]:
        return ("alarm_settings", "wifi_rssi", "wifi_connected", "eth_connected")

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key != "alarm_settings":
            return            # Wi-Fi values only re-render the attributes
        settings = _json(value, dict)
        enabled = sum(1 for grp in ("climate", "substrate", "other")
                      for m in (settings.get(grp) or []) if isinstance(m, dict) and m.get("enabled"))
        self._attr_native_value = f"{enabled} on"
        self._settings = settings

    @callback
    def _restore(self, last: State) -> None:
        self._attr_native_value = last.state
        settings = last.attributes.get("settings")
        self._settings = dict(settings) if isinstance(settings, dict) else {}

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        mac = self.d.mac
        cards = self.rt.options.current().get(CONF_CARD_OPTIONS) or {}
        mine = cards.get(mac) if isinstance(cards, dict) else None
        attrs: dict[str, Any] = {"sf_device": mac, "settings": self._settings,
                                 "card_options": dict(mine) if isinstance(mine, dict) else {}}
        cached = self.rt.adapter.cached
        if (rssi := cached(mac, "wifi_rssi")) is not None:
            with contextlib.suppress(ValueError, TypeError):
                attrs["wifi_rssi"] = int(rssi)
        if (conn := cached(mac, "wifi_connected")) is not None:
            attrs["wifi_online"] = conn == "ON"
        if (eth := cached(mac, "eth_connected")) is not None:
            attrs["eth_online"] = eth == "ON"
        attrs["bluetooth_online"] = self.rt.adapter.over_bluetooth(mac)
        if (heard := self.rt.bluetooth.rssi(mac)) is not None:
            attrs["bluetooth_rssi"] = heard
        return attrs


SENSOR_KINDS: dict[str | None, type[SfSensor]] = {
    "leaf_vpd": SfLeafVpdSensor, "schedule": SfScheduleSensor, "alarms": SfAlarmsSensor,
    "oplog": SfAlarmsSensor, "alarm_settings": SfAlarmSettingsSensor, "plan": SfPlanSensor,
    "ai": SfAiSensor,
}


def make_sensor(rt: Any, d: Any) -> SfSensor:
    return SENSOR_KINDS.get(d.kind, SfSensor)(rt, d)
