"""Panel lights ``["device","light"|"light2"]``: decode and encode.

Decode: original ``_decode_light``. Encode:
(``_cmd_light``, ``_cmd_light_config``, ``_apply_light_subfield``, ``_sync_light_periods``,
``_floor_ppfd_light``). Encoders work in place on a block the caller already deep-copied from the
store; they never fall back to factory defaults.
"""
from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

from ..api import TempUnit
from .common import (
    JsonDict,
    as_dict,
    first,
    hhmm_to_seconds,
    is_on,
    light_pct,
    sec_to_hhmm,
)
from .units import abs_bound, c_to_disp, disp_to_c

LIGHT_MODULES = ("light", "light2")
MODE_FROM_TYPE = {0: "Manual", 1: "Time Slot", 12: "PPFD"}
# Light Mode select label -> modeType; "PPFD - Plan" / "Planting Plan" are mode 1 relabelled while a
# plan runs (v3.19.278).
MODE_TO_TYPE = {"Manual": 0, "Time Slot": 1, "PPFD": 12, "PPFD - Plan": 1, "Planting Plan": 1}
# Direct light control "effect" -> modeType.
EFFECT_TO_TYPE = {"Manual": 0, "Schedule": 1, "Time Slot": 1, "PPFD - Plan": 1,
                  "Planting Plan": 1, "PPFD": 12, "Modus: Manual / Timer": 0}
CONFIG_SUBFIELDS = frozenset({
    "mode", "dim_threshold", "off_threshold", "schedule_brightness", "schedule_start",
    "schedule_end", "fade_minutes", "ppfd_target", "ppfd_start", "ppfd_end", "ppfd_fade_minutes",
    "ppfd_min", "ppfd_max", "apply_bundle",
})
# Labels the card uses to switch a light into / out of a plan; never routed into the plan
# (invariant 24, v3.19.318/319).
PLAN_MODE_ACTIVATIONS = frozenset({"Manual", "PPFD - Plan", "Planting Plan"})

PPFD_TARGET_MIN = 20        # µmol (invariant 22)
PPFD_LIMITS = frozenset({"ppfd_min", "ppfd_max"})      # the dimming range of the PPFD mode
PPFD_DIM_MIN = 11           # %
PPFD_DIM_MAX_DEFAULT = 100  # %
THRESHOLD_FLOOR_F = 59      # below the valid 59-122 °F range means "off"


def topic_num(module: str) -> int:
    return 1 if module == "light" else 2


def _threshold(c: object, unit: TempUnit) -> str:
    v = c_to_disp(c, unit)
    return str(v) if v is not None and v >= abs_bound(THRESHOLD_FLOOR_F, unit) else "0"


