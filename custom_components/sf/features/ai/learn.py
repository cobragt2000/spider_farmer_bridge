"""Learning passes and the published result shape. Pure.

Result: ``{confidence, models, samples, [day], [night], steps, [_slow]}``; ``models`` is
``{metric: {drift, gains, vent, n, r2, confidence, [forecast]}}``.

Changed ("Adaptive climate"):

- H1: :func:`to_display_units` returns a converted copy. The original code multiplied the cached
  step-response dicts in place, so with °F and the store on the switch-on
  "change" grew by a factor of 1.8 on every 15-s pass until the cache expired (H1).
- Day/night fits get the other regime's sample times so no row spans it (model.py).
- :func:`learn_windowed` (M3): the 1/3/7-day levels sum folded per-hour statistics instead of
  refitting their whole window every pass (window.py); same models refit.

Honest uncertainty ("Adaptive climate: honest uncertainty" and "confidence from
forecast skill"): every model also carries ``gain_se``, ``gain_status``, ``switches`` and
``groups`` (model.py); its ``confidence`` (0..1) and the regime's ``confidence`` (0..100) are the
forecast skill vs "no change" at 15 min / 1 h / 3 h (readiness.skill_score) instead of data volume
x R². :func:`combine` builds the sensor state from the rate models and the heat model
(thermal.py): per metric the better of the two, then the mean.
"""
from __future__ import annotations

import copy
import math
from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any

import numpy as np

from . import thermal as TH
from .classify import light_keys as find_lights
from .classify import thermal_kinds
from .model import (
    DENOISE_HALF_SEC,
    FULL_SAMPLES,
    FULL_SPAN_S,
    FitStats,
    IncrementalFit,
    MetricModel,
    Sample,
    fit_models,
    overall_confidence,
    regime_split,
)
from .readiness import forecast_selftest, skill_score, step_responses
from .series import Series, build_samples

# Slow analyses on the 'all data' level use the newest 10 days.
READINESS_SPAN_S = 10 * 86400.0


def _round(v: float | None, nd: int) -> float | None:
    return None if v is None else round(v, nd)


def summarize(models: Mapping[str, MetricModel], nsamples: int) -> dict[str, Any]:
    """Shared result shape plus the uncertainty keys (module doc)."""
    summary = {
        m: {"drift": round(md.drift, 5),
            "gains": {d: round(g, 5) for d, g in md.gains.items()},
            "vent": {d: round(g, 6) for d, g in (md.vent or {}).items()},
            "n": md.n, "r2": md.r2, "confidence": md.confidence,
            "gain_se": {d: _round(md.se.get(d), 5) for d in md.gains},
            "gain_status": {d: md.status.get(d, "inactive") for d in md.gains},
            "switches": {d: int(md.switches.get(d, 0)) for d in md.gains},
            "groups": [list(g) for g in md.groups]}
        for m, md in models.items()}
    return {"confidence": overall_confidence(models), "models": summary, "samples": nsamples}


def compute_slow(samples: Sequence[Sample], metrics: Sequence[str], devices: Sequence[str],
                 regimes: Mapping[str, tuple[Sequence[Sample], float, float | None, Sequence[float]]],
                 denoise_sec: float) -> dict[str, Any]:
    """Step responses + per-regime forecast self-test."""
    slow: dict[str, Any] = {"steps": step_responses(samples, metrics, devices), "selftest": {}}
    for reg, (rs, fs, fsp, gaps) in regimes.items():

        def _fit(s: Sequence[Sample], m: Sequence[str], d: Sequence[str], *, fs: float = fs,
                 fsp: float | None = fsp, gaps: Sequence[float] = gaps
                 ) -> dict[str, MetricModel]:
            return fit_models(s, m, d, fs, denoise_sec, full_span_s=fsp, gaps=gaps)

        slow["selftest"][reg] = forecast_selftest(rs, metrics, devices, _fit)
    return slow


