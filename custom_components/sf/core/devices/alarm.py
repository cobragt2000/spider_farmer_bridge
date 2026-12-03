"""Alarm thresholds ``["alarm"]``: card view and read-modify-write.

Decode: original (``decode_alarm_settings``). Encode:
``build_alarm_settings`` on the stored block; the original code started from ``{}`` when nothing was
cached and sent a partial block.
"""
from __future__ import annotations

import contextlib
from collections.abc import Callable, Mapping
from typing import Any

from ..api import TempUnit
from .common import JsonDict, as_dict
from .units import c_to_disp, disp_to_c

# (wire key, label, unit, kind, is_temp, step); temperatures are °C on the wire.
_CLIMATE: tuple[tuple[str, str, str, str, bool, float], ...] = (
    ("temp", "Air Temp", "°F", "range", True, 1),
    ("humi", "Air Humi", "%", "range", False, 1),
    ("vpd", "VPD", "kPa", "range", False, 0.1),
    ("co2", "CO2", "ppm", "range", False, 10),
    ("ppfd", "PPFD", "µmol/m²/s", "range", False, 10),
)
_SUBSTRATE: tuple[tuple[str, str, str, str, bool, float], ...] = (
    ("tempSoil", "Soil Temp", "°F", "range", True, 1),
    ("humiSoil", "WC", "%", "range", False, 1),
    ("ECSoil", "Soil EC", "mS/cm", "range", False, 0.1),
)
_OTHER = (("devOffline", "Device Offline"), ("dehumiWaterFull", "Dehumidifier Water Full"),
          ("lightTemp", "Light Over-Temperature"), ("humiWaterLess", "Humidifier Water Low"))
TEMP_KEYS = frozenset({"temp", "tempSoil"})
OTHER_KEYS = frozenset(k for k, _ in _OTHER)


def _metric(spec: tuple[str, str, str, str, bool, float], alarm: Mapping[str, Any],
            unit: TempUnit) -> JsonDict | None:
    key, label, unit_label, kind, is_temp, step = spec
    b = alarm.get(key)
    if not isinstance(b, dict):
        return None

    def conv(x: Any) -> Any:
        if not is_temp:
            return x
        r = c_to_disp(x, unit)
        return r if r is not None else x

    m: JsonDict = {"key": key, "label": label, "unit": unit.value if is_temp else unit_label,
                   "kind": kind, "step": step, "is_temp": bool(is_temp),
                   "enabled": 1 if b.get("enabled") else 0}
    if "vmax" in b:
        m["max"] = conv(b["vmax"])
    if kind == "range" and "vmin" in b:
        m["min"] = conv(b["vmin"])
    return m


def decode(alarm: object, unit: TempUnit) -> JsonDict | None:
    """``alarm`` block -> ``{climate: [...], substrate: [...], other: [...]}`` or None."""
    if not isinstance(alarm, dict):
        return None
    climate = [m for m in (_metric(s, alarm, unit) for s in _CLIMATE) if m]
    substrate = [m for m in (_metric(s, alarm, unit) for s in _SUBSTRATE) if m]
    other = [{"key": k, "label": lbl, "kind": "bool", "enabled": 1 if alarm.get(k) else 0}
             for k, lbl in _OTHER if k in alarm]
    if not (climate or substrate or other):
        return None
    return {"climate": climate, "substrate": substrate, "other": other}


def apply(obj: JsonDict, settings: Mapping[str, Any], unit: TempUnit) -> None:
    """Card settings into the stored alarm block (in place). Temperatures display -> °C."""
    for grp in ("climate", "substrate"):
        for m in settings.get(grp) or []:
            if not isinstance(m, dict) or not m.get("key"):
                continue
            key = m["key"]
            b = obj.get(key)
            if not isinstance(b, dict):
                b = {}
                obj[key] = b
            conv: Callable[[Any], Any] = (
                (lambda x: round(disp_to_c(x, unit), 4)) if key in TEMP_KEYS else (lambda x: x))
            if "enabled" in m:
                b["enabled"] = 1 if m["enabled"] else 0
            for src, dst in (("max", "vmax"), ("min", "vmin")):
                if src in m and m[src] is not None:
                    with contextlib.suppress(ValueError, TypeError):
                        b[dst] = conv(m[src])
    for m in settings.get("other") or []:
        if isinstance(m, dict) and m.get("key") in OTHER_KEYS:
            obj[m["key"]] = 1 if m.get("enabled") else 0


def block_of(d: object) -> JsonDict | None:
    """The alarm block in a getConfigField (``data.alarm``) or getConfigFile response."""
    dd = as_dict(d)
    a = dd.get("alarm")
    if isinstance(a, dict):
        return a
    cf = dd.get("configFile")
    alarm = as_dict(cf).get("alarm")
    return alarm if isinstance(alarm, dict) else None