def decode(num: int, block: object, cache: object, plan_active: bool,
           unit: TempUnit) -> dict[str, str]:
    """Live light frame -> states. Config-only fields fall back to ``cache`` (the merged view)."""
    out: dict[str, str] = {}
    blk = as_dict(block)
    cch = as_dict(cache)
    if not blk and not cch:
        return out
    base = f"light_{num}"
    if blk:
        on = is_on(first(blk, "mOnOff", "on"))
        level = first(blk, "mLevel", "level")
        out[base] = json.dumps({"state": "ON" if on else "OFF", "brightness": level})
        out[f"{base}_brightness"] = str(level if on else 0)

    def val(key: str) -> Any:
        return blk.get(key, cch.get(key))

    mt = val("modeType")
    if mt is not None:
        try:
            out[f"{base}_mode"] = MODE_FROM_TYPE.get(int(mt), f"Mode {mt}")
        except (TypeError, ValueError):
            out[f"{base}_mode"] = f"Mode {mt}"
    # While a plan runs the schedule fields come from the running stage (invariant 25, v3.19.317).
    if plan_active:
        return out
    dark = val("darkTemp")
    if dark is not None:
        out[f"{base}_go_dark"] = _threshold(dark, unit)
    off = val("offTemp")
    if off is not None:
        out[f"{base}_turn_off"] = _threshold(off, unit)
    tp = val("timePeriod")
    if isinstance(tp, list) and tp and isinstance(tp[0], dict):
        t0 = tp[0]
        out[f"{base}_schedule_start"] = sec_to_hhmm(t0.get("startTime", 0))
        out[f"{base}_schedule_stop"] = sec_to_hhmm(t0.get("endTime", 0))
        out[f"{base}_schedule_brightness"] = str(int(t0.get("brightness", 0) or 0))
        out[f"{base}_fade"] = str(int(t0.get("fadeTime", 0) or 0) // 60)
    pp = val("ppfdPeriod")
    if isinstance(pp, list) and pp and isinstance(pp[0], dict):
        p0 = pp[0]
        out[f"{base}_ppfd_target"] = str(int(p0.get("brightness", 0) or 0))
        out[f"{base}_ppfd_start"] = sec_to_hhmm(p0.get("startTime", 0))
        out[f"{base}_ppfd_stop"] = sec_to_hhmm(p0.get("endTime", 0))
        out[f"{base}_ppfd_fade"] = str(int(p0.get("fadeTime", 0) or 0) // 60)
    pmin = val("ppfdMinBrightness")
    if pmin is not None:
        out[f"{base}_ppfd_min"] = str(int(pmin or 0))
    pmax = val("ppfdMaxBrightness")
    if pmax is not None:
        out[f"{base}_ppfd_max"] = str(int(pmax or 0))
    return out


# ── Encoding ────────────────────────────────────────────────────────────────


def strip_live(block: JsonDict) -> JsonDict:
    """Remove the live ``on``/``level`` echoes (invariant 16)."""
    block.pop("on", None)
    block.pop("level", None)
    return block


def _period0(block: JsonDict, key: str) -> JsonDict:
    periods = block.setdefault(key, [{}])
    if not periods:
        periods.append({})
    head = periods[0]
    if not isinstance(head, dict):
        head = {}
        periods[0] = head
    return head


def threshold_c(value: object, unit: TempUnit) -> float | int:
    """Go-dark / turn-off threshold: 0 / "off" disables, otherwise display unit -> °C."""
    s = str(value).strip().lower()
    if s in ("", "off", "0", "0.0"):
        return 0
    return disp_to_c(value, unit)


def apply_subfield(block: JsonDict, subfield: str, value: object, unit: TempUnit) -> None:
    """One light setting into ``block``. Raises ValueError/TypeError on a
    value that cannot be parsed; unknown subfields are ignored so a bundle tolerates stray keys."""
    if subfield == "mode":
        mt = MODE_TO_TYPE.get(str(value), 0)
        block["modeType"] = mt
        if mt != 0:
            block["lastAutoModeType"] = mt
    elif subfield == "dim_threshold":
        block["darkTemp"] = threshold_c(value, unit)
    elif subfield == "off_threshold":
        block["offTemp"] = threshold_c(value, unit)
    elif subfield == "schedule_brightness":
        lv = light_pct(value)
        if lv is not None:
            _period0(block, "timePeriod")["brightness"] = lv
    elif subfield == "schedule_start":
        _period0(block, "timePeriod")["startTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_end":
        _period0(block, "timePeriod")["endTime"] = hhmm_to_seconds(value)
    elif subfield == "fade_minutes":
        _period0(block, "timePeriod")["fadeTime"] = max(0, int(float(str(value)))) * 60
    elif subfield == "ppfd_target":
        _period0(block, "ppfdPeriod")["brightness"] = max(0, min(2000, int(float(str(value)))))
    elif subfield == "ppfd_start":
        _period0(block, "ppfdPeriod")["startTime"] = hhmm_to_seconds(value)
    elif subfield == "ppfd_end":
        _period0(block, "ppfdPeriod")["endTime"] = hhmm_to_seconds(value)
    elif subfield == "ppfd_fade_minutes":
        _period0(block, "ppfdPeriod")["fadeTime"] = max(0, int(float(str(value)))) * 60
    elif subfield == "ppfd_min":
        block["ppfdMinBrightness"] = max(0, min(100, int(float(str(value)))))
    elif subfield == "ppfd_max":
        block["ppfdMaxBrightness"] = max(0, min(100, int(float(str(value)))))


def floor_ppfd(block: JsonDict, limits_edited: bool = False) -> JsonDict:
    """A PPFD-mode block can not be saved "on but dark" (invariant 22).

    A maximum below the minimum means full power, except when the user just set one of the two:
    asking for at most 30 % must not give 100 %, so the maximum then rises to the minimum only.
    """
    if block.get("modeType") != 12:
        return block
    pp = block.get("ppfdPeriod")
    if isinstance(pp, list) and pp and isinstance(pp[0], dict):
        pp[0]["brightness"] = max(PPFD_TARGET_MIN, int(pp[0].get("brightness", 0) or 0))
    mn = min(100, max(PPFD_DIM_MIN, int(block.get("ppfdMinBrightness", 0) or 0)))
    mx = int(block.get("ppfdMaxBrightness", 0) or 0)
    if limits_edited and mx > 0:
        mx = max(mn, mx)
    mx = PPFD_DIM_MAX_DEFAULT if mx < mn else min(100, mx)
    block["ppfdMinBrightness"] = mn
    block["ppfdMaxBrightness"] = mx
    return block


def sync_periods(block: JsonDict, limits_edited: bool = False) -> JsonDict:
    """Enable only the period that matches ``modeType``, each with weekmask 127 (invariant 23)."""
    mt = block.get("modeType", 0)
    tp0 = _period0(block, "timePeriod")
    pp0 = _period0(block, "ppfdPeriod")
    tp0.setdefault("weekmask", 127)
    tp0["enabled"] = 1 if mt == 1 else 0
    pp0.setdefault("weekmask", 127)
    pp0["enabled"] = 1 if mt == 12 else 0
    if mt == 12:
        floor_ppfd(block, limits_edited)
    return block


def apply_config(block: JsonDict, subfield: str, value: str, unit: TempUnit) -> None:
    """A config subfield or an ``apply_bundle`` JSON into ``block``, then the period invariants.

    Raises ValueError/TypeError on bad input (the caller refuses the command).
    """
    if subfield == "apply_bundle":
        payload = json.loads(value)
        if not isinstance(payload, dict):
            raise ValueError("apply_bundle payload is not an object")
        for k, v in payload.items():
            apply_subfield(block, str(k), v, unit)
        limits = not PPFD_LIMITS.isdisjoint(payload)
    else:
        apply_subfield(block, subfield, value, unit)
        limits = subfield in PPFD_LIMITS
    sync_periods(block, limits)
    strip_live(block)


def parse_power(value: str) -> Mapping[str, Any]:
    """Light entity payload: JSON ``{state, brightness?, effect?}`` or a bare ``ON``/``OFF``."""
    try:
        cmd = json.loads(value)
    except (ValueError, TypeError):
        return {"state": value}
    return cmd if isinstance(cmd, dict) else {"state": value}
