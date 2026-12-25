"""Power-strip outlets: live state, config block decode, and outlet writes.

Addressing (invariant 11): a standalone strip uses ``["outlet","O{n}"]``; a strip hosted by a panel
is written through the panel as ``["device","ps5"|"ps10","O{n}"]``. Config writes must be complete
objects (cycleTime + 12 time slots, invariant 17), a mode change forces ``mOnOff 0`` (invariant 18),
the strip LED is inverted (invariant 19) and ``psmode`` goes through ``setOutlet`` (invariant 20).

Decode: original (``_decode_outlets``) and 1004-1063
(``normalize_outlet_config``). Encode:.
"""
from __future__ import annotations

import contextlib
import copy
import json
import re
from typing import Any

from ..api import TempUnit
from .common import (
    JsonDict,
    as_dict,
    days_to_weekmask,
    first,
    hhmm_to_seconds,
    is_on,
    number,
    sec_to_hhmm,
    weekmask_to_days,
)
from .units import abs_bound, c_to_disp, disp_to_c

OUTLET_KEY = re.compile(r"^O(\d+)$")
MAX_OUTLET = 10

MODE_FROM_TYPE = {0: "Manual", 1: "Time Slot", 2: "Cycle", 3: "Temperature", 4: "Humidity",
                  5: "CO2", 14: "Drip Irrigation", 7: "Blower (Temperature Priority)",
                  8: "Blower (Humidity Priority)", 15: "Auto Refill", 16: "Substrate Heating"}
MODE_TO_TYPE = {"Manual": 0, "Time Slot": 1, "Cycle": 2, "Temperature": 3, "Humidity": 4,
                "CO2": 5, "Drip Irrigation": 14, "Blower (Temperature Priority)": 7,
                "Blower (Humidity Priority)": 8, "Auto Refill": 15, "Substrate Heating": 16,
                # integration-driven, the device stays in Manual (v3.19.292)
                "Light Env": 0}
# S-Station fan (captured 2026-12-24). It shares modeType 3/4/7/8 with other device types; only
# ``devType`` tells them apart, and the AC5/AC10 have no ``devType`` and no fan.
FAN_DEV_TYPE = 12
FAN_MODE_FROM_TYPE = {7: "Fan (Temperature Priority)", 8: "Fan (Humidity Priority)",
                      3: "Fan (Temperature Only)", 4: "Fan (Humidity Only)",
                      13: "Fan (Temperature & Humidity)"}
FAN_MODE_TO_TYPE = {v: k for k, v in FAN_MODE_FROM_TYPE.items()}
AUTO_REFILL = "Auto Refill"
SUBSTRATE_HEATING = "Substrate Heating"
# Modes older firmware does not know. First version each was confirmed on.
NEW_MODES = frozenset({AUTO_REFILL, SUBSTRATE_HEATING, *FAN_MODE_TO_TYPE})
NEW_MODES_MIN_FW = {"ps5": (3, 23), "ps10": (3, 23), "st": (1, 13)}
# App limits, °F on the app's scale.
HEAT_MIN_F, HEAT_MAX_F = 36, 109
REFILL_MIN, REFILL_MAX = 1, 60
TEMP_DEVICE = {1: "Heating", 2: "Cooling"}
HUMI_DEVICE = {1: "Humidifying", 2: "Dehumidifying"}
CO2_DEVICE = {1: "Aeration", 2: "Exhaust"}
TEMP_DEVICE_TO = {v: k for k, v in TEMP_DEVICE.items()}
HUMI_DEVICE_TO = {v: k for k, v in HUMI_DEVICE.items()}
CO2_DEVICE_TO = {v: k for k, v in CO2_DEVICE.items()}

# Keys a complete outlet object must carry (invariant 17). The values are what the original code filled
# in for keys the device's own block lacks; they are only ever used
# to complete a block that was read from the device, never as a stand-in for an unread block.
_COMPLETION: JsonDict = {
    "modeType": 0,
    "cycleTime": {"weekmask": 127, "startTime": 43200, "openDur": 3600, "closeDur": 3600,
                  "times": 1},
    "timePeriod": [{"enabled": 1, "weekmask": 127, "startTime": 28800, "endTime": 72000}]
    + [{"enabled": 0, "weekmask": 127} for _ in range(11)],
    "tempAdd": 1, "humiAdd": 1, "co2Add": 1, "mOnOff": 0,
    "addWater": {"time": 60},
}
TIME_SLOTS = 12
_HEAT_DEFAULT = {"target": 22.0, "trigger": 18.0}       # °C, the device's own defaults


