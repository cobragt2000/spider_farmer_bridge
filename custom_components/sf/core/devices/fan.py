"""Circulation fan ``["device","fan"]`` and blower ``["device","blower"]``: decode and encode.

Decode: original (mode tables), 738-822 (``_decode_blower``,
``_decode_fan``) and the fan part of ``normalize_config_response``.
Encode: (``_cmd_fan``, ``_cmd_fan_config``, ``_apply_fan_subfield``).
"""
from __future__ import annotations

import json
from collections.abc import Mapping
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

FAN_MODULES = ("fan", "blower")

MODE_FROM_TYPE: dict[Any, str] = {
    None: "Manual", 0: "Manual", 1: "Schedule", 2: "Cycle",
    3: "Environment: Temp only", 4: "Environment: Humi only",
    7: "Environment: Prioritize Temp", 8: "Environment: Prioritize Humi",
    13: "Environment: Temp & Humi",
}
SIMPLE_MODE_FROM_TYPE: dict[Any, str] = {
    None: "Manual", 0: "Manual", 1: "Time Slot", 2: "Cycle",
    3: "Environment", 4: "Environment", 7: "Environment", 8: "Environment", 13: "Environment",
}
RUN_MODE_FROM_TYPE = {7: "Prioritize Temperature", 8: "Prioritize Humidity", 3: "Temperature Only",
                      4: "Humidity Only", 13: "Temperature & Humidity"}

# Encoding tables.
PRESET_TO_TYPE = {
    "Manual": 0, "Schedule": 1, "Cycle": 2,
    "Environment: Prioritize temperature": 7, "Environment: Prioritize humidity": 8,
    "Environment: Temperature only": 3, "Environment: Humidity only": 4,
    "Environment: Temperature & humidity": 13,
}
ENV_SUBMODE_TO_TYPE = {
    "Prioritize Temperature": 7, "Prioritize Humidity": 8, "Temperature Only": 3,
    "Humidity Only": 4, "Temperature & Humidity": 13,
    # pre-v3.19.343 lower-case aliases
    "Prioritize temperature": 7, "Prioritize humidity": 8, "Temperature only": 3,
    "Humidity only": 4, "Temperature & humidity": 13,
}
SIMPLE_MODE_TO_TYPE = {"Manual": 0, "Time Slot": 1, "Cycle": 2, "Environment": 7}
ENV_MODE_TYPES = (3, 4, 7, 8, 13)
CONFIG_SUBFIELDS = frozenset({
    "mode", "preset_mode", "env_submode", "schedule_start", "schedule_end", "schedule_speed",
    "standby_speed", "cycle_start", "cycle_run", "cycle_off", "cycle_run_minutes",
    "cycle_off_minutes", "cycle_times", "oscillation_level", "natural_wind", "close_co2",
    "apply_bundle",
})


def speed_max(module: str) -> int:
    """Blower speed is 1-100 %, the circulation fan has 10 gears."""
    return 100 if module == "blower" else 10


def default_on_level(module: str) -> int:
    """Level used when turning on with no remembered level."""
    return 50 if module == "blower" else 5


def _mode_label(table: Mapping[Any, str], mt: Any, default: str = "Manual") -> str:
    try:
        return table.get(mt, default)
    except TypeError:          # unhashable garbage
        return default


def _schedule_states(prefix: str, val: Any, out: dict[str, str]) -> None:
    tp = val("timePeriod")
    if isinstance(tp, list) and tp and isinstance(tp[0], dict):
        out[f"{prefix}_schedule_start"] = sec_to_hhmm(tp[0].get("startTime", 0))
        out[f"{prefix}_schedule_stop"] = sec_to_hhmm(tp[0].get("endTime", 0))
    ct = val("cycleTime")
    if isinstance(ct, dict) and ct:
        out[f"{prefix}_cycle_start"] = sec_to_hhmm(ct.get("startTime", 0))
        out[f"{prefix}_cycle_run"] = sec_to_hhmmss(ct.get("openDur", 0))
        out[f"{prefix}_cycle_off"] = sec_to_hhmmss(ct.get("closeDur", 0))
        out[f"{prefix}_cycle_times"] = str(int(ct.get("times", 1) or 1))


