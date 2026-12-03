"""Which inputs a panel (or zone) learns from, and their live encoding.

Pure. The original code found inputs by building entity ids ``sensor.sf_<slot>_<suffix>`` and read the
HA state machine; a renamed entity silently dropped out.
Here an input is a :class:`Ref` (slot + field + HA domain) and a :class:`PanelView` answers
"is it there" and "what is its value"; the HA glue (``source.py``) answers from the entity
registry (by unique_id) and the hub state. Foreign HA entities of a zone stay entity ids.

The field names equal the original entity suffixes for every input used here
(: temperature, humidity, vpd, blower_speed, <dev>_active,
<dev>_level, light_<n>_brightness, outlet_<n>, outlet_<n>_mode, outlet_<n>_<dir>_device).
"""
from __future__ import annotations

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Final, Protocol

from .series import level_effort, num, speed_effort, unknown

METRICS = ("temperature", "humidity", "vpd")                    #
# Device effort sources.
DEVICE_SPECS: Final[Mapping[str, Mapping[str, Any]]] = MappingProxyType({
    "blower": {"effort": "speed", "speed": "blower_speed"},
    "heater": {"effort": "gear", "active": "heater_active", "level": "heater_level", "max": 10},
    "humidifier": {"effort": "gear", "active": "humidifier_active", "level": "humidifier_level",
                   "max": 4},
    "dehumidifier": {"effort": "enum", "active": "dehumidifier_active",
                     "level": "dehumidifier_level", "map": {"low": 50.0, "high": 100.0}},
    "light_1": {"effort": "speed", "speed": "light_1_brightness"},
    "light_2": {"effort": "speed", "speed": "light_2_brightness"},
})
OUTLET_MAX = 10                                                 #
OUTLET_ENV_MODES = frozenset({"Temperature", "Humidity", "CO2"})
OUTLET_DIR_SUFFIX: Final[Mapping[str, str]] = MappingProxyType(
    {"Temperature": "temp_device", "Humidity": "humidity_device", "CO2": "co2_device"})
OUTLET_ROLES = ("humidifier", "heater", "dehumidifier", "cooler", "light")
# Built-in accessories with a "<base>_mode" sensor (device_meta).
MODE_SENSOR_BASES = frozenset({"blower", "heater", "humidifier", "dehumidifier"})
# Learning-speed level -> fit window in days (0 = all data).
LEARN_LEVELS: Final[Mapping[str, float]] = MappingProxyType(
    {"now": 1.0, "fast": 3.0, "medium": 7.0, "slow": 0.0})
# Capture gate thresholds.
CAPTURE_EPS: Final[Mapping[str, float]] = MappingProxyType(
    {"temperature": 0.15 * 5.0 / 9.0, "humidity": 0.6, "vpd": 0.04})
CAPTURE_EPS_DEFAULT = 0.1
# A zone's external sensor entity is a power input in W (heater, mister... on a metered plug);
# a capture is stored for a power move of at least max(POWER_EPS_W, POWER_EPS_FRAC x value).
POWER_DOMAINS = frozenset({"sensor"})
POWER_EPS_W = 5.0
POWER_EPS_FRAC = 0.2


@dataclass(frozen=True, slots=True)
class Ref:
    """One input: our own entity (``slot`` + field + HA domain) or a foreign entity (``slot == ""``,
    ``key`` = its entity id)."""

    slot: str
    key: str
    domain: str = ""

    @property
    def external(self) -> bool:
        return not self.slot


class PanelView(Protocol):
    def present(self, ref: Ref) -> bool: ...
    def state(self, ref: Ref) -> Any: ...


def own(slot: str, fld: str, domain: str) -> Ref:
    return Ref(slot, fld, domain)


def foreign(entity_id: str) -> Ref:
    return Ref("", entity_id, entity_id.partition(".")[0])


