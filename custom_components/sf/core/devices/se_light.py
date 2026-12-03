"""Standalone SE lights: flat live schema and ``configFile.light``.

An SE light is recognised by ``lightModel`` (pcode 1005, invariant 10). Its writes are flat
messages: ``setOnOff``, ``setLight``, ``setMode`` and ``setConfigFile`` with the whole light config.
"Linked" (``isForceSlaveMode`` = 1) follows the RJ12 cable and can not be set.

Decode: original. Encode:.
"""
from __future__ import annotations

import contextlib
import json
from collections.abc import Mapping, Sequence
from typing import Any

from .common import (
    JsonDict,
    as_dict,
    days_to_weekmask,
    hhmm_to_seconds,
    light_pct,
    sec_to_hhmm,
    weekmask_to_days,
)

MODE_LABELS = {0: "Manual", 1: "Automatic", 2: "Automatic (Standby)"}
SCHEDULE_SUBFIELDS = frozenset({"schedule_start", "schedule_end", "schedule_brightness",
                                "sunrise_minutes"})
_DEFAULT_PERIOD: JsonDict = {"enabled": 1, "weekmask": 127, "startTime": 28800, "endTime": 72000,
                             "brightness": 50, "fadeTime": 0}


def is_se_frame(d: Mapping[str, Any]) -> bool:
    return "lightModel" in d


def decode_live(d: Mapping[str, Any]) -> dict[str, str]:
    """Flat SE getDevSta -> brightness, active, mode."""
    out: dict[str, str] = {}
    try:
        br = max(0, min(100, int(d.get("brightness") or 0)))
    except (ValueError, TypeError):
        br = 0
    out["se_brightness"] = str(br)
    out["se_active"] = "ON" if br > 0 else "OFF"
    if "mode" in d:
        try:
            m = int(d.get("mode"))  # type: ignore[arg-type]
        except (ValueError, TypeError):
            m = -1
        try:
            slave = int(d.get("isForceSlaveMode") or 0)
        except (ValueError, TypeError):
            slave = 0
        out["se_mode"] = "Linked" if slave == 1 else MODE_LABELS.get(m, f"Mode {d.get('mode')}")
    return out


def decode_periods(tp: object) -> list[JsonDict]:
    out: list[JsonDict] = []
    if not isinstance(tp, list):
        return out
    for p in tp:
        if not isinstance(p, dict):
            continue
        try:
            bri = max(0, min(100, int(p.get("brightness", 0))))
        except (ValueError, TypeError):
            bri = 0
        try:
            fade = max(0, int(p.get("fadeTime", 0)) // 60)
        except (ValueError, TypeError):
            fade = 0
        out.append({"enabled": 1 if p.get("enabled", 1) else 0,
                    "days": weekmask_to_days(p.get("weekmask", 127)),
                    "start": sec_to_hhmm(p.get("startTime", 0)),
                    "end": sec_to_hhmm(p.get("endTime", 0)),
                    "brightness": bri, "fade": fade})
    return out


def decode_config(light_cfg: Mapping[str, Any]) -> dict[str, str]:
    """``configFile.light`` -> schedule states."""
    out: dict[str, str] = {}
    tp = light_cfg.get("timePeriod") or [{}]
    out["se_schedule"] = json.dumps(decode_periods(tp))
    tp0 = tp[0] if isinstance(tp, list) and tp else {}
    if not isinstance(tp0, dict):
        return out
    out["se_schedule_start"] = sec_to_hhmm(tp0.get("startTime", 0))
    out["se_schedule_end"] = sec_to_hhmm(tp0.get("endTime", 0))
    with contextlib.suppress(ValueError, TypeError):
        out["se_schedule_brightness"] = str(max(0, min(100, int(tp0.get("brightness", 0)))))
    with contextlib.suppress(ValueError, TypeError):
        out["se_sunrise_minutes"] = str(max(0, int(tp0.get("fadeTime", 0)) // 60))
    return out


def config_of(d: object) -> JsonDict | None:
    """``configFile.light`` of a getConfigFile response."""
    cf = as_dict(d).get("configFile")
    light = as_dict(cf).get("light")
    return light if isinstance(light, dict) else None


# ── Encoding ────────────────────────────────────────────────────────────────


def mode_value(value: str) -> int | None:
    """setMode value; None for unknown labels. "Linked" is handled by the caller (not settable)."""
    return {"manual": 0, "automatic": 1, "0": 0, "1": 1}.get(str(value).strip().lower())


def apply_schedule_field(block: JsonDict, subfield: str, value: object) -> bool:
    """One schedule field into the stored config's first period. False: bad value."""
    tp = block.setdefault("timePeriod", [])
    if not isinstance(tp, list):
        tp = []
        block["timePeriod"] = tp
    if not tp or not isinstance(tp[0], dict):
        tp.insert(0, dict(_DEFAULT_PERIOD))
    tp0 = tp[0]
    if subfield == "schedule_start":
        tp0["startTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_end":
        tp0["endTime"] = hhmm_to_seconds(value)
    elif subfield == "schedule_brightness":
        lv = light_pct(value)
        if lv is None:
            return False
        tp0["brightness"] = lv
    elif subfield == "sunrise_minutes":
        try:
            tp0["fadeTime"] = max(0, min(30, int(float(str(value))))) * 60
        except (ValueError, TypeError):
            return False
    else:
        return False
    tp0.setdefault("enabled", 1)
    tp0.setdefault("weekmask", 127)
    return True


def build_schedule(block: JsonDict, periods: Sequence[Mapping[str, Any]]) -> JsonDict | None:
    """Replace the stored config's period list. None: no periods."""
    tp: list[JsonDict] = []
    for p in periods:
        if not isinstance(p, dict):
            continue
        bri = light_pct(p.get("brightness", 50))
        if bri is None:
            bri = 50
        try:
            fade = max(0, min(30, int(float(p.get("fade", 0))))) * 60
        except (ValueError, TypeError):
            fade = 0
        tp.append({"enabled": 1 if p.get("enabled", 1) else 0,
                   "weekmask": days_to_weekmask(p.get("days")),
                   "startTime": hhmm_to_seconds(p.get("start", "00:00")),
                   "endTime": hhmm_to_seconds(p.get("end", "00:00")),
                   "brightness": bri, "fadeTime": fade})
    if not tp:
        return None
    block["timePeriod"] = tp
    return block
