"""History -> samples pipeline and device-effort encoding.

Pure and HA-free. Recorder history is irregular; a fixed grid is laid over the window and every
series is forward-filled.

A power sensor (effort ``power``, a zone's external ``sensor.*``) is its measured power in W
("Adaptive climate: power sensors as inputs").

Changed ("Adaptive climate: unknown device states"): an ``unknown``/``unavailable``
device state is an unknown effort (``None``), not "off". The original code encoded it as 0, so an outage looked like the device switching off. Grid points where a
device's effort is unknown produce no sample, exactly like a missing metric already did. After
``UNKNOWN_HOLD_S`` without a known state the device counts as off again (the original
assumption), so a dead device in a zone cannot stop learning for good.
"""
from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any

from .model import Sample

DEFAULT_STEP_S = 120.0                      #
UNKNOWN_STATES = frozenset({"unknown", "unavailable"})
# Longest unknown stretch treated as unknown; beyond it no training row could bridge anyway
# (model.MAX_DT_S), and the device counts as off.
UNKNOWN_HOLD_S = 3900.0

Series = Sequence[tuple[float, Any]]        # [(epoch, value),...] ascending


def num(v: Any) -> float | None:
    """A state as a finite number, else None."""
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) else None


def unknown(v: Any) -> bool:
    """No usable state: missing, ``unknown`` or ``unavailable``."""
    return v is None or str(v).strip().lower() in UNKNOWN_STATES


def speed_effort(value: float | None) -> float:
    """A 0..100 speed -> effort, clamped; None -> 0."""
    if value is None:
        return 0.0
    return max(0.0, min(100.0, float(value)))


def gear_effort(on: bool, level: int, max_level: int) -> float:
    """Off -> 0, else evenly spaced steps up to 100."""
    if not on or max_level <= 0:
        return 0.0
    lvl = max(1, min(int(level), int(max_level)))
    return round(100.0 * lvl / max_level, 2)


class Cursor:
    """Forward-fill reader for one ascending series queried at non-decreasing times."""

    __slots__ = ("_i", "_n", "_s")

    def __init__(self, series: Series) -> None:
        self._s = series
        self._i = -1
        self._n = len(series)

    def at(self, t: float) -> Any:
        s, i, n = self._s, self._i, self._n
        while i + 1 < n and s[i + 1][0] <= t:
            i += 1
        self._i = i
        return s[i][1] if i >= 0 else None


def build_samples(metric_series: Mapping[str, Series], output_series: Mapping[str, Series], *,
                  step_s: float = DEFAULT_STEP_S, t0: float | None = None,
                  t1: float | None = None) -> list[Sample]:
    """Align series into evenly spaced samples by forward fill.

    A metric without a value is omitted from the sample; a device without a value is 0 (not yet started). A device whose current value is an explicit ``None`` (unknown
    state) drops the grid point.
    """
    present = [s for s in (*metric_series.values(), *output_series.values()) if s]
    if not present:
        return []
    grid_lo = max(s[0][0] for s in present) if t0 is None else t0
    grid_hi = max(s[-1][0] for s in present) if t1 is None else t1
    if grid_hi < grid_lo:
        return []
    samples: list[Sample] = []
    mcur = [(name, Cursor(series)) for name, series in metric_series.items()]
    ocur = [(name, Cursor(series), series) for name, series in output_series.items()]
    t = grid_lo
    while t <= grid_hi + 1e-9:
        metrics: dict[str, float] = {}
        for name, cur in mcur:
            v = cur.at(t)
            if v is not None:
                metrics[name] = float(v)
        outputs: dict[str, float] = {}
        skip = False
        for name, ocursor, series in ocur:
            v = ocursor.at(t)
            if v is None and series and series[0][0] <= t:
                skip = True
                break
            outputs[name] = float(v) if v is not None else 0.0
        if metrics and not skip:
            samples.append(Sample(t, metrics, outputs))
        t += step_s
    return samples


def row_ts(when: Any) -> float | None:
    """Epoch seconds from a recorder row's time: datetime, number or ISO string."""
    if when is None:
        return None
    if hasattr(when, "timestamp"):
        return float(when.timestamp())
    if isinstance(when, int | float):
        return float(when)
    try:
        return datetime.fromisoformat(str(when)).timestamp()
    except ValueError:
        return None