def roles_for_slot(roles: Mapping[str, Any] | None, panel: str) -> dict[int, Any]:
    """{"ac10:outlet_3": role} -> {3: role} for one panel."""
    out: dict[int, Any] = {}
    for k, v in (roles or {}).items():
        pnl, _, tail = str(k).partition(":")
        if pnl != panel:
            continue
        tail = tail.replace("outlet_", "").strip()
        if tail.isdigit():
            out[int(tail)] = v
    return out


def classify_panel(view: PanelView, panel: str,
                   roles: Mapping[int, Any] | None = None) -> dict[str, Any]:
    """{"metrics": {name: Ref}, "devices": {name: spec}} for one panel."""

    def pick(fld: str, domain: str) -> Ref | None:
        ref = own(panel, fld, domain)
        return ref if view.present(ref) else None

    metrics = {m: r for m in METRICS if (r := pick(m, "sensor")) is not None}
    devices: dict[str, dict[str, Any]] = {}
    for name, spec in DEVICE_SPECS.items():
        if spec["effort"] == "speed":
            e = pick(spec["speed"], "sensor")
            if e:
                devices[name] = {"effort": "speed", "speed": e}
            continue
        active = pick(spec["active"], "binary_sensor")
        level = pick(spec["level"], "sensor")
        if active and level:
            d: dict[str, Any] = {"effort": spec["effort"], "active": active, "level": level}
            if spec["effort"] == "gear":
                d["max"] = spec["max"]
            else:
                d["map"] = spec["map"]
            devices[name] = d
    role_map = {int(k): str(v).strip().lower() for k, v in (roles or {}).items()
                if str(v).strip().lower() in OUTLET_ROLES}
    for n in range(1, OUTLET_MAX + 1):
        sw = pick(f"outlet_{n}", "switch")
        if sw is None:
            continue
        mode_ref = pick(f"outlet_{n}_mode", "select")
        mode = str(view.state(mode_ref) or "").strip() if mode_ref else ""
        if mode in OUTLET_ENV_MODES:
            dir_ref = pick(f"outlet_{n}_{OUTLET_DIR_SUFFIX[mode]}", "select")
            direction = str(view.state(dir_ref) or "").strip() if dir_ref else ""
            devices[f"outlet_{n}"] = {"effort": "switch", "switch": sw, "mode": mode,
                                      "dir": direction}
        elif n in role_map:
            devices[f"outlet_{n}"] = {"effort": "switch", "switch": sw, "mode": mode or "Manual",
                                      "role": role_map[n]}
    return {"metrics": metrics, "devices": devices}


