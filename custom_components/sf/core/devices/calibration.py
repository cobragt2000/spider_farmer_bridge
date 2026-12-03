"""Air calibration ``["calibration"]`` and soil probe config ``["device","senConfig"]``.

Both blocks arrive only with getConfigFile (invariant 13). Decode mirrors what the original bus
published from them (``apply_air_calibration``, 2265-2306 ``apply_soil_labels``);
encode mirrors on the stored block.
"""
from __future__ import annotations

import re
from typing import Any

from ..api import TempUnit
from .common import JsonDict, as_dict
from .sensors import soil_tag
from .units import cdelta_to_disp, dispdelta_to_c

AIR_FIELDS = {"cal_air_temp": "temp", "cal_air_humidity": "humi", "cal_ppfd": "ppfd", "cal_co2": "co2"}
_AIR_KEYS = ("temp", "humi", "co2", "ppfd")
# Substrate label <-> device soilType index (entity_defs.SUBSTRATE_OPTIONS).
SUBSTRATE_OPTIONS = ("Clay soil", "Coco coir", "Peat soil")
SOIL_FIELD = re.compile(r"^soil_(.+?)_(cal_temp|cal_moisture|cal_ec|substrate)$")


def decode_air(cal: object, unit: TempUnit) -> dict[str, str]:
    """Air offsets for display: temp is a °C difference, the rest are direct."""
    out: dict[str, str] = {}
    c = as_dict(cal)
    if c.get("temp") is not None:
        out["cal_air_temp"] = str(cdelta_to_disp(c["temp"], unit, 1))
    for wire, fld in (("humi", "cal_air_humidity"), ("co2", "cal_co2"), ("ppfd", "cal_ppfd")):
        if c.get(wire) is not None:
            out[fld] = str(c[wire])
    return out


def apply_air(obj: JsonDict, fld: str, value: Any, unit: TempUnit) -> bool:
    """One air offset into the stored block; missing keys are completed with 0.

    Raises ValueError/TypeError on a non-number. False: unknown field.
    """
    if fld not in AIR_FIELDS:
        return False
    for k in _AIR_KEYS:
        obj.setdefault(k, 0)
    v = float(value)
    if fld == "cal_air_temp":
        obj["temp"] = round(dispdelta_to_c(v, unit), 4)
    elif fld == "cal_air_humidity":
        obj["humi"] = round(v, 1)
    elif fld == "cal_ppfd":
        obj["ppfd"] = round(v, 1)
    else:
        obj["co2"] = round(v)
    return True


def decode_soil(entries: object, unit: TempUnit) -> tuple[dict[str, str], dict[str, str]]:
    """senConfig -> (calibration/substrate states, {probe id: app label})."""
    states: dict[str, str] = {}
    labels: dict[str, str] = {}
    if not isinstance(entries, list):
        return states, labels
    for e in entries:
        if not isinstance(e, dict):
            continue
        serial = str(e.get("id") or "").strip()
        if not serial:
            continue
        tag = soil_tag(serial)
        cal = as_dict(e.get("calibration"))
        states[f"soil_{tag}_cal_temp"] = str(cdelta_to_disp(cal.get("tempSoil") or 0, unit, 1))
        states[f"soil_{tag}_cal_moisture"] = str(cal.get("humiSoil") or 0)
        states[f"soil_{tag}_cal_ec"] = str(cal.get("ECSoil") or 0)
        st = e.get("soilType")
        try:
            idx = int(st) if st is not None else 0
        except (ValueError, TypeError):
            idx = 0
        if 0 <= idx < len(SUBSTRATE_OPTIONS):
            states[f"soil_{tag}_substrate"] = SUBSTRATE_OPTIONS[idx]
        raw = e.get("label")
        label = raw.strip() if isinstance(raw, str) else ""
        if label:
            labels[serial] = label
    return states, labels


def find_probe(arr: list[Any], serial: str) -> JsonDict | None:
    """The senConfig entry for ``serial`` (case-insensitive)."""
    for e in arr:
        if isinstance(e, dict) and str(e.get("id", "")).lower() == serial.lower():
            return e
    return None


def apply_soil(entry: JsonDict, kind: str, value: Any, unit: TempUnit) -> bool:
    """One probe setting into its senConfig entry. False: unknown substrate label.

    Raises ValueError/TypeError on a non-number.
    """
    if kind == "substrate":
        if str(value) not in SUBSTRATE_OPTIONS:
            return False
        entry["soilType"] = SUBSTRATE_OPTIONS.index(str(value))
        return True
    v = float(value)
    cal = dict(as_dict(entry.get("calibration")))
    if kind == "cal_temp":
        cal["tempSoil"] = round(dispdelta_to_c(v, unit), 4)
    elif kind == "cal_moisture":
        cal["humiSoil"] = round(v, 1)
    elif kind == "cal_ec":
        cal["ECSoil"] = round(v, 1)
    else:
        return False
    entry["calibration"] = cal
    return True
