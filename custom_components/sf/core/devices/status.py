"""Whole-frame decoders: a live ``getDevSta`` and a ``getConfigField`` response.

``decode_status`` is original ``normalize_status``; ``decode_config_response``
is ``normalize_config_response``. Both return ``{field: value}``. The merged
per-module view (``views``) stands in for the original ``light_state``/``fan_state``/
``device_state`` caches: it is only used as a display fallback for config-only keys, never for
writes.
"""
from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..api import TempUnit
from . import climate, fan, light, outlet, se_light, sensors
from .common import as_dict


def decode_status(d: Mapping[str, Any], views: Mapping[str, Mapping[str, Any]],
                  plan_active: bool, gears: Mapping[str, str | None],
                  unit: TempUnit) -> dict[str, str]:
    """Live frame -> states. ``gears`` holds the last decoded heater/humidifier gear."""
    if se_light.is_se_frame(d):
        return se_light.decode_live(d)
    out: dict[str, str] = {}
    out.update(sensors.decode_air(d.get("sensor", {})))
    out.update(sensors.decode_cleaning(d))
    out.update(sensors.decode_sys(d.get("sys", {})))
    for module in light.LIGHT_MODULES:
        out.update(light.decode(light.topic_num(module), d.get(module, {}), views.get(module, {}),
                                plan_active, unit))
    out.update(fan.decode_blower(d.get("blower", {}), views.get("blower", {})))
    out.update(fan.decode_fan(d.get("fan", {}), views.get("fan", {})))
    out.update(outlet.decode_live(d.get("outlet", {})))
    out.update(sensors.decode_soil(d.get("sensors", [])))
    out.update(climate.decode_live("humidifier", d.get("humidifier", {}), gears.get("humidifier")))
    out.update(climate.decode_live("dehumidifier", d.get("dehumidifier", {}), None))
    out.update(climate.decode_live("heater", d.get("heater", {}), gears.get("heater")))
    for module in ("heater", "dehumidifier", "humidifier"):
        out.update(climate.decode_schedule(module, d.get(module, {}), views.get(module, {})))
    return out


def decode_config_response(d: Mapping[str, Any]) -> dict[str, str]:
    """Config modules -> mode/gear states only; never on/off/level."""
    out: dict[str, str] = {}
    for module in fan.FAN_MODULES:
        out.update(fan.decode_config(module, d.get(module, {})))
    for module in climate.CLIMATE_MODULES:
        out.update(climate.decode_config(module, as_dict(d.get(module, {}))))
    return out