def classify_zone(view: PanelView, zone: Mapping[str, Any],
                  roles: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Sensor panel + devices of other panels + foreign entities."""
    sensor_panel = zone.get("sensor_panel", "")
    base = classify_panel(view, sensor_panel, roles_for_slot(roles, sensor_panel))
    devices: dict[str, dict[str, Any]] = dict(base["devices"])
    meta: dict[str, dict[str, Any]] = {name: {"panel": sensor_panel, "base": name}
                                       for name in base["devices"]}
    for p in zone.get("device_panels", []):
        if not p or p == sensor_panel:
            continue
        pc = classify_panel(view, p, roles_for_slot(roles, p))
        for name, spec in pc["devices"].items():
            devices[f"{p}:{name}"] = spec
            meta[f"{p}:{name}"] = {"panel": p, "base": name}
    for i, ext in enumerate(zone.get("external", []) or [], start=1):
        eid = (ext or {}).get("entity_id")
        if not eid or not view.present(foreign(eid)):
            continue
        role = ext.get("role", "other")
        if eid.partition(".")[0] in POWER_DOMAINS:
            devices[f"ext_{i}"] = {"effort": "power", "power": foreign(eid), "external": True,
                                   "role": role}
            meta[f"ext_{i}"] = {"external": True, "role": role, "entity_id": eid, "unit": "W"}
            continue
        devices[f"ext_{i}"] = {"effort": "switch", "switch": foreign(eid), "external": True,
                               "role": role}
        meta[f"ext_{i}"] = {"external": True, "role": role, "entity_id": eid}
    return {"metrics": base["metrics"], "devices": devices, "meta": meta}


def classify(view: PanelView, panel: str, zone: Mapping[str, Any] | None,
             roles: Mapping[str, Any] | None) -> dict[str, Any]:
    """Zone or plain panel, the way every original call site chose."""
    if zone:
        return classify_zone(view, zone, roles)
    return classify_panel(view, panel, roles_for_slot(roles, panel))


def refs_of(classified: Mapping[str, Any]) -> list[Ref]:
    """Every input a classification reads."""
    out = list(classified["metrics"].values())
    for spec in classified["devices"].values():
        out += [v for v in spec.values() if isinstance(v, Ref)]
    return out


def light_keys(devices: Sequence[str], specs: Mapping[str, Mapping[str, Any]] | None = None
               ) -> list[str]:
    """Grow-light inputs: light channels and anything with the "light" role."""
    specs = specs or {}
    return [d for d in devices
            if re.search(r"(^|:)light_\d", str(d))
            or str((specs.get(d) or {}).get("role") or "").lower() == "light"]


def resolve_panel(panel: str, zones: Sequence[Mapping[str, Any]] | None
                  ) -> tuple[str, Mapping[str, Any] | None]:
    """("zone", z) / ("absorbed", z) / ("panel", None)."""
    for z in zones or []:
        if z.get("sensor_panel") == panel:
            return "zone", z
    for z in zones or []:
        if panel in (z.get("device_panels") or []):
            return "absorbed", z
    return "panel", None


# ── live snapshot (capture) ──────────────────────────────────────────────────


def encode_snapshot(classified: Mapping[str, Any], view: PanelView) -> dict[str, float | None]:
    """{metric: value, device: effort} now. A device whose state is unknown
    maps to None (the original code stored it as "off"); the caller decides (passes.py)."""
    vals: dict[str, float | None] = {}
    for name, ref in classified["metrics"].items():
        n = num(view.state(ref))
        if n is not None:
            vals[name] = n
    for name, spec in classified["devices"].items():
        effort = spec["effort"]
        if effort == "speed":
            raw = view.state(spec["speed"])
            n = num(raw)
            if n is not None:
                vals[name] = speed_effort(n)
            elif unknown(raw):
                vals[name] = None
        elif effort == "switch":
            raw = view.state(spec["switch"])
            vals[name] = None if unknown(raw) else (100.0 if str(raw).lower() == "on" else 0.0)
        elif effort == "power":
            raw = view.state(spec["power"])
            n = num(raw)
            if n is not None:
                vals[name] = n
            elif unknown(raw):
                vals[name] = None
        else:
            vals[name] = level_effort(spec, view.state(spec["active"]), view.state(spec["level"]))
    return vals


def snapshot_changed(prev: Mapping[str, Any] | None, vals: Mapping[str, Any],
                     metrics: Sequence[str], power: Sequence[str] = ()) -> bool:
    """Store this snapshot? Any device change, or a metric past its jitter step.
    A power input (``power``) counts as changed only past its own step (module constants)."""
    if not prev:
        return True
    mset = set(metrics)
    pset = set(power)
    for k, v in vals.items():
        pv = prev.get(k)
        if pv is None:
            return True
        if k in pset:
            try:
                if abs(float(v) - float(pv)) >= max(POWER_EPS_W, POWER_EPS_FRAC * abs(float(pv))):
                    return True
            except (TypeError, ValueError):
                return True
            continue
        base = k[len("ambient_"):] if k.startswith("ambient_") else k
        if k in mset or k.startswith("ambient_"):
            eps = CAPTURE_EPS.get(base, CAPTURE_EPS_DEFAULT)
            try:
                if abs(float(v) - float(pv)) >= eps:
                    return True
            except (TypeError, ValueError):
                if v != pv:
                    return True
        elif v != pv:
            return True
    return any(k not in vals for k in prev)


# ── card options (AI tab) ─────────────────────────────────────────────────────


def card_opt(co: Mapping[str, Any] | None, name: str) -> Any:
    """``ai_<name>`` wins when present (even empty), else ``dev_ai_<name>``."""
    if not co:
        return None
    key = "ai_" + name
    if key in co:
        return co.get(key)
    return co.get("dev_ai_" + name)


def outlet_roles(co: Mapping[str, Any] | None) -> dict[str, Any]:
    """Panel-qualified outlet roles, JSON string or dict."""
    raw = card_opt(co, "outlet_roles")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (ValueError, TypeError):
            raw = {}
    return raw if isinstance(raw, dict) else {}


def learn_window_days(co: Mapping[str, Any] | None) -> float:
    """Learning-speed level -> window in days, 0 = all."""
    level = str(card_opt(co, "learn_level") or "slow").strip().lower()
    return LEARN_LEVELS.get(level, 0.0)


def ambient_ids(co: Mapping[str, Any] | None) -> tuple[str, str]:
    """Intake temperature / humidity entity ids."""
    return (str(card_opt(co, "ambient_temp") or ""), str(card_opt(co, "ambient_humidity") or ""))


def thermal_kinds(classified: Mapping[str, Any]) -> tuple[dict[str, str], dict[str, str]]:
    """(units, kinds) of every device for the heat model: unit "W" for a power input else "%";
    kind "light" (grow light), "vent" (blower), "heater" (SF heater, role or SF direction heating)
    or "other"."""
    devices = classified["devices"]
    lights = set(light_keys(list(devices), devices))
    units: dict[str, str] = {}
    kinds: dict[str, str] = {}
    for name, spec in devices.items():
        base = str(name).rpartition(":")[2]
        role = str(spec.get("role") or "").strip().lower()
        units[name] = "W" if spec.get("effort") == "power" else "%"
        kinds[name] = ("light" if name in lights else "vent" if base == "blower"
                       else "heater" if base == "heater" or role == "heater"
                       or str(spec.get("dir") or "") == "Heating" else "other")
    return units, kinds


# ── result decoration ────────────────────────────────────────────────────────


def zone_summary(zone: Mapping[str, Any], classified: Mapping[str, Any]) -> dict[str, Any]:
    """Per-controller breakdown for the card badge."""
    panel_counts: dict[Any, int] = {}
    external = 0
    for m in (classified.get("meta") or {}).values():
        if m.get("external"):
            external += 1
        elif m.get("panel"):
            panel_counts[m["panel"]] = panel_counts.get(m["panel"], 0) + 1
    sp = zone.get("sensor_panel")
    ordered = [sp] + [p for p in (zone.get("device_panels") or []) if p and p != sp]
    return {"id": zone.get("id"), "name": zone.get("name"), "sensor_panel": sp,
            "panels": [{"slot": p, "sensor": p == sp, "devices": panel_counts.get(p, 0)}
                       for p in ordered],
            "external": external}


def device_meta(classified: Mapping[str, Any], panel: str,
                view: PanelView) -> dict[str, dict[str, Any]]:
    """Per-device labels for the card."""
    zmeta = classified.get("meta") or {}
    meta: dict[str, dict[str, Any]] = {}
    for name, spec in classified["devices"].items():
        m = dict(zmeta.get(name, {}))
        if spec.get("effort") in ("switch", "power"):
            if spec.get("external"):
                m["external"] = True
                m["role"] = spec.get("role")
            else:
                m["kind"] = "outlet"
                m["mode"] = spec.get("mode")
                m["dir"] = spec.get("dir")
                if spec.get("role"):
                    m["role"] = spec.get("role")
        else:
            base = m.get("base") or name
            ref = own(m.get("panel") or panel, f"{base}_mode", "sensor")
            mode = view.state(ref) if base in MODE_SENSOR_BASES and view.present(ref) else None
            if not unknown(mode) and mode != "":
                m["mode"] = mode
        if m:
            meta[name] = m
    return meta
