"""Read-only status blocks of ``getDevSta``: air sensor, sensor cleaning, soil probes, ``sys``.

Decoders return ``{field: value}`` for ``ggs/ha/{mac}/{field}/state``; the values are the original code
strings.
"""
from __future__ import annotations

import contextlib
import re
from collections.abc import Mapping
from typing import Any

from .common import first_dict

_AIR_FIELDS = (("temp", "temperature"), ("humi", "humidity"), ("co2", "co2"), ("vpd", "vpd"),
               ("ppfd", "ppfd"))
_DAY_FLAGS = (("isDaySensor", "is_day_sensor"), ("isDayEnvTarget", "is_day_env_target"))
_SOIL_TAG = re.compile(r"[^a-zA-Z0-9_]")


def air_sensor_live(sensor: object) -> bool:
    """True when a real air probe is attached: a non-zero temp or humi (invariant 7)."""
    if not isinstance(sensor, dict):
        return False
    for k in ("temp", "humi"):
        try:
            if float(sensor.get(k, 0) or 0) != 0.0:
                return True
        except (TypeError, ValueError):
            continue
    return False


def decode_air(sensor: object) -> dict[str, str]:
    """Air sensor values and day/night flags."""
    out: dict[str, str] = {}
    if not isinstance(sensor, dict):
        return out
    for src, fld in _AIR_FIELDS:
        if src in sensor:
            out[fld] = str(sensor[src])
    for src, fld in _DAY_FLAGS:
        if src in sensor:
            with contextlib.suppress(ValueError, TypeError):
                out[fld] = "ON" if int(sensor[src]) else "OFF"
    return out


def decode_cleaning(d: Mapping[str, Any]) -> dict[str, str]:
    """Air-sensor self-clean state (``_decode_cleaning``, v3.19.188)."""
    out: dict[str, str] = {}
    sh = d.get("sensorHeating")
    if isinstance(sh, dict) and sh:
        rem: Any = sh.get("remainTime")
        try:
            active = int(rem) > 0
        except (ValueError, TypeError):
            active = True
        out["sensor_cleaning"] = "ON" if active else "OFF"
        with contextlib.suppress(ValueError, TypeError):
            out["sensor_cleaning_remaining"] = str(max(0, int(rem)))
        if sh.get("phase") is not None:
            out["sensor_cleaning_phase"] = str(sh.get("phase"))
        return out
    sensor = d.get("sensor")
    # The flag is cleared only once the air sensor reports again (temp/humi are withheld while
    # cleaning or cooling).
    if isinstance(sensor, dict) and ("temp" in sensor or "humi" in sensor):
        out["sensor_cleaning"] = "OFF"
        out["sensor_cleaning_remaining"] = "0"
        out["sensor_cleaning_phase"] = "0"
    return out


def decode_sys(sys_block: object) -> dict[str, str]:
    """Firmware, uptime and link state (``_decode_sys``, v3.19.42)."""
    out: dict[str, str] = {}
    if not isinstance(sys_block, dict) or not sys_block:
        return out
    ver = sys_block.get("ver")
    if ver not in (None, ""):
        out["fw_version"] = str(ver)
    hwver = sys_block.get("hwver")
    if hwver not in (None, ""):
        out["hw_version"] = str(hwver)
    if "upTime" in sys_block:
        with contextlib.suppress(ValueError, TypeError):
            out["uptime"] = str(int(sys_block["upTime"]))
    wifi = sys_block.get("wifi")
    if isinstance(wifi, dict):
        if "isConnect" in wifi:
            out["wifi_connected"] = "ON" if wifi.get("isConnect") else "OFF"
        if wifi.get("rssi") is not None:
            with contextlib.suppress(ValueError, TypeError):
                out["wifi_rssi"] = str(int(wifi["rssi"]))
    eth = sys_block.get("eth")
    if isinstance(eth, dict) and "isConnect" in eth:
        out["eth_connected"] = "ON" if eth.get("isConnect") else "OFF"
    return out


def soil_tag(probe_id: object) -> str:
    """Probe id as used in field names."""
    return _SOIL_TAG.sub("_", str(probe_id))


def decode_soil(sensors: object) -> dict[str, str]:
    """Soil probe readings and the ``avg`` pseudo-probe."""
    out: dict[str, str] = {}
    if not isinstance(sensors, list):
        return out
    for s in sensors:
        if not isinstance(s, dict):
            continue
        sid = s.get("id")
        if sid == "avg":
            for src, fld in (("tempSoil", "temperature"), ("humiSoil", "moisture"), ("ECSoil", "ec")):
                if src in s:
                    out[f"soil_avg_{fld}"] = str(s[src])
            continue
        if not sid:
            continue
        tag = soil_tag(sid)
        for src, fld in (("tempSoil", "temperature"), ("humiSoil", "moisture"), ("ECSoil", "ec")):
            if s.get(src) is not None:
                out[f"soil_{tag}_{fld}"] = str(s[src])
    return out


def soil_probes(sensors: object) -> list[tuple[str, Any, bool]]:
    """``(probe_id, mst_fw_ver, has_fw)`` for each real probe in ``sensors``."""
    out: list[tuple[str, Any, bool]] = []
    if not isinstance(sensors, list):
        return out
    for s in sensors:
        if not isinstance(s, dict):
            continue
        sid = s.get("id")
        if sid and sid != "avg":
            out.append((str(sid), s.get("mst_fw_ver"), "mst_fw_ver" in s))
    return out


def first_period(block: Mapping[str, Any], key: str) -> dict[str, Any]:
    """``block[key][0]`` when it is a dict (shared by the schedule decoders)."""
    return first_dict(block.get(key))