def _mode_states(prefix: str, mt: Any, out: dict[str, str]) -> None:
    if mt is None:
        return
    out[f"{prefix}_mode_set"] = SIMPLE_MODE_FROM_TYPE.get(int(mt), "Manual")
    if int(mt) in RUN_MODE_FROM_TYPE:
        out[f"{prefix}_run_mode"] = RUN_MODE_FROM_TYPE[int(mt)]


def decode_blower(block: object, cache: object) -> dict[str, str]:
    """Live blower frame."""
    out: dict[str, str] = {}
    blk = as_dict(block)
    if not blk:
        return out
    cch = as_dict(cache)
    on = is_on(first(blk, "mOnOff", "on"))
    level = first(blk, "mLevel", "level")
    pct = level if on else 0
    out["blower"] = json.dumps({"state": "ON" if on else "OFF", "percentage": pct})
    out["blower_speed"] = str(pct)
    out["blower_mode"] = _mode_label(MODE_FROM_TYPE, blk.get("modeType"))

    def val(key: str) -> Any:
        return blk.get(key, cch.get(key))

    _mode_states("blower", val("modeType"), out)
    ms = val("maxSpeed")
    if ms is not None:
        out["blower_running_speed"] = str(int(ms or 0))
    mn = val("minSpeed")
    if mn is not None:
        out["blower_standby_speed"] = str(int(mn or 0))
    # Always a definite ON/OFF so the switch renders as a toggle (default OFF).
    out["blower_close_co2"] = "ON" if is_on(val("closeCO2")) else "OFF"
    _schedule_states("blower", val, out)
    return out


def decode_fan(block: object, cache: object) -> dict[str, str]:
    """Live circulation-fan frame."""
    out: dict[str, str] = {}
    blk = as_dict(block)
    if not blk:
        return out
    cch = as_dict(cache)
    on = is_on(first(blk, "mOnOff", "on"))
    level = first(blk, "mLevel", "level")
    shake_raw = blk.get("shakeLevel", cch.get("shakeLevel"))
    natural_raw = blk.get("natural", cch.get("natural"))
    shake = int(shake_raw or 0)
    natural = int(natural_raw or 0)
    gear = max(0, min(10, int(level or 0))) if on else 0
    out["fan"] = json.dumps({"state": "ON" if on else "OFF", "percentage": gear,
                             "oscillating": shake > 0, "natural_wind": natural > 0})
    out["fan_gear"] = str(gear)
    out["fan_mode"] = _mode_label(MODE_FROM_TYPE, blk.get("modeType"))
    if shake_raw is not None:
        out["fan_oscillation"] = str(shake)
    out["fan_natural_wind"] = "ON" if is_on(natural) else "OFF"

    def val(key: str) -> Any:
        return blk.get(key, cch.get(key))

    _mode_states("fan", val("modeType"), out)
    ms = val("maxSpeed")
    if ms is not None:
        out["fan_schedule_gear"] = str(int(ms or 0))
    mn = val("minSpeed")
    if mn is not None:
        out["fan_standby_speed"] = str(int(mn or 0))
    _schedule_states("fan", val, out)
    return out


def decode_config(module: str, block: object) -> dict[str, str]:
    """getConfigField/getConfigFile fan or blower block: mode, run mode, oscillation, natural wind.

    Deliberately no on/off/level: the live frames own those.
    """
    out: dict[str, str] = {}
    blk = as_dict(block)
    if not blk:
        return out
    if "modeType" in blk:
        mt = blk.get("modeType")
        out[f"{module}_mode"] = _mode_label(MODE_FROM_TYPE, mt)
        _mode_states(module, mt, out)
    if module == "fan":
        if "shakeLevel" in blk:
            out["fan_oscillation"] = str(int(blk.get("shakeLevel") or 0))
        if "natural" in blk:
            out["fan_natural_wind"] = "ON" if int(blk.get("natural") or 0) else "OFF"
    return out


