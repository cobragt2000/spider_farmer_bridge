"""Small field encodings shared by all block codecs.

Every helper mirrors one original helper (file:line given) bit for bit, because the decoded
strings are the external contract.
"""
from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from typing import Any

JsonDict = dict[str, Any]

# Truthy encodings the controllers use for on/off fields. 1 also covers True.
_TRUE: frozenset[object] = frozenset({1, "1", "true", "on"})

# LED panels do not dim below 11 % (invariant 21).
LIGHT_MIN_PCT = 11


def is_on(value: object) -> bool:
    """ ``_on``. Unhashable values (lists, dicts) are off."""
    try:
        return value in _TRUE
    except TypeError:
        return False


def first(block: Mapping[str, Any], *keys: str, default: Any = 0) -> Any:
    """First present key among ``keys`` (mOnOff/on, mLevel/level pairs)."""
    for k in keys:
        if k in block:
            return block[k]
    return default


def as_dict(value: object) -> JsonDict:
    """The value if it is a dict, else an empty dict (the original ``x if isinstance(...) else {}``)."""
    return value if isinstance(value, dict) else {}


def sec_to_hhmm(sec: object) -> str:
    """Seconds since midnight -> ``HH:MM``."""
    try:
        s = int(sec) % 86400  # type: ignore[call-overload]
    except (ValueError, TypeError):
        s = 0
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}"


def sec_to_hhmmss(sec: object) -> str:
    """Duration seconds -> ``HH:MM:SS``."""
    try:
        s = max(0, int(sec))  # type: ignore[call-overload]
    except (ValueError, TypeError):
        s = 0
    return f"{s // 3600:02d}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def weekmask_to_days(wm: object) -> list[int]:
    """weekmask bit 0 = Sunday … bit 6 = Saturday (invariant 34)."""
    try:
        mask = int(wm)  # type: ignore[call-overload]
    except (ValueError, TypeError):
        mask = 127
    return [i for i in range(7) if mask & (1 << i)]


def days_to_weekmask(days: Iterable[object] | None) -> int:
    """Day indexes (0 = Sunday) -> weekmask; no days -> every day."""
    wm = 0
    for d in days or []:
        try:
            i = int(d)  # type: ignore[call-overload]
        except (ValueError, TypeError):
            continue
        if 0 <= i <= 6:
            wm |= 1 << i
    return wm or 127


def hhmm_to_seconds(value: object) -> int:
    """``HH:MM`` -> seconds since midnight; 0 on a parse error."""
    try:
        parts = str(value).split(":")
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        return (h * 3600 + m * 60) % 86400
    except (ValueError, IndexError):
        return 0


def hms_to_seconds(value: object) -> int:
    """``HH:MM:SS`` / ``HH:MM`` / bare seconds -> seconds. Raises ValueError."""
    s = str(value).strip()
    if ":" in s:
        parts = [int(p) for p in s.split(":")]
        while len(parts) < 3:
            parts.append(0)
        return max(0, parts[0] * 3600 + parts[1] * 60 + parts[2])
    return max(0, int(number(s)))


def number(value: object) -> float:
    """``float(value)`` for a finite number; ValueError for anything else (NaN/Infinity are not
    JSON and must never reach a device, audit C4)."""
    f = float(value)  # type: ignore[arg-type]
    if not math.isfinite(f):
        raise ValueError(f"not a finite number: {value!r}")
    return f


def all_finite(value: object) -> bool:
    """No NaN/Infinity anywhere in a JSON-like value."""
    if isinstance(value, float):
        return math.isfinite(value)
    if isinstance(value, Mapping):
        return all(all_finite(v) for v in value.values())
    if isinstance(value, list | tuple):
        return all(all_finite(v) for v in value)
    return True


def onoff(value: object) -> int:
    """Command payload -> 0/1."""
    return 1 if str(value).upper() in ("ON", "1", "TRUE") else 0


def light_pct(value: object, on_floor: bool = True) -> int | None:
    """Clamp a light level to 11-100 (or 0-100 when ``on_floor`` is False); None if not numeric."""
    try:
        v = int(number(value))
    except (ValueError, TypeError):
        return None
    v = min(100, v)
    return max(LIGHT_MIN_PCT, v) if on_floor else max(0, v)


def int_or(value: object, default: int = 0) -> int:
    """``int(value or 0)`` with a default on garbage; the original ``int(x or 0)`` idiom."""
    try:
        return int(value or 0)  # type: ignore[call-overload, no-any-return]
    except (ValueError, TypeError):
        return default


def first_dict(value: object) -> JsonDict:
    """``value[0]`` if ``value`` is a non-empty list whose head is a dict, else ``{}``."""
    if isinstance(value, list) and value and isinstance(value[0], dict):
        return value[0]
    return {}