def _regimes(samples: Sequence[Sample], lights: Sequence[str], full_samples: float,
             full_span_s: float | None
             ) -> dict[str, tuple[list[Sample], float, float | None, list[float]]]:
    """{regime: (samples, full_samples, full_span_s, gaps)}; day/night get half bars."""
    split = regime_split(samples, lights)
    out: dict[str, tuple[list[Sample], float, float | None, list[float]]] = {
        "all": (split["all"][0], full_samples, full_span_s, [])}
    if lights:
        half = max(1.0, full_samples / 2.0)
        half_span = full_span_s / 2.0 if full_span_s else None
        for reg in ("day", "night"):
            out[reg] = (split[reg][0], half, half_span, split[reg][1])
    return out


def result(samples: Sequence[Sample], metrics: Sequence[str], devices: Sequence[str],
           full_samples: float = FULL_SAMPLES, denoise_sec: float = DENOISE_HALF_SEC, *,
           slow: dict[str, Any] | None = None, light_keys: Sequence[str] | None = None,
           full_span_s: float | None = None) -> dict[str, Any]:
    """Combined model plus day/night models."""
    metrics, devices = list(metrics), list(devices)
    lights = (find_lights(devices) if light_keys is None
              else [d for d in light_keys if d in devices])
    regimes = _regimes(samples, lights, full_samples, full_span_s)
    fresh = slow is None
    if slow is None:
        slow = compute_slow(samples, metrics, devices, regimes, denoise_sec)
    fitted = {reg: (fit_models(rs, metrics, devices, fs, denoise_sec, full_span_s=fsp, gaps=gaps),
                    len(rs))
              for reg, (rs, fs, fsp, gaps) in regimes.items()}
    return assemble(fitted, slow, fresh)


def assemble(fitted: Mapping[str, tuple[Mapping[str, MetricModel], int]], slow: Mapping[str, Any],
             fresh: bool) -> dict[str, Any]:
    """Result from {regime: (models, samples)} + slow analyses.

    The cached ``slow`` is never handed out by reference (H1): ``steps`` is a deep copy.
    """
    out: dict[str, Any] = {}
    for reg, (fit, nsamples) in fitted.items():
        tests = (slow.get("selftest") or {}).get(reg) or {}
        models = {m: replace(md, confidence=round(skill_score(tests.get(m)), 4))
                  for m, md in fit.items()}
        summ = summarize(models, nsamples)
        summ["confidence"] = (round(100.0 * sum(md.confidence for md in models.values())
                                    / len(models), 1) if models else 0.0)
        for m, t in tests.items():
            if m in summ["models"]:
                summ["models"][m]["forecast"] = dict(t)
        if reg == "all":
            out = {**summ, **{k: v for k, v in out.items() if k in ("day", "night")}}
        else:
            out[reg] = summ
    out["steps"] = copy.deepcopy(slow.get("steps") or {})
    if fresh:
        out["_slow"] = slow
    return out


def learn_incremental(inc: IncrementalFit, totals: Mapping[tuple[str, str], FitStats],
                      readiness: Sequence[Sample], slow: dict[str, Any] | None = None,
                      full_span_s: float = FULL_SPAN_S) -> dict[str, Any]:
    """Slow ('all data') level from IncrementalFit totals."""
    metrics, devices = inc.metrics, inc.devices
    fresh = slow is None
    if slow is None:
        slow = {"steps": step_responses(readiness, metrics, devices), "selftest": {}}
        rsets = regime_split(readiness, inc.lights)
        for reg in inc.regimes:
            rs = rsets.get(reg, ([], []))[0]
            span = full_span_s if reg == "all" else full_span_s / 2.0

            def _train_models(train: Sequence[Sample], _m: Sequence[str], _d: Sequence[str],
                              reg: str = reg, rs: Sequence[Sample] = rs,
                              span: float = span) -> dict[str, MetricModel]:
                t_split = rs[len(train)].t if len(train) < len(rs) else float("inf")
                hold = inc.scan(readiness, t_split, math.inf, None, seed_from=-math.inf,
                                only_regime=reg)
                return {m: inc.model(totals[(reg, m)] - hold[(reg, m)], m, span) for m in metrics}

            slow["selftest"][reg] = forecast_selftest(rs, metrics, devices, _train_models)
    fitted: dict[str, tuple[Mapping[str, MetricModel], int]] = {}
    for reg in inc.regimes:
        span = full_span_s if reg == "all" else full_span_s / 2.0
        fitted[reg] = ({m: inc.model(totals[(reg, m)], m, span, blocks=inc.blocks((reg, m)))
                        for m in metrics},
                       totals[(reg, metrics[0])].ns if metrics else 0)
    return assemble(fitted, slow, fresh)