# ── Encoding ────────────────────────────────────────────────────────────────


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


def apply_subfield(block: JsonDict, subfield: str, value: object, max_speed: int) -> None:
    """One fan/blower setting into ``block``. Raises on bad numbers;
    unknown subfields and unknown enum labels are ignored."""
    if subfield == "mode":
        if value == "Environment":
            cur = int(block.get("modeType", 0) or 0)
            block["modeType"] = cur if cur in ENV_MODE_TYPES else 7
        else:
            block["modeType"] = SIMPLE_MODE_TO_TYPE.get(str(value), 0)
    elif subfield == "preset_mode":
        mt = PRESET_TO_TYPE.get(str(value))
        if mt is not None:
            block["modeType"] = mt
    elif subfield == "env_submode":
        mt = ENV_SUBMODE_TO_TYPE.get(str(value))
        if mt is not None:
            block["modeType"] = mt
    elif subfield == "schedule_start":
        _tp0(block)["startTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_end":
        _tp0(block)["endTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_speed":
        # "Automatic" (maxSpeed 0) must not zero mLevel (invariant 32, v3.19.141).
        s = str(value).strip().lower()
        if s in ("automatic", "auto"):
            v = 0
        else:
            n = int(float(str(value)))
            v = 0 if n <= 0 else max(1, min(max_speed, n))
        block["maxSpeed"] = v
        if v > 0:
            block["mLevel"] = v
    elif subfield == "standby_speed":
        block["minSpeed"] = max(0, min(max_speed, int(float(str(value)))))
    elif subfield == "cycle_start":
        _cycle(block)["startTime"] = hhmm_to_seconds(value)
    elif subfield == "cycle_run":
        _cycle(block)["openDur"] = hms_to_seconds(value)
    elif subfield == "cycle_off":
        _cycle(block)["closeDur"] = hms_to_seconds(value)
    elif subfield == "cycle_run_minutes":
        _cycle(block)["openDur"] = max(0, int(float(str(value)))) * 60
    elif subfield == "cycle_off_minutes":
        _cycle(block)["closeDur"] = max(0, int(float(str(value)))) * 60
    elif subfield == "cycle_times":
        _cycle(block)["times"] = max(1, min(100, int(float(str(value)))))
    elif subfield == "oscillation_level":
        block["shakeLevel"] = max(0, min(10, int(float(str(value)))))
    elif subfield == "natural_wind":
        block["natural"] = onoff(value)
    elif subfield == "close_co2":
        block["closeCO2"] = onoff(value)


def apply_config(block: JsonDict, module: str, subfield: str, value: str) -> None:
    """Config subfield or ``apply_bundle`` into ``block``; keeps timePeriod[0] enabled (v3.19.13x)."""
    mx = speed_max(module)
    if subfield == "apply_bundle":
        payload = json.loads(value)
        if not isinstance(payload, dict):
            raise ValueError("apply_bundle payload is not an object")
        for k, v in payload.items():
            apply_subfield(block, str(k), v, mx)
    else:
        apply_subfield(block, subfield, value, mx)
    tp = block.get("timePeriod")
    if isinstance(tp, list) and tp and isinstance(tp[0], dict):
        tp[0].setdefault("enabled", 1)
        tp[0].setdefault("weekmask", 127)


def apply_power(block: JsonDict, module: str, value: str, last_level: int | None) -> None:
    """Bare on/off: keep ``mLevel``; turning on at level 0 restores the last level."""
    on = onoff(value)
    block["mOnOff"] = on
    if on == 1 and int(first(block, "level", "mLevel", default=0) or 0) == 0:
        block["mLevel"] = int(last_level if last_level is not None else default_on_level(module))


def apply_percentage(block: JsonDict, module: str, value: str) -> None:
    """Speed > 0 also turns the fan on (invariant 32, v3.19.330). Raises ValueError on garbage."""
    level = max(1, min(speed_max(module), int(value)))
    block["mLevel"] = level
    block["mOnOff"] = 1
