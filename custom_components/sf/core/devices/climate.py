"""Climate accessories ``["device","heater"|"humidifier"|"dehumidifier"]``: decode and encode.

Decode: original (``_decode_climate_config``), 710-853 (live decoders) and the
climate part of ``normalize_config_response``. Encode: command_handler.py. Two original rules matter here:

- On/off is owned by the op log (invariant 29); the live ``level`` is only trusted for
  heater/humidifier with an Automatic gear (v3.19.347).
- The dehumidifier's live ``level`` pulses with the compressor (invariant 30); its ``mLevel``
  (manual level) and config ``level`` (humidity-mode gear) are different settings.
"""
from __future__ import annotations

import json
from typing import Any

from .common import (
    JsonDict,
    as_dict,
    first,
    hhmm_to_seconds,
    hms_to_seconds,
    is_on,
    onoff,
    sec_to_hhmm,
    sec_to_hhmmss,
)

CLIMATE_MODULES = ("heater", "humidifier", "dehumidifier")

MODE_FROM_TYPE: dict[Any, str] = {None: "Manual", 1: "Time/Cycle", 4: "Environment"}
MODE_SET_FROM_TYPE = {0: "Manual", 1: "Time Slot", 2: "Cycle", 3: "Temperature", 4: "Humidity"}
MODE_TO_TYPE = {"Manual": 0, "Time Slot": 1, "Cycle": 2, "Temperature": 3, "Humidity": 4}
LEVEL_RANGE = {"heater": (1, 10), "humidifier": (1, 4), "dehumidifier": (0, 1)}
GEAR_CAP = {"heater": 10, "humidifier": 4, "dehumidifier": 1}
# Baseline routed only these; ``auto_gear`` and ``onoff`` were missing, so
# the Heater/Humidifier Gear selects did nothing. Both are routed here.
CONFIG_SUBFIELDS = frozenset({
    "mode", "gear", "wind", "level", "onoff", "auto_gear", "schedule_start", "schedule_end",
    "cycle_start", "cycle_run", "cycle_off", "cycle_times", "apply_bundle",
})
LOW_HIGH = {0: "Low", 1: "High"}


def _label(table: dict[Any, str], key: Any, default: str) -> str:
    try:
        return table.get(key, default)
    except TypeError:
        return default


def _alarm(block: JsonDict) -> bool:
    try:
        return bool(int(block.get("alarm", 0) or 0))
    except (ValueError, TypeError):
        return False


def live_on(mod: JsonDict) -> bool:
    """Running state: output ``level`` first, then ``mOnOff``/``on`` (v3.19.145)."""
    if "level" in mod:
        return int(mod.get("level") or 0) > 0
    if "mOnOff" in mod:
        return is_on(mod.get("mOnOff"))
    if "on" in mod:
        return is_on(mod.get("on"))
    return False


def decode_live(module: str, block: object, gear: str | None) -> dict[str, str]:
    """Live heater/humidifier/dehumidifier frame. ``gear`` is the last decoded ``{module}_gear``."""
    out: dict[str, str] = {}
    mod = as_dict(block)
    if not mod:
        return out
    if module == "dehumidifier":
        if "mLevel" in mod:
            out["dehumidifier_level"] = LOW_HIGH.get(int(mod.get("mLevel") or 0), "Low")
        if mod.get("modeType") is not None:
            out["dehumidifier_mode"] = _label(MODE_FROM_TYPE, mod.get("modeType"), "Manual")
        out["dehumidifier_tank"] = "Full" if _alarm(mod) else "Empty"
        return out
    running = live_on(mod)
    level = int(first(mod, "mLevel", "level") or 0)
    out[f"{module}_level"] = str(level) if running else "0"
    if not gear or gear == "Automatic":
        out[f"{module}_active"] = "ON" if running else "OFF"
    out[f"{module}_mode"] = _label(MODE_FROM_TYPE, mod.get("modeType"), "Manual")
    if module == "humidifier":
        out["humidifier_water"] = "Empty" if _alarm(mod) else "Full"
    else:
        out["heater_status"] = "Alarm" if _alarm(mod) else "OK"
    return out


def decode_schedule(module: str, block: object, cache: object) -> dict[str, str]:
    """mode_set / schedule / cycle from a live frame with the merged view as fallback (NO:341)."""
    out: dict[str, str] = {}
    mod = as_dict(block)
    cch = as_dict(cache)

    def val(key: str) -> Any:
        v = mod.get(key)
        return v if v is not None else cch.get(key)

    mt = val("modeType")
    if mt is not None:
        out[f"{module}_mode_set"] = MODE_SET_FROM_TYPE.get(int(mt), "Manual")
    tp = val("timePeriod")
    if isinstance(tp, list) and tp and isinstance(tp[0], dict):
        out[f"{module}_schedule_start"] = sec_to_hhmm(tp[0].get("startTime", 0))
        out[f"{module}_schedule_stop"] = sec_to_hhmm(tp[0].get("endTime", 0))
    ct = val("cycleTime")
    if isinstance(ct, dict) and ct:
        out[f"{module}_cycle_start"] = sec_to_hhmm(ct.get("startTime", 0))
        out[f"{module}_cycle_run"] = sec_to_hhmmss(ct.get("openDur", 0))
        out[f"{module}_cycle_off"] = sec_to_hhmmss(ct.get("closeDur", 0))
        out[f"{module}_cycle_times"] = str(int(ct.get("times", 1) or 1))
    return out