def mode_label(mode_type: object, dev_type: object = None) -> str | None:
    """The mode's name; ``devType`` 12 is the S-Station fan. None: not a known mode."""
    if not _hashable(mode_type):
        return None
    if _hashable(dev_type) and dev_type == FAN_DEV_TYPE and mode_type in FAN_MODE_FROM_TYPE:
        return FAN_MODE_FROM_TYPE[mode_type]  # type: ignore[index]
    return MODE_FROM_TYPE.get(mode_type)  # type: ignore[call-overload, no-any-return]


def knows_new_modes(device_type: object, firmware: object) -> bool:
    """Whether this strip's firmware has the modes in :data:`NEW_MODES`."""
    need = NEW_MODES_MIN_FW.get(str(device_type or "").lower())
    m = re.search(r"(\d+)\.(\d+)", str(firmware or ""))
    return bool(need and m and (int(m.group(1)), int(m.group(2))) >= need)


def _dev_type(mode: str, obj: JsonDict) -> int | None:
    """The S-Station ``devType`` the app writes with a mode."""
    if mode in FAN_MODE_TO_TYPE:
        return FAN_DEV_TYPE
    if mode == "Temperature":
        return 7 if obj.get("tempAdd") == 2 else 6
    if mode == "Humidity":
        return 5 if obj.get("humiAdd") == 2 else 4
    if mode == "CO2":
        return 9 if obj.get("co2Add") == 2 else 8
    return {"Manual": 0, "Light Env": 0, "Time Slot": 1, "Cycle": 2, "Drip Irrigation": 10,
            "Blower (Temperature Priority)": 3, "Blower (Humidity Priority)": 3,
            AUTO_REFILL: 13, SUBSTRATE_HEATING: 14}.get(mode)


def outlet_numbers(block: object) -> list[int]:
    """Outlet numbers present as ``O{n}`` keys of a block."""
    out = []
    for key in as_dict(block):
        m = OUTLET_KEY.match(str(key))
        if m:
            out.append(int(m.group(1)))
    return out


def decode_live(outlet: object) -> dict[str, str]:
    """Live getDevSta ``outlet`` block: on/off (invariant 28), psmode and power monitoring."""
    out: dict[str, str] = {}
    blk = as_dict(outlet)
    for key, val in blk.items():
        if str(key).startswith("O") and str(key)[1:].isdigit():
            n = int(str(key)[1:])
            out[f"outlet_{n}"] = "ON" if is_on(first(as_dict(val), "mOnOff", "on")) else "OFF"
    if "psmode" in blk:
        out["outlet_mode"] = "Smart" if is_on(blk.get("psmode")) else "Standalone"
    if "vRms" in blk:
        out["pm_voltage"] = str(blk["vRms"])
    if "wattP" in blk:
        out["pm_power"] = str(blk["wattP"])
    if "energy" in blk:
        with contextlib.suppress(ValueError, TypeError):
            out["pm_energy"] = f"{float(blk['energy']) / 1000.0:.3f}"   # Wh -> kWh (v3.19.283)
    if "aRms" in blk:
        with contextlib.suppress(ValueError, TypeError):
            out["pm_current"] = f"{float(blk['aRms']) / 100.0:.2f}"     # centi-amps (v3.19.258)
    return out


def _decode_periods(tp: object) -> list[JsonDict]:
    out: list[JsonDict] = []
    if not isinstance(tp, list):
        return out
    for p in tp:
        if not isinstance(p, dict) or not p.get("enabled"):
            continue
        out.append({"days": weekmask_to_days(p.get("weekmask", 127)),
                    "start": sec_to_hhmm(p.get("startTime", 0)),
                    "end": sec_to_hhmm(p.get("endTime", 0))})
    return out


