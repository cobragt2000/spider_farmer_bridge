"""Control-readiness analyses: switch-on step responses and the forecast self-test.

Port of the original code (pure, no HA). The "linked devices" grouping that the original
docstring describes was never implemented there and is not here either.

Changed ("Adaptive climate: confidence from forecast skill"): the self-test also
forecasts 1 h and 3 h ahead (``horizons``: skill per horizon, None without enough windows); the
15-min ``status``/``skill``/``windows`` are the original. :func:`skill_score` turns the three
skills into the 0..1 score the published confidence is made of (F5: a 15-min test
cannot clear a model whose drift predicts frost).
"""
from __future__ import annotations

import bisect
import math
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from .model import MetricModel, Sample

# Step responses.
ON_LEVEL = 1.0
STEP_LAGS_MIN = (1, 2, 3, 5, 8, 10, 15, 20, 30)
STEP_MIN_EVENTS = 5
STEP_MAX_GAP_S = 600.0

# Forecast self-test.
SELFTEST_HORIZON_S = 900.0
SELFTEST_HOLDOUT_FRAC = 0.2
SELFTEST_MIN_HOLDOUT_S = 2 * 3600.0
SELFTEST_MIN_SPAN_S = 6 * 3600.0
SELFTEST_WINDOW_STEP_S = 300.0
SELFTEST_MIN_WINDOWS = 10
SELFTEST_MAX_STEP_S = 600.0
SELFTEST_PENALTY = 0.5
SKILL_HORIZONS_S = (900.0, 3600.0, 10800.0)

FitFn = Callable[[Sequence[Sample], Sequence[str], Sequence[str]], Mapping[str, MetricModel]]


def _value_at(times: Sequence[float], vals: Sequence[float], t: float,
              tol_s: float) -> float | None:
    """Latest value at or before t within tol_s."""
    j = bisect.bisect_right(times, t) - 1
    if j < 0 or t - times[j] > tol_s:
        return None
    v = vals[j]
    return None if math.isnan(v) else v


