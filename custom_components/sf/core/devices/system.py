"""Device management: display off (``system.scroff``), time zone, sensor heating, restart.

Only ``setDevRestart`` is exposed, never ``setDevReset``/``setDevRestore`` (invariant 35). The time
zone sync sends ``gmtoff 0`` plus the POSIX TZ rule (invariant 35). The S-Station answers
``scroff`` only to a targeted read (invariant 15).

Baseline: (scroff decode), (scroff encode), (time
zone), (sensor heating, restart).
"""
from __future__ import annotations

import importlib.resources
import os
from collections.abc import Mapping
from typing import Any

from ..api import TimeZoneSpec

SCROFF_MAX_SEC = 600


def scroff_minutes(seconds: object) -> str:
    """Seconds -> HA minutes 0-10 (0 = off)."""
    try:
        return str(max(0, min(10, int(seconds) // 60)))  # type: ignore[call-overload]
    except (ValueError, TypeError):
        return "0"


def bare_scroff(d: Mapping[str, Any]) -> object | None:
    """``data.scroff`` of a targeted read (S-Station), only when numeric."""
    v = d.get("scroff")
    return v if isinstance(v, int | float) and not isinstance(v, bool) else None


def configfile_scroff(d: Mapping[str, Any]) -> tuple[bool, object]:
    """(present, value) of ``configFile.system.scroff`` (panels)."""
    cf = d.get("configFile")
    sys_block = cf.get("system") if isinstance(cf, dict) else None
    if isinstance(sys_block, dict) and "scroff" in sys_block:
        return True, sys_block["scroff"]
    return False, None


def scroff_seconds(value: object) -> int:
    """HA minutes -> seconds 0-600; "off"/garbage -> 0."""
    s = str(value).strip().lower()
    if s in ("off", "0", ""):
        return 0
    try:
        return max(0, min(SCROFF_MAX_SEC, round(float(s) * 60)))
    except (ValueError, TypeError):
        return 0


def timezone_params(tz: TimeZoneSpec, utc_now: int) -> dict[str, Any]:
    """setDevTimezone params; gmtoff is 0 like the SF app."""
    params: dict[str, Any] = {"timezone": tz.name, "UTC": utc_now, "gmtoff": 0}
    if tz.posix:
        params["TZ"] = tz.posix
    return params


def posix_tz_string(tzname: str) -> str | None:
    """The trailing POSIX rule of the IANA zone (TZif v2+ footer), or None. Blocking file read:
    run it in an executor."""
    if not tzname:
        return None
    raw: bytes | None = None
    try:
        res = importlib.resources.files("tzdata").joinpath("zoneinfo", *tzname.split("/"))
        raw = res.read_bytes()
    except (ModuleNotFoundError, FileNotFoundError, OSError, ValueError):
        raw = None
    if raw is None:
        for base in ("/usr/share/zoneinfo", "/etc/zoneinfo"):
            path = os.path.join(base, tzname)
            if os.path.isfile(path):
                with open(path, "rb") as f:
                    raw = f.read()
                break
    if not raw or raw[:4] != b"TZif":
        return None
    nl = raw.rfind(b"\n")
    if nl <= 0:
        return None
    prev = raw.rfind(b"\n", 0, nl)
    if prev < 0:
        return None
    tz = raw[prev + 1:nl].decode("ascii", "ignore").strip()
    return tz or None