def decode_config(block: object, unit: TempUnit = TempUnit.CELSIUS) -> dict[str, str]:
    """An ``outlet``/``ps5``/``ps10`` config block -> per-outlet mode entity states.

    Never publishes ``outlet_{n}`` on/off: only the live ``on`` is authoritative (v3.19.298).
    """
    out: dict[str, str] = {}
    blk = as_dict(block)
    if "led" in blk:
        out["indicator_light"] = "OFF" if is_on(blk.get("led")) else "ON"     # inverted
    if "psmode" in blk:
        out["outlet_mode"] = "Smart" if is_on(blk.get("psmode")) else "Standalone"
    for ok, o in blk.items():
        if not (str(ok).startswith("O") and str(ok)[1:].isdigit()) or not isinstance(o, dict):
            continue
        base = f"outlet_{int(str(ok)[1:])}"
        mt = o.get("modeType")
        label = mode_label(mt, o.get("devType"))
        if label is not None:
            out[f"{base}_mode"] = label
        if label == SUBSTRATE_HEATING:
            heat = as_dict(o.get("heatingSoil"))
            for key, fld in (("target", "heat_target"), ("trigger", "heat_trigger")):
                shown = c_to_disp(heat.get(key), unit)
                if shown is not None:
                    out[f"{base}_{fld}"] = str(shown)
        elif label == AUTO_REFILL:
            with contextlib.suppress(ValueError, TypeError):
                out[f"{base}_refill_max"] = str(int(as_dict(o.get("addWater"))["time"]) // 60)
        for key, table, fld in (("tempAdd", TEMP_DEVICE, "temp_device"),
                                ("humiAdd", HUMI_DEVICE, "humidity_device"),
                                ("co2Add", CO2_DEVICE, "co2_device")):
            v = o.get(key)
            if _hashable(v) and v in table:
                out[f"{base}_{fld}"] = table[v]
        ct = o.get("cycleTime")
        if isinstance(ct, dict):
            if "startTime" in ct:
                out[f"{base}_cycle_start"] = sec_to_hhmm(ct["startTime"])
            if "openDur" in ct:
                out[f"{base}_cycle_run"] = str(int(ct["openDur"]) // 60)
            if "closeDur" in ct:
                out[f"{base}_cycle_off"] = str(int(ct["closeDur"]) // 60)
            if "times" in ct:
                out[f"{base}_cycle_times"] = str(int(ct["times"]))
        tp = o.get("timePeriod")
        if isinstance(tp, list):
            out[f"{base}_ts_schedule"] = json.dumps(_decode_periods(tp))
            if tp and isinstance(tp[0], dict):
                t0 = tp[0]
                if "startTime" in t0:
                    out[f"{base}_ts_start"] = sec_to_hhmm(t0["startTime"])
                if "endTime" in t0:
                    out[f"{base}_ts_stop"] = sec_to_hhmm(t0["endTime"])
                if "weekmask" in t0:
                    out[f"{base}_ts_type"] = "Daily" if int(t0["weekmask"]) == 127 else "Custom"
    return out


def _hashable(v: object) -> bool:
    try:
        hash(v)
    except TypeError:
        return False
    return True


# ── Encoding ────────────────────────────────────────────────────────────────


def key_path(route_block: str, n: int) -> list[str]:
    """``["outlet","O{n}"]`` standalone, ``["device", ps5|ps10, "O{n}"]`` panel-hosted."""
    ok = f"O{n}"
    return ["outlet", ok] if route_block == "outlet" else ["device", route_block, ok]


def complete(stored: JsonDict) -> JsonDict:
    """A complete outlet object: the stored object over the completion keys (invariant 17)."""
    obj = copy.deepcopy(_COMPLETION)
    obj.update(copy.deepcopy(stored))
    obj.pop("on", None)
    return obj


def apply_power(stored: JsonDict, value: str) -> JsonDict:
    """On/off forces Manual so a scheduled outlet obeys the toggle (v3.19.x).

    Sends the stored object as the device reported it, with ``modeType 0`` and the new
    ``mOnOff``: every key it had, and none it did not (audit C15). The completion keys of
    invariant 17 belong to the config modes; Manual needs none, and padding a Manual object with
    them would write a schedule and cycle the device never had.
    """
    obj = copy.deepcopy(stored)
    obj.pop("on", None)
    obj["modeType"] = 0
    if obj.get("devType") in (FAN_DEV_TYPE, 13, 14):
        obj["devType"] = 0              # "General device", as the app leaves these types
    obj["mOnOff"] = 1 if str(value).upper() in ("ON", "1", "TRUE") else 0
    return obj


def heating_ok(obj: JsonDict) -> bool:
    """The app only accepts a heating target above the trigger."""
    heat = as_dict(obj.get("heatingSoil"))
    try:
        return float(heat["target"]) > float(heat["trigger"])
    except (KeyError, ValueError, TypeError):
        return False


def apply_subfield(obj: JsonDict, sub: str, value: object,
                   unit: TempUnit = TempUnit.CELSIUS) -> bool:
    """One outlet config subfield into ``obj``; temperatures are in the display ``unit``.

    Returns False for an unknown subfield or a bad value.
    """
    try:
        if sub in ("heat_target", "heat_trigger"):
            shown = number(value)
            if not abs_bound(HEAT_MIN_F, unit) <= shown <= abs_bound(HEAT_MAX_F, unit):
                return False
            heat = {**_HEAT_DEFAULT, **as_dict(obj.get("heatingSoil"))}
            heat[sub.removeprefix("heat_")] = round(disp_to_c(shown, unit), 4)
            obj["heatingSoil"] = heat
            return True
        if sub == "refill_max":
            mins = int(number(value))
            if not REFILL_MIN <= mins <= REFILL_MAX:
                return False
            obj["addWater"] = {**as_dict(obj.get("addWater")), "time": mins * 60}
            return True
        if sub == "dev_type":
            obj["devType"] = int(float(str(value)))
            return True
        for name, table, key in (("temp_device", TEMP_DEVICE_TO, "tempAdd"),
                                 ("humidity_device", HUMI_DEVICE_TO, "humiAdd"),
                                 ("co2_device", CO2_DEVICE_TO, "co2Add")):
            if sub == name:
                v = table.get(str(value))
                if v is None:
                    return False
                obj[key] = v
                # An S-Station keeps the device type next to the direction.
                pair = {"tempAdd": (6, 7), "humiAdd": (4, 5), "co2Add": (8, 9)}[key]
                if obj.get("devType") in pair:
                    obj["devType"] = pair[v - 1]
                return True
        if sub in ("cycle_start", "cycle_run", "cycle_off", "cycle_times"):
            ct = obj.setdefault("cycleTime", copy.deepcopy(_COMPLETION["cycleTime"]))
            ct.setdefault("weekmask", 127)
            if sub == "cycle_start":
                ct["startTime"] = hhmm_to_seconds(value)
            elif sub == "cycle_run":
                ct["openDur"] = max(0, int(float(str(value)))) * 60
            elif sub == "cycle_off":
                ct["closeDur"] = max(0, int(float(str(value)))) * 60
            else:
                ct["times"] = max(1, min(100, int(float(str(value)))))
            return True
        if sub in ("ts_start", "ts_stop", "ts_type"):
            tp = obj.setdefault("timePeriod", [])
            if not tp or not isinstance(tp[0], dict):
                tp.insert(0, {"enabled": 1, "weekmask": 127})
            tp0 = tp[0]
            tp0["enabled"] = 1
            tp0.setdefault("weekmask", 127)
            if sub == "ts_start":
                tp0["startTime"] = hhmm_to_seconds(value)
            elif sub == "ts_stop":
                tp0["endTime"] = hhmm_to_seconds(value)
            elif str(value) == "Daily":
                tp0["weekmask"] = 127                # Custom keeps the existing mask
            return True
    except (ValueError, TypeError, OverflowError):
        return False
    return False


def apply_mode(stored: JsonDict, mode: str, station: bool = False) -> JsonDict | None:
    """Mode change on a complete object; forces ``mOnOff 0`` (invariant 18). None: unknown mode.

    ``station``: an S-Station outlet, whose ``devType`` goes with the mode as in the app (its block
    may lack the key until the app first saved one). The AC5/AC10 have none.
    """
    name = str(mode)
    mt = MODE_TO_TYPE.get(name)
    if mt is None:
        mt = FAN_MODE_TO_TYPE.get(name)
        if mt is None or not station:
            return None                 # a fan exists on the S-Station only
    obj = complete(stored)
    obj["modeType"] = mt
    obj["mOnOff"] = 0
    if name in FAN_MODE_TO_TYPE:
        obj["tempAdd"] = obj["humiAdd"] = 2
    elif name == SUBSTRATE_HEATING:
        obj["tempAdd"] = 1
        if not heating_ok(obj):
            obj["heatingSoil"] = dict(_HEAT_DEFAULT)
    if station:
        obj["devType"] = _dev_type(name, obj)
    return obj


def build_schedule(stored: JsonDict, periods: list[Any]) -> JsonDict:
    """Time Slot schedule: fixed 12-slot array, mode Time Slot.

    Built on the complete object like every other config-mode write (invariant 17, audit C3):
    a Time Slot object without ``cycleTime`` & co. makes the firmware fall back to Manual.
    """
    obj = complete(stored)
    tp: list[JsonDict] = []
    for p in periods[:TIME_SLOTS]:
        if not isinstance(p, dict):
            continue
        tp.append({"enabled": 1, "weekmask": days_to_weekmask(p.get("days")),
                   "startTime": hhmm_to_seconds(p.get("start", "00:00")),
                   "endTime": hhmm_to_seconds(p.get("end", "00:00"))})
    while len(tp) < TIME_SLOTS:
        tp.append({"enabled": 0, "weekmask": 127})
    obj["timePeriod"] = tp
    obj["modeType"] = 1
    return obj


def build_config(stored: JsonDict, mode: str, config: dict[str, Any],
                 unit: TempUnit = TempUnit.CELSIUS, station: bool = False) -> JsonDict | None:
    """Mode plus its config fields in one complete object."""
    obj = apply_mode(stored, mode, station)
    if obj is None:
        return None
    for sub, val in config.items():
        apply_subfield(obj, str(sub), val, unit)
    return obj