def step_responses(samples: Sequence[Sample], metrics: Sequence[str],
                   devices: Sequence[str]) -> dict[str, dict[str, dict[str, Any]]]:
    """{metric: {device: {events, change, start_min, t63_min}}} from off→on switches."""
    ordered = sorted(samples, key=lambda s: s.t)
    if len(ordered) < 3:
        return {}
    times = [s.t for s in ordered]
    out: dict[str, dict[str, dict[str, Any]]] = {}
    for m in metrics:
        vals = [float(s.metrics[m]) if s.metrics.get(m) is not None else math.nan
                for s in ordered]
        base: dict[int, float] = {}
        stride = max(1, len(ordered) // 2000)
        for lag in STEP_LAGS_MIN:
            tot, n = 0.0, 0
            for i in range(0, len(ordered), stride):
                a = vals[i]
                b = _value_at(times, vals, times[i] + lag * 60.0, max(180.0, lag * 30.0))
                if not math.isnan(a) and b is not None:
                    tot += b - a
                    n += 1
            base[lag] = tot / n if n else 0.0
        per_dev: dict[str, dict[str, Any]] = {}
        for d in devices:
            outs = [float(s.outputs.get(d, 0.0) or 0.0) for s in ordered]
            events = [i for i in range(1, len(ordered))
                      if outs[i] > ON_LEVEL >= outs[i - 1]
                      and times[i] - times[i - 1] <= STEP_MAX_GAP_S]
            if len(events) < STEP_MIN_EVENTS:
                continue
            by_lag: dict[int, float] = {}
            for lag in STEP_LAGS_MIN:
                tot, n = 0.0, 0
                for i in events:
                    a = vals[i]
                    b = _value_at(times, vals, times[i] + lag * 60.0, max(180.0, lag * 30.0))
                    if not math.isnan(a) and b is not None:
                        tot += b - a
                        n += 1
                if n:
                    by_lag[lag] = tot / n - base[lag]
            if not by_lag:
                continue
            peak = by_lag[max(by_lag, key=lambda k: abs(by_lag[k]))]
            start = next((lag for lag in sorted(by_lag) if abs(by_lag[lag]) >= 0.25 * abs(peak)),
                         None)
            t63 = next((lag for lag in sorted(by_lag) if abs(by_lag[lag]) >= 0.63 * abs(peak)),
                       None)
            per_dev[d] = {"events": len(events), "change": round(peak, 3),
                          "start_min": start, "t63_min": t63}
        if per_dev:
            out[m] = per_dev
    return out


def _simulate(model: MetricModel, ordered: Sequence[Sample], metric: str, i0: int,
              horizon_s: float) -> tuple[float, float, float] | None:
    """Roll ``model`` forward from sample i0 with the real outputs."""
    s0 = ordered[i0]
    x0 = s0.metrics.get(metric)
    if x0 is None:
        return None
    x = float(x0)
    t_end = s0.t + horizon_s
    amb_key = f"ambient_{metric}"
    j = i0
    while j + 1 < len(ordered) and ordered[j + 1].t <= t_end:
        a, b = ordered[j], ordered[j + 1]
        dt = b.t - a.t
        if dt > SELFTEST_MAX_STEP_S:
            return None
        rate = model.drift + sum(g * float(a.outputs.get(d, 0.0) or 0.0)
                                 for d, g in model.gains.items())
        for d, g in (model.vent or {}).items():
            amb = a.outputs.get(amb_key)
            if amb is not None:
                rate += g * float(a.outputs.get(d, 0.0) or 0.0) * (float(amb) - x)
        x += rate * dt / 60.0
        j += 1
    end = ordered[j]
    if t_end - end.t > 120.0 or end.metrics.get(metric) is None:
        return None
    return float(x0), x, float(end.metrics[metric])


def _simulate_multi(model: MetricModel, ordered: Sequence[Sample], metric: str, i0: int,
                    horizons_s: Sequence[float]) -> list[tuple[float, float, float] | None]:
    """Like :func:`_simulate`, one roll per start for several horizons (ascending)."""
    s0 = ordered[i0]
    x0 = s0.metrics.get(metric)
    out: list[tuple[float, float, float] | None] = [None] * len(horizons_s)
    if x0 is None:
        return out
    x = float(x0)
    amb_key = f"ambient_{metric}"
    j = i0
    for hi, hz in enumerate(horizons_s):
        t_end = s0.t + hz
        while j + 1 < len(ordered) and ordered[j + 1].t <= t_end:
            a, b = ordered[j], ordered[j + 1]
            dt = b.t - a.t
            if dt > SELFTEST_MAX_STEP_S:
                return out
            rate = model.drift + sum(g * float(a.outputs.get(d, 0.0) or 0.0)
                                     for d, g in model.gains.items())
            for d, g in (model.vent or {}).items():
                amb = a.outputs.get(amb_key)
                if amb is not None:
                    rate += g * float(a.outputs.get(d, 0.0) or 0.0) * (float(amb) - x)
            x += rate * dt / 60.0
            j += 1
        end = ordered[j]
        if t_end - end.t > 120.0 or end.metrics.get(metric) is None:
            if j + 1 >= len(ordered):
                return out
            continue
        out[hi] = (float(x0), x, float(end.metrics[metric]))
    return out


def _horizon_skills(md: MetricModel, ordered: Sequence[Sample], metric: str, test_i0: int
                    ) -> dict[str, float | None]:
    """Skill vs persistence at 15 min / 1 h / 3 h on the held-back stretch."""
    err = [0.0] * len(SKILL_HORIZONS_S)
    naive = [0.0] * len(SKILL_HORIZONS_S)
    cnt = [0] * len(SKILL_HORIZONS_S)
    next_start = -1.0
    last_t = ordered[-1].t
    for i in range(test_i0, len(ordered)):
        if ordered[i].t < next_start or ordered[i].t + SKILL_HORIZONS_S[0] > last_t:
            continue
        res = _simulate_multi(md, ordered, metric, i, SKILL_HORIZONS_S)
        if res[0] is None:
            continue
        next_start = ordered[i].t + SELFTEST_WINDOW_STEP_S
        for hi, r in enumerate(res):
            if r is None or ordered[i].t + SKILL_HORIZONS_S[hi] > last_t:
                continue
            x0, pred, actual = r
            err[hi] += abs(actual - pred)
            naive[hi] += abs(actual - x0)
            cnt[hi] += 1
    out: dict[str, float | None] = {}
    for hi, hz in enumerate(SKILL_HORIZONS_S):
        key = str(int(hz // 60))
        ok = cnt[hi] >= SELFTEST_MIN_WINDOWS and naive[hi] > 1e-9
        out[key] = round(1.0 - err[hi] / naive[hi], 3) if ok else None
    return out


def skill_score(test: Mapping[str, Any] | None) -> float:
    """0..1: mean of the 15 min / 1 h / 3 h skills, each clipped to 0..1 (missing = 0)."""
    hz = (test or {}).get("horizons") or {}
    vals = [max(0.0, min(1.0, float(v))) if isinstance(v, int | float) else 0.0
            for v in (hz.get(str(int(h // 60))) for h in SKILL_HORIZONS_S)]
    return sum(vals) / len(vals)


def forecast_selftest(samples: Sequence[Sample], metrics: Sequence[str],
                      devices: Sequence[str], fit: FitFn) -> dict[str, dict[str, Any]]:
    """{metric: {status, skill, windows, horizon_min}} on the held-back stretch."""
    ordered = sorted(samples, key=lambda s: s.t)
    pending: dict[str, dict[str, Any]] = {
        m: {"status": "pending", "skill": None, "windows": 0,
            "horizon_min": int(SELFTEST_HORIZON_S // 60)} for m in metrics}
    if len(ordered) < 50:
        return pending
    span = ordered[-1].t - ordered[0].t
    if span < SELFTEST_MIN_SPAN_S:
        return pending
    hold = max(SELFTEST_MIN_HOLDOUT_S, SELFTEST_HOLDOUT_FRAC * span)
    t_split = ordered[-1].t - hold
    train = [s for s in ordered if s.t < t_split]
    test_i0 = next((i for i, s in enumerate(ordered) if s.t >= t_split), len(ordered))
    if len(train) < 50:
        return pending
    models = fit(train, list(metrics), list(devices))
    out: dict[str, dict[str, Any]] = {}
    for m in metrics:
        md = models.get(m)
        if md is None:
            out[m] = pending[m]
            continue
        err = naive = 0.0
        n = 0
        next_start = -1.0
        for i in range(test_i0, len(ordered)):
            if ordered[i].t < next_start or ordered[i].t + SELFTEST_HORIZON_S > ordered[-1].t:
                continue
            r = _simulate(md, ordered, m, i, SELFTEST_HORIZON_S)
            if r is None:
                continue
            x0, pred, actual = r
            err += abs(actual - pred)
            naive += abs(actual - x0)
            n += 1
            next_start = ordered[i].t + SELFTEST_WINDOW_STEP_S
        horizons = _horizon_skills(md, ordered, m, test_i0)
        if n < SELFTEST_MIN_WINDOWS or naive <= 1e-9:
            out[m] = dict(pending[m], windows=n, horizons=horizons)
            continue
        skill = 1.0 - err / naive
        out[m] = {"status": "passed" if skill > 0 else "failed", "skill": round(skill, 3),
                  "windows": n, "horizon_min": int(SELFTEST_HORIZON_S // 60),
                  "horizons": horizons}
    return out


def penalised_confidence(confidence: float, test: Mapping[str, Any] | None) -> float:
    """Halved when the self-test failed."""
    if test and test.get("status") == "failed":
        return round(confidence * SELFTEST_PENALTY, 4)
    return confidence