def decode_config(module: str, block: object) -> dict[str, str]:
    """Config block: mode, mode_set, auto gear, cfg_on.

    Only when the block carries ``modeType``. On/off is not published here (op log owns it).
    """
    out: dict[str, str] = {}
    blk = as_dict(block)
    if not blk or "modeType" not in blk:
        return out
    mt = blk.get("modeType")
    out[f"{module}_mode"] = _label(MODE_FROM_TYPE, mt, "Manual")
    if mt is not None:
        out[f"{module}_mode_set"] = MODE_SET_FROM_TYPE.get(int(mt), "Manual")
    if module == "dehumidifier":
        if "level" in blk:
            out["dehumidifier_gear"] = LOW_HIGH.get(int(blk.get("level") or 0), "Low")
        src = blk.get("level") if blk.get("modeType") == 4 else blk.get("mLevel")
        if src is not None:
            out["dehumidifier_level"] = LOW_HIGH.get(int(src or 0), "Low")
    elif "level" in blk:
        g = int(blk.get("level") or 0)
        out[f"{module}_gear"] = "Automatic" if g == 0 else str(g)
    if "mOnOff" in blk:
        out[f"{module}_cfg_on"] = "ON" if int(blk.get("mOnOff") or 0) else "OFF"
    return out


# ── Encoding ────────────────────────────────────────────────────────────────


def level_value(module: str, value: object) -> int | None:
    """Manual level clamped to the module range; dehumidifier accepts Low/High."""
    sv = str(value).strip().lower()
    if module == "dehumidifier" and sv in ("low", "high"):
        level = 0 if sv == "low" else 1
    else:
        try:
            level = int(float(str(value)))
        except (ValueError, TypeError):
            return None
    lo, hi = LEVEL_RANGE[module]
    return max(lo, min(hi, level))


def gear_value(module: str, value: object) -> int:
    """Auto gear: heater/humidifier 0 = Automatic, 1..N fixed; dehumidifier Low 0 / High 1."""
    s = str(value).strip().lower()
    if s in ("automatic", "auto", "low"):
        return 0
    if s == "high":
        return 1
    return max(0, min(GEAR_CAP[module], int(float(s))))


def _cycle(block: JsonDict) -> JsonDict:
    ct = block.setdefault("cycleTime", {"weekmask": 127})
    if not isinstance(ct, dict):
        ct = {"weekmask": 127}
        block["cycleTime"] = ct
    return ct


def _tp0(block: JsonDict) -> JsonDict:
    tp = block.setdefault("timePeriod", [{}])
    if not tp:
        tp.append({})
    head = tp[0]
    if not isinstance(head, dict):
        head = {}
        tp[0] = head
    return head


def apply_subfield(block: JsonDict, module: str, subfield: str, value: object) -> None:
    """One climate setting into ``block``. Raises on bad numbers."""
    if subfield == "mode":
        block["modeType"] = MODE_TO_TYPE.get(str(value), 0)
    elif subfield == "onoff":
        block["mOnOff"] = onoff(value)
    elif subfield in ("gear", "wind", "level"):
        lv = level_value(module, value)
        if lv is not None:
            block["mLevel"] = lv
    elif subfield == "schedule_start":
        _tp0(block)["startTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_end":
        _tp0(block)["endTime"] = hhmm_to_seconds(value)
    elif subfield == "cycle_start":
        _cycle(block)["startTime"] = hhmm_to_seconds(value)
    elif subfield == "cycle_run":
        _cycle(block)["openDur"] = hms_to_seconds(value)
    elif subfield == "cycle_off":
        _cycle(block)["closeDur"] = hms_to_seconds(value)
    elif subfield == "cycle_times":
        _cycle(block)["times"] = max(1, min(100, int(float(str(value)))))


def apply_config(block: JsonDict, module: str, subfield: str, value: str) -> None:
    """Config write on the stored block.

    ``block`` must be the stored config block without the live ``on``/``level`` echoes. The auto
    gear goes into ``level`` (invariant 16 exception, v3.19.138); for the dehumidifier ``level``
    follows ``mLevel`` (v3.19.419). Raises ValueError/TypeError on bad input.
    """
    stored_mlevel = block.get("mLevel")
    gear: int | None = None
    if subfield == "apply_bundle":
        payload = json.loads(value)
        if not isinstance(payload, dict):
            raise ValueError("apply_bundle payload is not an object")
        for k, v in payload.items():
            if str(k) == "auto_gear":
                gear = gear_value(module, v)
            else:
                apply_subfield(block, module, str(k), v)
    elif subfield == "auto_gear":
        gear = gear_value(module, value)
    else:
        apply_subfield(block, module, subfield, value)
    tp = block.get("timePeriod")
    if isinstance(tp, list) and tp and isinstance(tp[0], dict):
        tp[0].setdefault("enabled", 1)
        tp[0].setdefault("weekmask", 127)
    if gear is not None:
        block["level"] = gear
        # mLevel stays the real manual setpoint, not the gear echo (0 is Low on a dehumidifier).
        block["mLevel"] = max(LEVEL_RANGE[module][0],
                              int(1 if stored_mlevel is None else stored_mlevel))
    elif module == "dehumidifier" and "mLevel" in block:
        block["level"] = int(block["mLevel"])


def apply_power(block: JsonDict, module: str, value: str, last_level: int | None) -> None:
    """Bare on/off on the stored block.

    The level written is the stored ``mLevel`` (a power toggle keeps it, invariant 31); heater and
    humidifier treat level 0 as off, so turning on at 0 uses the last running level.
    """
    on = onoff(value)
    level = int(block.get("mLevel") or 0)
    if module != "dehumidifier" and on and level == 0:
        level = int(last_level or 1)
    block["mOnOff"] = on
    block["mLevel"] = level
    block.setdefault("timePeriod", [{"weekmask": 127}])
