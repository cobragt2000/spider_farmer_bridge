"""The climate settings of the controller itself that are in force now (pure).

Same rule as the card's Overview tile (card-src tent/targets.ts targetInfo): the running plan
stage's day or night target, else the panel's Environment target. Plan stages are °C; the
``env_temp_*`` values are in the integration's unit.
"""
from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from .classify import num


def _minutes(hhmm: Any) -> int | None:
    h, sep, m = str(hhmm or "").strip().partition(":")
    if not sep or not h.isdigit() or not m[:2].isdigit():
        return None
    return int(h) * 60 + int(m[:2])


def is_day(start: Any, end: Any, now_min: int) -> bool:
    """Inside the day window, which may cross midnight. An unknown window counts as day."""
    a, b = _minutes(start), _minutes(end)
    if a is None or b is None:
        return True
    return a <= now_min < b if a <= b else now_min >= a or now_min < b


def _running_stage(raw: Any) -> Mapping[str, Any] | None:
    try:
        plan = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return None
    if not isinstance(plan, Mapping) or not plan.get("active"):
        return None
    stages = [s for s in plan.get("stages") or [] if isinstance(s, Mapping)]
    if not stages:
        return None
    sid = (plan.get("progress") or {}).get("stageId")
    return next((s for s in stages if s.get("stageId") == sid), stages[0])


@dataclass(frozen=True)
class Target:
    """One Environment target in force now, with its dead zone (both sides)."""

    value: float
    dead: float
    source: str               # "plan" (the running stage) or "environment"


@dataclass(frozen=True)
class Follow:
    """The panel's own settings that adaptive climate follows. Temperatures in °C / K."""

    temperature: Target | None = None
    humidity: Target | None = None
    leaf_offset_c: float | None = None      # K the leaf runs BELOW the air (negative: warmer)


def follow(get: Callable[[str], Any], *, fahrenheit: bool, now_min: int) -> Follow:
    """What is in force on a panel now. ``get`` reads one of its published fields."""
    k = 5.0 / 9.0 if fahrenheit else 1.0
    flag = str(get("is_day_env_target") or "").strip().upper()
    day = flag == "ON" if flag in ("ON", "OFF") else is_day(
        get("env_day_start"), get("env_day_end"), now_min)
    part = "day" if day else "night"
    stage = _running_stage(get("plan"))

    def pick(metric: str, scale: float, zero: float) -> Target | None:
        dead = num(get(f"env_{metric}_deadband"))
        dead = 0.0 if dead is None else abs(dead) * scale
        value = num(stage.get(f"{metric}_{part}")) if stage is not None else None
        if stage is not None and value is not None:
            own = num(stage.get(f"{metric}_dz"))
            return Target(value, dead if own is None else abs(own), "plan")
        value = num(get(f"env_{metric}_{part}"))
        return None if value is None else Target((value - zero) * scale, dead, "environment")

    # Calibration tab: leaf minus air, a difference in the integration's unit.
    leaf = num(get("leaf_offset" if day else "leaf_offset_night"))
    return Follow(pick("temp", k, 32.0 if fahrenheit else 0.0), pick("humi", 1.0, 0.0),
                  None if leaf is None else -leaf * k)