def learn_windowed(inc: IncrementalFit, totals: Mapping[tuple[str, str], FitStats],
                   window: Sequence[Sample] | None, *, slow: dict[str, Any] | None,
                   span: float, denoise_sec: float,
                   blocks: Mapping[tuple[str, str], Sequence[FitStats]] | None = None
                   ) -> dict[str, Any]:
    """A windowed level from summed window statistics (M3). ``window`` (all samples of the
    window) is only needed when the slow analyses are due; they are computed exactly refit does (-> _result)."""
    metrics, devices = inc.metrics, inc.devices
    fresh = slow is None
    if slow is None:
        regimes = _regimes(window or [], inc.lights, FULL_SAMPLES, span)
        slow = compute_slow(window or [], metrics, devices, regimes, denoise_sec)
    fitted: dict[str, tuple[Mapping[str, MetricModel], int]] = {}
    for reg in inc.regimes:
        reg_span = span if reg == "all" else span / 2.0
        fs = FULL_SAMPLES if reg == "all" else max(1.0, FULL_SAMPLES / 2.0)
        fitted[reg] = ({m: inc.model(totals[(reg, m)], m, reg_span, fs,
                                     blocks=(blocks or {}).get((reg, m))) for m in metrics},
                       totals[(reg, metrics[0])].ns if metrics else 0)
    return assemble(fitted, slow, fresh)


def learn(metric_series: Mapping[str, Series], output_series: Mapping[str, Series], *,
          step_s: float = 120.0, slow: dict[str, Any] | None = None,
          light_keys: Sequence[str] | None = None) -> dict[str, Any]:
    """Recorder path: grid on whole multiples of ``step_s``."""
    firsts = [s[0][0] for s in (*metric_series.values(), *output_series.values()) if s]
    t0 = math.ceil(max(firsts) / step_s) * step_s if firsts else None
    samples = build_samples(metric_series, output_series, step_s=step_s, t0=t0)
    return result(samples, list(metric_series), list(output_series), slow=slow,
                  light_keys=light_keys)


def learn_samples(samples: Sequence[Sample], metrics: Sequence[str], devices: Sequence[str],
                  full_samples: float = FULL_SAMPLES, denoise_sec: float = DENOISE_HALF_SEC, *,
                  slow: dict[str, Any] | None = None, light_keys: Sequence[str] | None = None,
                  full_span_s: float | None = None) -> dict[str, Any]:
    """Store path from pre-built samples."""
    return result(samples, metrics, devices, full_samples, denoise_sec, slow=slow,
                  light_keys=light_keys, full_span_s=full_span_s)


def to_celsius(value: float | None, unit: Any) -> float | None:
    """Absolute temperature in ``unit`` -> °C."""
    if value is None:
        return None
    u = str(unit or "").strip().upper()
    if u.endswith("F"):
        return (float(value) - 32.0) * 5.0 / 9.0
    if u == "K":
        return float(value) - 273.15
    return float(value)