def _dedupe(series: list[tuple[float, float | None]]) -> list[tuple[float, float | None]]:
    """Drop consecutive identical values."""
    out: list[tuple[float, float | None]] = []
    for t, v in series:
        if not out or out[-1][1] != v:
            out.append((t, v))
    return out


def _hold(series: list[tuple[float, float | None]]) -> list[tuple[float, float | None]]:
    """An unknown stretch longer than UNKNOWN_HOLD_S turns into "off" after the hold."""
    out: list[tuple[float, float | None]] = []
    for i, (t, v) in enumerate(series):
        out.append((t, v))
        if v is None:
            nxt = series[i + 1][0] if i + 1 < len(series) else None
            if nxt is None or nxt > t + UNKNOWN_HOLD_S:
                out.append((t + UNKNOWN_HOLD_S, 0.0))
    return out


def device_effort_series(spec: Mapping[str, Any],
                         raw: Mapping[Any, Series]) -> list[tuple[float, float | None]]:
    """A device's raw history -> one 0..100 effort series."""
    return _dedupe(_hold(_effort_series(spec, raw)))


def _effort_series(spec: Mapping[str, Any],
                   raw: Mapping[Any, Series]) -> list[tuple[float, float | None]]:
    effort = spec["effort"]
    if effort == "power":
        return _dedupe([(t, num(v) if not unknown(v) else None)
                        for t, v in raw.get(spec["power"], []) if num(v) is not None or unknown(v)])
    if effort == "speed":
        out: list[tuple[float, float | None]] = []
        for t, v in raw.get(spec["speed"], []):
            n = num(v)
            if n is not None:
                out.append((t, speed_effort(n)))
            elif unknown(v):
                out.append((t, None))
        return _dedupe(out)
    if effort == "switch":
        return _dedupe([(t, None if unknown(v) else (100.0 if str(v).lower() == "on" else 0.0))
                        for t, v in raw.get(spec["switch"], [])])
    active_s = raw.get(spec["active"], [])
    level_s = raw.get(spec["level"], [])
    times = sorted({t for t, _ in active_s} | {t for t, _ in level_s})
    a_cur, l_cur = Cursor(active_s), Cursor(level_s)
    out = []
    for t in times:
        out.append((t, level_effort(spec, a_cur.at(t), l_cur.at(t))))
    return _dedupe(out)


def level_effort(spec: Mapping[str, Any], active: Any, level: Any) -> float | None:
    """Gear/enum device from its running flag and level."""
    if unknown(active):
        return None
    if str(active).lower() != "on":
        return 0.0
    if spec["effort"] == "gear":
        n = num(level)
        if n is None:
            return None if unknown(level) else 0.0
        return gear_effort(True, int(n), spec["max"])
    if unknown(level):
        return None
    return float(spec["map"].get(str(level).lower(), 0.0))


def build_panel_series(raw: Mapping[Any, Series], classified: Mapping[str, Any]
                       ) -> tuple[dict[str, list[tuple[float, float | None]]],
                                  dict[str, list[tuple[float, float | None]]]]:
    """Raw per-source history -> (metric series, effort series)."""
    metric_series = {name: [(t, num(v)) for t, v in raw.get(ref, [])]
                     for name, ref in classified["metrics"].items()}
    output_series = {name: device_effort_series(spec, raw)
                     for name, spec in classified["devices"].items()}
    return metric_series, output_series


def merge_history(cached: Mapping[Any, Series], new: Mapping[Any, Series],
                  window_start: float) -> dict[Any, list[tuple[float, Any]]]:
    """Extend a cached recorder window with new rows and slide its start."""
    out: dict[Any, list[tuple[float, Any]]] = {}
    for key in set(cached) | set(new):
        old = list(cached.get(key) or [])
        last_t = old[-1][0] if old else float("-inf")
        for t, v in new.get(key) or ():
            if t <= last_t:
                continue
            if not old or old[-1][1] != v:
                old.append((t, v))
            last_t = t
        if not old:
            continue
        j = 0
        while j < len(old) and old[j][0] < window_start:
            j += 1
        k = j
        while k < len(old) and old[k][0] == window_start:
            k += 1
        if j:
            head = (window_start, old[j - 1][1])
            rest = old[k:]
            if rest and rest[0][1] == head[1]:
                rest = rest[1:]
            old = [head, *rest]
        out[key] = old
    return out
