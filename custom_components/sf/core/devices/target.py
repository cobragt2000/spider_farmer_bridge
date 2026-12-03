"""Environment targets ``["target"]`` (day window, temp/humi/CO2 day/night/deadband).

Decode: original ``normalize_target``. Encode:
``_cmd_env`` on the stored block (the original ``_ENV_DEFAULT`` fallback is gone).
Temperatures are °C on the wire; the deadband is a temperature difference.
"""
from __future__ import annotations

import contextlib
from typing import Any

from ..api import TempUnit
from .common import JsonDict, as_dict, hhmm_to_seconds, number, sec_to_hhmm
from .units import c_to_disp, cdelta_to_disp, disp_to_c, dispdelta_to_c

ENV_FIELDS = frozenset({
    "env_day_start", "env_day_end", "env_temp_day", "env_temp_night", "env_temp_deadband",
    "env_humi_day", "env_humi_night", "env_humi_deadband", "env_co2_day", "env_co2_night",
    "env_co2_deadband",
})


def decode(target: object, unit: TempUnit) -> dict[str, str]:
    """``target`` block -> ``env_*`` states."""
    out: dict[str, str] = {}
    tgt = as_dict(target)
    dt = tgt.get("dayTime", {})
    if isinstance(dt, dict):
        if "startTime" in dt:
            out["env_day_start"] = sec_to_hhmm(dt["startTime"])
        if "endTime" in dt:
            out["env_day_end"] = sec_to_hhmm(dt["endTime"])
    tmp = tgt.get("temp", {})
    if isinstance(tmp, dict):
        for src, fld in (("targetDay", "env_temp_day"), ("targetNight", "env_temp_night")):
            if src in tmp:
                v = c_to_disp(tmp[src], unit)
                if v is not None:
                    out[fld] = str(v)
        if "deadband" in tmp:
            dv = cdelta_to_disp(tmp["deadband"], unit, 0)
            if dv is not None:
                out["env_temp_deadband"] = str(dv)
    for blk, pfx in (("humi", "env_humi"), ("co2", "env_co2")):
        b = tgt.get(blk, {})
        if not isinstance(b, dict):
            continue
        for src, dst in (("targetDay", "day"), ("targetNight", "night"), ("deadband", "deadband")):
            if src in b:
                with contextlib.suppress(ValueError, TypeError):
                    out[f"{pfx}_{dst}"] = str(round(float(b[src])))
    return out


def _sub(obj: JsonDict, key: str) -> JsonDict:
    sub = obj.setdefault(key, {})
    if not isinstance(sub, dict):
        sub = {}
        obj[key] = sub
    return sub


def apply(obj: JsonDict, fld: str, value: Any, unit: TempUnit) -> bool:
    """Write one ``env_*`` field into the stored target block. False: unknown field.

    Raises ValueError/TypeError on a value that is not a number.
    """
    if fld == "env_day_start":
        _sub(obj, "dayTime")["startTime"] = hhmm_to_seconds(value)
    elif fld == "env_day_end":
        _sub(obj, "dayTime")["endTime"] = hhmm_to_seconds(value)
    elif fld == "env_temp_day":
        _sub(obj, "temp")["targetDay"] = round(disp_to_c(value, unit), 4)
    elif fld == "env_temp_night":
        _sub(obj, "temp")["targetNight"] = round(disp_to_c(value, unit), 4)
    elif fld == "env_temp_deadband":
        _sub(obj, "temp")["deadband"] = round(dispdelta_to_c(value, unit), 4)
    elif fld.startswith(("env_humi_", "env_co2_")) and fld in ENV_FIELDS:
        metric, part = fld[4:].split("_", 1)
        key = {"day": "targetDay", "night": "targetNight", "deadband": "deadband"}[part]
        _sub(obj, metric)[key] = number(value)
    else:
        return False
    return True
