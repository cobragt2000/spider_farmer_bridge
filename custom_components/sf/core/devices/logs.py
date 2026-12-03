"""Alarm log and operation log: entry decoding, cursor paging, op-log derived states.

Entry decode: original and 504-526. Paging: (cursor
``{limit: 50, id}`` returns entries with id > cursor; follow full pages, at most 80 per walk,
invariant 33). ``climate_activity`` is the op-log rule of as a pure function so the
HA layer does not need to re-learn it.
"""
from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from ..api import AlarmEntry, OpLogEntry
from .common import as_dict

PAGE_LIMIT = 50          #
MAX_PAGES = 80           #

ALARM_DEVTYPE = {1: "Air Temp", 2: "Humidity", 3: "VPD", 5: "CO2", 6: "Soil Temp", 7: "WC",
                 8: "Soil EC", 16: "Temperature & Humidity Sensor", 17: "4-in-1 Sensor",
                 18: "4-in-1 Sensor", 19: "Soil Sensor", 20: "Light 1", 26: "Dehumidification",
                 27: "Humidification"}
ALARM_TYPE = {1: "Above threshold", 2: "Below threshold", 3: "Current device is offline",
              4: "Humidifier is out of water", 5: "Dehumidifier water tank is full",
              6: "The light temperature is too high"}

# Op-log devTypes: on/off is op-log driven for these three …
ACTIVE_DEVTYPES = {25: "heater", 26: "dehumidifier", 27: "humidifier"}
# … and the blower only gets the "offline" marker.
OFFLINE_DEVTYPES = {**ACTIVE_DEVTYPES, 21: "blower"}


def iso_time(epoch: object) -> str | None:
    try:
        return datetime.fromtimestamp(int(epoch), tz=UTC).isoformat()  # type: ignore[call-overload]
    except (ValueError, TypeError, OSError, OverflowError):
        return None


def _lookup(table: Mapping[int, str], key: Any) -> str | None:
    try:
        return table.get(key)
    except TypeError:
        return None


def alarm_entry(a: object) -> AlarmEntry | None:
    if not isinstance(a, dict):
        return None
    dt = a.get("devType")
    at = a.get("alarmType")
    device = _lookup(ALARM_DEVTYPE, dt)
    if device is None and dt is not None:
        device = f"Device {dt}"
    return AlarmEntry(id=a.get("id"), epoch=a.get("epoch"), time=iso_time(a.get("epoch")),
                      devType=dt, device=device, alarmType=at,
                      alarm=("Restoring normal" if at is None
                             else _lookup(ALARM_TYPE, at) or f"Alarm {at}"))


def oplog_entry(a: object) -> OpLogEntry | None:
    if not isinstance(a, dict):
        return None
    return OpLogEntry(id=a.get("id"), epoch=a.get("epoch"), time=iso_time(a.get("epoch")),
                      opType=a.get("opType"), modeType=a.get("modeType"), devType=a.get("devType"),
                      subidx=a.get("subidx"), env=a.get("env"))


def page_list(data: object) -> list[Any]:
    """The ``list`` of a getAlarmLog/getDevOpLog response."""
    d = as_dict(data)
    if "data" in d and isinstance(d["data"], dict):
        d = d["data"]
    lst = d.get("list")
    return lst if isinstance(lst, list) else []


def decode_alarm_page(data: object) -> list[AlarmEntry]:
    return [e for e in (alarm_entry(a) for a in page_list(data)) if e]


def decode_oplog_page(data: object) -> list[OpLogEntry]:
    return [e for e in (oplog_entry(a) for a in page_list(data)) if e]


@dataclass
class LogCursor:
    """High-water id and page counter of one log."""

    high_water: int = 0
    pages: int = 0

    def advance(self, page: list[Any]) -> int | None:
        """Ingest a page; return the cursor for the next page, or None when caught up.

        Only real forward progress advances, which also stops chaining off the app's own repeated
        reads.
        """
        ids: list[int] = [a["id"] for a in page
                          if isinstance(a, dict) and isinstance(a.get("id"), int)]
        if not ids:
            return None
        mx = max(ids)
        if mx <= self.high_water:
            return None
        self.high_water = mx
        if len(page) >= PAGE_LIMIT and self.pages < MAX_PAGES:
            self.pages += 1
            return mx
        self.pages = 0
        return None


def climate_activity(merged: Iterable[Mapping[str, Any]],
                     gears: Mapping[str, str | None]) -> dict[str, str]:
    """Op-log derived ``{field}_offline`` / ``{field}_active`` / blower states.

    ``merged`` is the newest-first op log; ``gears`` holds the last ``heater_gear`` /
    ``humidifier_gear`` values. The newest non-alarm entry per accessory wins: opType 1 = on,
    2 = offline (also off), anything else = off. Heater/humidifier on/off is only owned by the op
    log with a fixed gear (v3.19.347); an offline entry always forces off (v3.19.370/371).
    """
    out: dict[str, str] = {}
    active_seen: set[str] = set()
    off_seen: set[str] = set()
    for e in merged:
        dev = e.get("devType")
        fld = _lookup(OFFLINE_DEVTYPES, dev)
        if fld is None or e.get("alarmType") is not None:
            continue
        op = e.get("opType")
        if fld not in off_seen:
            off_seen.add(fld)
            out[f"{fld}_offline"] = "ON" if op == 2 else "OFF"
            if dev == 21 and op == 2:
                out["blower"] = '{"state": "OFF", "percentage": 0}'
                out["blower_speed"] = "0"
        if dev in ACTIVE_DEVTYPES and fld not in active_seen:
            active_seen.add(fld)
            owns = True
            if dev != 26:
                gear = gears.get(fld)
                owns = bool(gear) and gear != "Automatic"
            if op == 2:
                out[f"{fld}_active"] = "OFF"
            elif owns:
                out[f"{fld}_active"] = "ON" if op == 1 else "OFF"
    return out