def to_display_units(res: Mapping[str, Any], unit: Any) -> dict[str, Any]:
    """Store-path results (°C) in the tent sensor's unit, as a NEW dict (H1)."""
    out = dict(res)
    if not str(unit or "").strip().upper().endswith("F"):
        return out
    k = 9.0 / 5.0
    for key in ("day", "night"):
        if isinstance(out.get(key), dict):
            out[key] = dict(out[key])
    parts: list[dict[str, Any]] = [out] + [out[r] for r in ("day", "night")
                                           if isinstance(out.get(r), dict)]
    for part in parts:
        models = part.get("models")
        if not models or not models.get("temperature"):
            continue
        md = dict(models["temperature"])
        md["drift"] = round(md["drift"] * k, 5)
        md["gains"] = {d: round(g * k, 5) for d, g in md["gains"].items()}
        if isinstance(md.get("gain_se"), dict):
            md["gain_se"] = {d: None if v is None else round(v * k, 5)
                             for d, v in md["gain_se"].items()}
        part["models"] = {**models, "temperature": md}
    steps = out.get("steps") or {}
    if steps.get("temperature"):
        out["steps"] = dict(steps)
        temp: dict[str, Any] = {}
        for dev, st in steps["temperature"].items():
            conv = st
            if isinstance(st, dict) and st.get("change") is not None:
                conv = {**st, "change": round(st["change"] * k, 3)}
            temp[dev] = conv
        out["steps"]["temperature"] = temp
    return out


# ── heat model and the combined confidence ───────────────────────────────────

THERMAL_MAX_DAYS = 10.0


def thermal_result(temp_c: Series, outputs: Mapping[str, Series], classified: Mapping[str, Any],
                   *, ambient_c: Series | None, ambient_id: str | None, t0: float, t1: float,
                   unit: Any, now: float | None = None, jackknife: bool = True,
                   keep: dict[str, Any] | None = None) -> dict[str, Any]:
    """The heat model's published summary (thermal.py) in the tent sensor's display unit.

    ``temp_c``/``ambient_c`` in °C; ``outputs`` are the device efforts 0..100 (W for power
    inputs) as the rate models get them. ``keep`` holds ``carry`` between calls: when it is there
    the last full fit is refreshed instead of repeated (thermal.Carry); a full fit fills it."""
    t0 = max(t0, t1 - THERMAL_MAX_DAYS * 86400.0)
    units, kinds = thermal_kinds(classified)
    outs = {d: s for d, s in outputs.items() if d in units}
    # numpy on Apple Accelerate warns spuriously in matmul; results are checked below instead
    with np.errstate(all="ignore"):
        grid = TH.make_grid(temp_c, outs, units=units, kinds=kinds, ambient=ambient_c, t0=t0,
                            t1=t1)
        if grid is None:
            data: dict[str, Any] = {"status": "pending", "reason": "no_data"}
        else:
            summ = TH.summarize(grid, ambient_id=ambient_id, now=now, jackknife_on=jackknife,
                                prev=(keep or {}).get("carry"))
            data = summ.data
            if keep is not None:
                keep["carry"] = summ.carry
        out: dict[str, Any] = _finite(TH.to_display(data, str(unit or "")))
    if out.get("status") != "ok":
        out.setdefault("confidence", 0.0)
    return out


def _finite(obj: Any) -> Any:
    """NaN / inf -> None everywhere (the attributes must stay valid JSON)."""
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k: _finite(v) for k, v in obj.items()}
    if isinstance(obj, list | tuple):
        return [_finite(v) for v in obj]
    return obj


def combine(res: dict[str, Any], thermal: Mapping[str, Any] | None) -> dict[str, Any]:
    """Sensor state: per metric the better score of its rate model and (temperature) the heat
    model, then their mean x 100; the parts are published as ``confidence_parts``."""
    parts: dict[str, dict[str, Any]] = {}
    for m, md in (res.get("models") or {}).items():
        parts[m] = {"score": float(md.get("confidence") or 0.0), "source": "rate"}
    if thermal and thermal.get("status") == "ok":
        ts = round(float(thermal.get("confidence") or 0.0) / 100.0, 4)
        if ts > parts.get("temperature", {}).get("score", -1.0):
            parts["temperature"] = {"score": ts, "source": "thermal"}
    res["confidence_parts"] = parts
    res["confidence"] = (round(100.0 * sum(p["score"] for p in parts.values()) / len(parts), 1)
                         if parts else 0.0)
    return res
