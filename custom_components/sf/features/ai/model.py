"""Adaptive climate: the pure learning core (port of the original code; no HA, no actuation).

Per metric one duration-weighted least-squares fit of the rate of change::

    d(metric)/dt ≈ drift + Σ_device gain[device] * output[device]

``output`` is a device's effort on a 0..100 scale. The blower gets
an extra ventilation column output x (intake - tent) when an intake reference covers at least half
of the samples. Results are numerically the original; the two changes are listed
in ("Adaptive climate"):

- ``MIN_DT_S`` is 4.5 s instead of 5 s: the capture polls every 5 s, so timer jitter made
  consecutive captures 4.99 s apart and the original code dropped those rows (Low).
- Inside the day or night regime a row whose interval contains a sample of the other regime is
  dropped (``gaps``). The original code let such rows span up to 65 min of the other regime
  (Low). Normal light cycles never produce such rows, so typical results
  are unchanged.

Honest uncertainty ("Adaptive climate: honest uncertainty", F4/F5):

- A device is learned only with switchings in at least ``MIN_SWITCHES`` separate half hours
  (a switching: the raw output moved by ``SWITCH_STEP`` since the previous sample - on/off, a
  speed step, not a fade step; several in one UTC half hour count once, so a burst is one
  event), besides the old variance threshold. The 27-minute blower burst of 14.11. (8 switchings,
  caused by the reading) no longer yields a published gain. Switch counts and the per-day blocks
  are additive over rows (a scan loads ``IncrementalFit.ctx`` >= one half hour of context), so
  incremental and windowed fits stay exact.
- Devices whose outputs correlate above ``COLLINEAR_R`` (a fan that always runs with the mister)
  are fitted as ONE combined input; each member's ``gains`` entry is an equal share of the group's
  gain (so the shares add up to the group's effect) and ``groups`` lists the members.
- Every gain gets a leave-one-day-out jackknife standard error from per-day sufficient statistics
  (``se``, None below ``JACKKNIFE_MIN_BLOCKS`` days) and a ``status``: significant (|g| > 2 SE),
  uncertain, pending (no SE yet) or inactive (not learned).
"""
from __future__ import annotations

import bisect
import math
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

# Usable interval between two samples.
MIN_DT_S = 4.5
MAX_DT_S = 3900.0
# Confidence calibration.
FULL_SAMPLES = 7200
R2_FULL = 0.25
FULL_SPAN_S = 10 * 86400.0
# Denoising of noise-limited metrics only.
DENOISE_METRICS = ("temperature",)
DENOISE_FRAMES = 2.0
DENOISE_HALF_SEC = 300.0
# Columns with too little variance are dropped.
MIN_OUTPUT_VAR = 1.0
VENT_DEVICES = ("blower",)
MIN_VENT_VAR = 25.0
# Honest uncertainty (module doc).
MIN_SWITCHES = 4
SWITCH_STEP = 10.0          # an output change of 10 points (or 10 W) since the previous sample
SWITCH_SLOT_S = 1800.0      # switchings in one UTC half hour count once
COLLINEAR_R = 0.95
JACKKNIFE_MIN_BLOCKS = 3
SIGNIFICANT_SE = 2.0
BLOCK_S = 86400.0

Rows = tuple[np.ndarray, np.ndarray, np.ndarray, int, int, float]
SeedMap = Mapping[tuple[str, str], float]


@dataclass(frozen=True)
class Sample:
    """One moment: timestamp, metric readings, device outputs (0..100)."""

    t: float
    metrics: Mapping[str, float]
    outputs: Mapping[str, float]


@dataclass(frozen=True)
class MetricModel:
    """Learned response of one metric. ``gains`` in Δmetric/min per output-%."""

    metric: str
    drift: float
    gains: Mapping[str, float]
    n: int
    r2: float
    confidence: float
    vent: Mapping[str, float] = field(default_factory=dict)
    se: Mapping[str, float | None] = field(default_factory=dict)
    status: Mapping[str, str] = field(default_factory=dict)
    switches: Mapping[str, int] = field(default_factory=dict)
    groups: tuple[tuple[str, ...], ...] = ()


def _time_smooth(times: Sequence[float], vals: Sequence[float], half_sec: float) -> list[float]:
    """Centered time-window mean, NaN skipped."""
    isnan = math.isnan
    n = len(vals)
    out = [math.nan] * n
    lo = hi = 0
    for i in range(n):
        t = times[i]
        while times[lo] < t - half_sec:
            lo += 1
        hi = max(hi, i)
        while hi + 1 < n and times[hi + 1] <= t + half_sec:
            hi += 1
        s = 0.0
        c = 0
        for j in range(lo, hi + 1):
            v = vals[j]
            if not isnan(v):
                s += v
                c += 1
        out[i] = s / c if c else math.nan
    return out


def _spans_gap(gaps: Sequence[float], t0: float, t1: float) -> bool:
    """Does a sample of the other regime lie strictly inside (t0, t1)?"""
    if not gaps:
        return False
    j = bisect.bisect_right(gaps, t0)
    return j < len(gaps) and gaps[j] < t1


def rows_dt(samples: Sequence[Sample], metric: str, devices: Sequence[str],
            smooth_sec: float = 0.0, vent_devices: Sequence[str] = (), *,
            gaps: Sequence[float] = (), times: list[float] | None = None
            ) -> tuple[np.ndarray, np.ndarray, np.ndarray, list[str]]:
    """(X, y, dt, vdevs) from consecutive usable sample pairs; ``times`` collects the
    start time of every row."""
    ordered = sorted(samples, key=lambda s: s.t)
    amb_key = f"ambient_{metric}"
    n = len(ordered)
    have = sum(1 for s in ordered if s.outputs.get(amb_key) is not None)
    coverage = (have / n) if n else 0.0
    vdevs = [d for d in vent_devices if d in devices] if coverage >= 0.5 else []
    X, y, dt, _ns, _na, _seed = rows_core(ordered, metric, devices, smooth_sec, vdevs, gaps=gaps,
                                          times=times)
    return X, y, dt, vdevs


@dataclass
class _Channels:
    times: list[float]
    mv: list[float]
    dv: dict[str, list[float]]
    av: list[float]


def _channels(ordered: Sequence[Sample], metric: str, devices: Sequence[str],
              smooth_sec: float, vcols: Sequence[str]) -> _Channels:
    """Metric, device and intake channels, smoothed when asked."""
    times = [s.t for s in ordered]
    mv = [float(s.metrics[metric]) if s.metrics.get(metric) is not None else math.nan
          for s in ordered]
    dv = {d: [float(s.outputs.get(d, 0.0)) for s in ordered] for d in devices}
    amb_key = f"ambient_{metric}"
    av = [float(s.outputs[amb_key]) if s.outputs.get(amb_key) is not None else math.nan
          for s in ordered]
    if smooth_sec > 0 and ordered:
        mv = _time_smooth(times, mv, smooth_sec)
        dv = {d: _time_smooth(times, dv[d], smooth_sec) for d in devices}
        if vcols:
            av = _time_smooth(times, av, smooth_sec)
    return _Channels(times, mv, dv, av)


def _carry_intake(ch: _Channels, seed: float, seed_from: float, row_to: float) -> float:
    """Carry the intake value forward over gaps from ``seed``; the seed at ``row_to``."""
    last = seed
    times, av = ch.times, ch.av
    for i in range(len(av)):
        v = av[i]
        if not math.isnan(v):
            if times[i] >= seed_from:
                last = v
        else:
            av[i] = last
        if times[i] < row_to:
            seed = last
    return seed


def rows_core(ordered: Sequence[Sample], metric: str, devices: Sequence[str],
              smooth_sec: float, vcols: Sequence[str], *, row_from: float = -math.inf,
              row_to: float = math.inf, seed: float = math.nan,
              seed_from: float = -math.inf, gaps: Sequence[float] = (),
              times: list[float] | None = None, flags: list[list[float]] | None = None) -> Rows:
    """Row builder over a time-sorted (slice of a) stream.

    Only rows whose interval starts in [row_from, row_to) are returned; ``ns``/``na`` count the
    samples (with an intake reading) in that range; the intake value is carried forward from
    ``seed`` and returned as the new seed. ``gaps``: sorted times of the other regime's samples.
    ``times`` collects each row's start, ``flags`` its switch indicators (one per column).
    """
    amb_key = f"ambient_{metric}"
    ns = na = 0
    for s in ordered:
        if row_from <= s.t < row_to:
            ns += 1
            na += s.outputs.get(amb_key) is not None
    ch = _channels(ordered, metric, devices, smooth_sec, vcols)
    if vcols:
        seed = _carry_intake(ch, seed, seed_from, row_to)
    times_, mv, dv, av = ch.times, ch.mv, ch.dv, ch.av
    isnan = math.isnan
    xs: list[list[float]] = []
    ys: list[float] = []
    dts: list[float] = []
    last_sw = dict.fromkeys(devices, -math.inf)
    fl: list[float] = []
    for i in range(len(times_) - 1):
        if flags is not None:
            fl = _switch_flags(ordered, i, devices, last_sw)
        if not (row_from <= times_[i] < row_to):
            continue
        dt = times_[i + 1] - times_[i]
        if not (MIN_DT_S <= dt <= MAX_DT_S):
            continue
        pv, cv = mv[i], mv[i + 1]
        if isnan(pv) or isnan(cv):
            continue
        row = [dv[d][i] for d in devices]
        if any(isnan(x) for x in row) or _spans_gap(gaps, times_[i], times_[i + 1]):
            continue
        vent: list[float] = []
        if vcols:
            gap = av[i] - mv[i]
            vent = [dv[d][i] * (0.0 if isnan(gap) else gap) for d in vcols]
        ys.append((cv - pv) / (dt / 60.0))
        xs.append(row + vent + [1.0])
        dts.append(dt)
        if times is not None:
            times.append(times_[i])
        if flags is not None:
            flags.append(fl + [0.0] * (len(vcols) + 1))
    k = len(devices) + len(vcols) + 1
    return (np.asarray(xs, dtype=float).reshape(-1, k), np.asarray(ys, dtype=float),
            np.asarray(dts, dtype=float), ns, na, seed)


def _switch_flags(ordered: Sequence[Sample], i: int, devices: Sequence[str],
                  last_sw: dict[str, float]) -> list[float]:
    """1.0 per device when sample ``i`` is its first switching in this UTC half hour."""
    if not i:
        return [0.0] * len(devices)
    cur, prev = ordered[i].outputs, ordered[i - 1].outputs
    t = ordered[i].t
    out = []
    for d in devices:
        moved = abs(float(cur.get(d, 0.0) or 0.0) - float(prev.get(d, 0.0) or 0.0)) >= SWITCH_STEP
        first = moved and (last_sw[d] == -math.inf or math.floor(last_sw[d] / SWITCH_SLOT_S)
                           != math.floor(t / SWITCH_SLOT_S))
        if moved:
            last_sw[d] = t
        out.append(1.0 if first else 0.0)
    return out


def _confidence(n: int, r2: float, full_samples: float = FULL_SAMPLES) -> float:
    """Data volume x fit quality, each against an achievable goal."""
    vol = min(1.0, n / max(1.0, full_samples))
    quality = max(0.0, min(1.0, r2 / R2_FULL))
    return round(vol * quality, 4)


def _confidence_span(covered_s: float, r2: float, full_span_s: float) -> float:
    """Volume by covered time."""
    vol = min(1.0, covered_s / max(1.0, full_span_s))
    quality = max(0.0, min(1.0, r2 / R2_FULL))
    return round(vol * quality, 4)


@dataclass
class FitStats:
    """Additive sufficient statistics of the weighted fit: G = sum w x x', b = sum w x y."""

    G: np.ndarray
    b: np.ndarray
    yy: float = 0.0
    sw: float = 0.0
    n: int = 0
    ns: int = 0
    na: int = 0
    switches: np.ndarray | None = None       # per column: rows flagged as a switching; None =
                                             # not counted (rows given without flags: no gate)

    @classmethod
    def empty(cls, k: int, ns: int = 0, na: int = 0) -> FitStats:
        return cls(np.zeros((k, k)), np.zeros(k), ns=ns, na=na, switches=np.zeros(k))

    @classmethod
    def from_rows(cls, X: np.ndarray, y: np.ndarray, dt: np.ndarray, ns: int = 0,
                  na: int = 0, *, flags: np.ndarray | None = None) -> FitStats:
        w = np.asarray(dt, dtype=float)
        Xw = X * w[:, None]
        sw = None
        if flags is not None:
            fl = np.asarray(flags, dtype=float)
            sw = fl.reshape(-1, X.shape[1]).sum(axis=0) if fl.size else np.zeros(X.shape[1])
        return cls(X.T @ Xw, Xw.T @ y, float(np.dot(w * y, y)), float(w.sum()),
                   int(X.shape[0]), int(ns), int(na), sw)

    def _sw(self, o: FitStats, sign: float) -> np.ndarray | None:
        if self.switches is None or o.switches is None:
            return None
        return np.asarray(self.switches + sign * o.switches)

    def __add__(self, o: FitStats) -> FitStats:
        return FitStats(self.G + o.G, self.b + o.b, self.yy + o.yy, self.sw + o.sw,
                        self.n + o.n, self.ns + o.ns, self.na + o.na, self._sw(o, 1.0))

    def __sub__(self, o: FitStats) -> FitStats:
        return FitStats(self.G - o.G, self.b - o.b, self.yy - o.yy, self.sw - o.sw,
                        self.n - o.n, self.ns - o.ns, self.na - o.na, self._sw(o, -1.0))


def day_blocks(X: np.ndarray, y: np.ndarray, dt: np.ndarray, times: Sequence[float],
               flags: Sequence[Sequence[float]] | None = None) -> dict[float, FitStats]:
    """Sufficient statistics per UTC day of the row start (jackknife blocks)."""
    if not len(y):
        return {}
    days = np.floor(np.asarray(times, dtype=float) / BLOCK_S)
    fl = None if flags is None else np.asarray(flags, dtype=float).reshape(-1, X.shape[1])
    return {float(d): FitStats.from_rows(X[days == d], y[days == d], dt[days == d],
                                         flags=None if fl is None else fl[days == d])
            for d in np.unique(days)}


def merge_blocks(*parts: Mapping[float, FitStats]) -> dict[float, FitStats]:
    out: dict[float, FitStats] = {}
    for part in parts:
        for day, st in part.items():
            out[day] = out[day] + st if day in out else st
    return out


def _groups(G: np.ndarray, wsum: float, cols: Sequence[int]) -> list[list[int]]:
    """Columns (of ``cols``) whose weighted correlation exceeds COLLINEAR_R, as groups."""
    k = G.shape[0]
    mean = G[:, k - 1] / wsum
    cov = G / wsum - np.outer(mean, mean)
    parent = {c: c for c in cols}

    def root(c: int) -> int:
        while parent[c] != c:
            c = parent[c]
        return c

    for ia, a in enumerate(cols):
        for b in cols[ia + 1:]:
            va, vb = cov[a, a], cov[b, b]
            if va <= 0 or vb <= 0:
                continue
            if abs(cov[a, b] / math.sqrt(va * vb)) > COLLINEAR_R:
                parent[root(b)] = root(a)
    out: dict[int, list[int]] = {}
    for c in cols:
        out.setdefault(root(c), []).append(c)
    return list(out.values())


def _solve_merged(G: np.ndarray, b: np.ndarray, idx: Sequence[int], T: np.ndarray) -> np.ndarray:
    Gs = T.T @ G[np.ix_(idx, idx)] @ T
    bs = T.T @ b[idx]
    beta, *_ = np.linalg.lstsq(Gs, bs, rcond=None)
    return np.asarray(beta)


def model_from_stats(st: FitStats, metric: str, devices: Sequence[str],
                     vcols: Sequence[str] = (), use_vent: bool = True, *,
                     full_samples: float = FULL_SAMPLES,
                     full_span_s: float | None = None,
                     blocks: Sequence[FitStats] | None = None) -> MetricModel:
    """Solve one metric's model from stats with columns [devices, vent cols, intercept].

    ``blocks`` (per-day statistics that sum to ``st``) give the jackknife standard errors."""
    devices = list(devices)
    nd, nv = len(devices), len(vcols)
    k = nd + nv + 1
    n = int(st.n)
    if n < 2 or st.sw <= 0:
        return MetricModel(metric, 0.0, dict.fromkeys(devices, 0.0), n, 0.0, 0.0,
                           status=dict.fromkeys(devices, "inactive"))
    scale = n / st.sw
    G, bvec, yy = st.G * scale, st.b * scale, st.yy * scale
    wsum = float(n)
    mean = G[:, k - 1] / wsum
    var = np.diag(G) / wsum - mean ** 2
    swc = st.switches
    keep = [i for i in range(nd) if float(var[i]) > MIN_OUTPUT_VAR
            and (swc is None or swc[i] >= MIN_SWITCHES)]
    keep_v = [j for j in range(nv) if use_vent and float(var[nd + j]) > MIN_VENT_VAR]
    groups = _groups(G, wsum, keep)
    idx = [c for grp in groups for c in grp] + [nd + j for j in keep_v] + [k - 1]
    q = len(groups) + len(keep_v) + 1
    if n <= q:
        return MetricModel(metric, 0.0, dict.fromkeys(devices, 0.0), n, 0.0, 0.0,
                           status=dict.fromkeys(devices, "inactive"))
    T = np.zeros((len(idx), q))
    r = 0
    for gi, grp in enumerate(groups):
        for _c in grp:
            T[r, gi] = 1.0 / len(grp)
            r += 1
    for j in range(len(keep_v) + 1):
        T[r + j, len(groups) + j] = 1.0
    beta = _solve_merged(G, bvec, idx, T)
    Gs = T.T @ G[np.ix_(idx, idx)] @ T
    bs = T.T @ bvec[idx]
    ss_res = max(0.0, float(yy - 2.0 * beta @ bs + beta @ Gs @ beta))
    ybar = float(bvec[k - 1]) / wsum
    ss_tot = float(yy - wsum * ybar * ybar)
    r2 = 1.0 - ss_res / ss_tot if ss_tot > 1e-12 else 0.0
    se_beta = _jackknife(blocks, st, idx, T) if blocks else None
    gains = dict.fromkeys(devices, 0.0)
    se: dict[str, float | None] = dict.fromkeys(devices)
    status = dict.fromkeys(devices, "inactive")
    for gi, grp in enumerate(groups):
        share = float(beta[gi]) / len(grp)
        sh_se = None if se_beta is None else float(se_beta[gi]) / len(grp)
        for c in grp:
            name = devices[c]
            gains[name] = share
            se[name] = sh_se
            status[name] = ("pending" if sh_se is None else
                            "significant" if abs(share) > SIGNIFICANT_SE * sh_se else "uncertain")
    vent = {vcols[jj]: float(beta[len(groups) + j]) for j, jj in enumerate(keep_v)}
    conf = (_confidence_span(st.sw, r2, full_span_s) if full_span_s
            else _confidence(n, r2, full_samples))
    return MetricModel(metric, float(beta[-1]), gains, n, round(r2, 4), conf, vent, se, status,
                       {} if swc is None else {devices[i]: int(swc[i]) for i in range(nd)},
                       tuple(tuple(devices[c] for c in grp) for grp in groups if len(grp) > 1))


def _jackknife(blocks: Sequence[FitStats], total: FitStats, idx: Sequence[int],
               T: np.ndarray) -> np.ndarray | None:
    """Leave-one-block-out jackknife SE of the merged coefficients (same columns as the fit)."""
    ests = []
    for blk in blocks:
        if blk.n <= 0:
            continue
        rest = total - blk
        if rest.n <= T.shape[1] + 1 or rest.sw <= 0:
            continue
        sc = rest.n / rest.sw
        ests.append(_solve_merged(rest.G * sc, rest.b * sc, idx, T))
    if len(ests) < JACKKNIFE_MIN_BLOCKS:
        return None
    arr = np.asarray(ests)
    g = len(arr)
    return np.asarray(np.sqrt((g - 1) / g * np.sum((arr - arr.mean(axis=0)) ** 2, axis=0)))


def fit_metric_model(samples: Sequence[Sample], metric: str, devices: Sequence[str],
                     full_samples: float = FULL_SAMPLES, denoise_sec: float = DENOISE_HALF_SEC, *,
                     full_span_s: float | None = None,
                     gaps: Sequence[float] = ()) -> MetricModel:
    """Fit one metric, each row weighted by its interval length."""
    devices = list(devices)
    smooth = denoise_sec if metric in DENOISE_METRICS else 0.0
    ordered = sorted(samples, key=lambda s: s.t)
    amb_key = f"ambient_{metric}"
    have = sum(1 for s in ordered if s.outputs.get(amb_key) is not None)
    vdevs = ([d for d in VENT_DEVICES if d in devices]
             if ordered and have / len(ordered) >= 0.5 else [])
    times: list[float] = []
    flags: list[list[float]] = []
    X, y, dt, _ns, _na, _seed = rows_core(ordered, metric, devices, smooth, vdevs, gaps=gaps,
                                          times=times, flags=flags)
    return model_from_stats(FitStats.from_rows(X, y, dt, flags=np.asarray(flags)), metric,
                            devices, vdevs, True, full_samples=full_samples,
                            full_span_s=full_span_s,
                            blocks=list(day_blocks(X, y, dt, times, flags).values()))


def fit_models(samples: Sequence[Sample], metrics: Sequence[str], devices: Sequence[str],
               full_samples: float = FULL_SAMPLES, denoise_sec: float = DENOISE_HALF_SEC, *,
               full_span_s: float | None = None,
               gaps: Sequence[float] = ()) -> dict[str, MetricModel]:
    """A model per metric."""
    return {m: fit_metric_model(samples, m, devices, full_samples, denoise_sec,
                                full_span_s=full_span_s, gaps=gaps) for m in metrics}


def split_day_night(samples: Sequence[Sample], light_keys: Sequence[str],
                    threshold: float = 5.0) -> tuple[list[Sample], list[Sample]]:
    """(day, night): day when any light output exceeds ``threshold`` %."""
    day: list[Sample] = []
    night: list[Sample] = []
    for s in samples:
        lit = any(float(s.outputs.get(k, 0.0)) > threshold for k in light_keys)
        (day if lit else night).append(s)
    return day, night


def overall_confidence(models: Mapping[str, MetricModel]) -> float:
    """Half weakest, half mean, as a percentage."""
    if not models:
        return 0.0
    vals = [m.confidence for m in models.values()]
    return round(100.0 * (0.5 * min(vals) + 0.5 * sum(vals) / len(vals)), 1)


def regime_split(samples: Sequence[Sample],
                 light_keys: Sequence[str]) -> dict[str, tuple[list[Sample], list[float]]]:
    """{regime: (samples, sorted times of the other regime)} (plus the gap times)."""
    if not light_keys:
        return {"all": (list(samples), [])}
    day, night = split_day_night(samples, light_keys)
    return {"all": (list(samples), []),
            "day": (day, sorted(s.t for s in night)),
            "night": (night, sorted(s.t for s in day))}


def regime_samples(samples: Sequence[Sample], light_keys: Sequence[str]) -> dict[str, list[Sample]]:
    """{"all": samples} plus "day"/"night" subsets when there are lights."""
    return {reg: rs for reg, (rs, _gaps) in regime_split(samples, light_keys).items()}


Loader = Callable[[float, float | None], list[Sample]]


class IncrementalFit:
    """Exact running fit over an append-only stream.

    Rows that can no longer change are folded into FitStats per (regime, metric) once; an update
    reads only the recent tail. ``load(since, until)`` returns samples with since <= t < until.
    """

    CHUNK_S = 86400.0

    def __init__(self, metrics: Sequence[str], devices: Sequence[str],
                 light_keys: Sequence[str] = (), denoise_sec: float = DENOISE_HALF_SEC) -> None:
        self.metrics = list(metrics)
        self.devices = list(devices)
        self.lights = [d for d in light_keys if d in self.devices]
        self.denoise = float(denoise_sec)
        self.vcols = [d for d in VENT_DEVICES if d in self.devices]
        self.regimes = ["all"] + (["day", "night"] if self.lights else [])
        self.k = len(self.devices) + len(self.vcols) + 1
        self.folded = {(r, m): FitStats.empty(self.k) for r in self.regimes for m in self.metrics}
        self.seed: dict[tuple[str, str], float] = {
            (r, m): math.nan for r in self.regimes for m in self.metrics}
        self.h = max([self.smooth(m) for m in self.metrics] or [0.0])
        self.t_cut: float | None = None
        self.loaded = 0
        # Per-day statistics of the folded rows (jackknife blocks) and of the last tail scan.
        self.day_stats: dict[tuple[str, str], dict[float, FitStats]] = {
            key: {} for key in self.folded}
        self.tail: dict[tuple[str, str], dict[float, FitStats]] = {}

    def smooth(self, metric: str) -> float:
        return self.denoise if metric in DENOISE_METRICS else 0.0

    def scan(self, samples: Sequence[Sample], row_from: float, row_to: float,
             seeds: SeedMap | None = None, *, seed_from: float | None = None,
             only_regime: str | None = None) -> dict[Any, Any]:
        """FitStats per (regime, metric) of rows starting in [row_from, row_to); seeds under
        "_seed", per-day statistics under "_days"."""
        out: dict[Any, Any] = {"_seed": {}, "_days": {}}
        for reg, (rs, gaps) in regime_split(samples, self.lights).items():
            if only_regime is not None and reg != only_regime:
                continue
            for m in self.metrics:
                times: list[float] = []
                flags: list[list[float]] = []
                X, y, dt, ns, na, seed2 = rows_core(
                    rs, m, self.devices, self.smooth(m), self.vcols, row_from=row_from,
                    row_to=row_to, seed=(seeds or {}).get((reg, m), math.nan),
                    seed_from=row_from if seed_from is None else seed_from, gaps=gaps,
                    times=times, flags=flags)
                out[(reg, m)] = (FitStats.from_rows(X, y, dt, ns, na, flags=np.asarray(flags))
                                 if len(y) else FitStats.empty(self.k, ns, na))
                out["_days"][(reg, m)] = day_blocks(X, y, dt, times, flags)
                out["_seed"][(reg, m)] = seed2
        return out

    def fold(self, samples: Sequence[Sample], end: float) -> dict[Any, Any]:
        """Fold the rows starting in [t_cut, end) and advance ``t_cut``."""
        assert self.t_cut is not None
        st = self.scan(samples, self.t_cut, end, self.seed)
        for key in self.folded:
            self.folded[key] = self.folded[key] + st[key]
            self.day_stats[key] = merge_blocks(self.day_stats[key], st["_days"][key])
        self.seed = st["_seed"]
        self.t_cut = end
        return st

    def blocks(self, key: tuple[str, str]) -> list[FitStats]:
        """Jackknife blocks (UTC days) of the last ``update`` totals: folded rows plus the tail."""
        return list(merge_blocks(self.day_stats.get(key, {}), self.tail.get(key, {})).values())

    def ctx(self) -> float:
        """Context loaded before a scan start: the smoothing half-window and the previous sample
        of the first row (its switch flag)."""
        return max(self.h, MAX_DT_S) + 1.0

    def lag(self) -> float:
        """Rows starting before ``newest - lag`` are final."""
        return MAX_DT_S + 2.0 * self.h + 60.0

    def update(self, load: Loader, first_ts: float | None,
               newest_ts: float | None) -> dict[tuple[str, str], FitStats]:
        """Bring the fold up to date; return {(regime, metric): totals}."""
        self.loaded = 0
        if first_ts is None or newest_ts is None:
            return dict(self.folded)
        ctx = self.ctx()
        if self.t_cut is None:
            self.t_cut = float(first_ts)
        target = float(newest_ts) - self.lag()
        while target - self.t_cut > self.CHUNK_S:
            end = self.t_cut + self.CHUNK_S
            ss = load(self.t_cut - ctx, end + MAX_DT_S + self.h + 1.0)
            self.loaded += len(ss)
            self.fold(ss, end)
        tail = load(self.t_cut - ctx, None)
        self.loaded += len(tail)
        if target > self.t_cut:
            self.fold(tail, target)
        st = self.scan(tail, self.t_cut, math.inf, self.seed)
        self.tail = {key: st["_days"][key] for key in self.folded}
        return {key: self.folded[key] + st[key] for key in self.folded}

    def model(self, st: FitStats, metric: str, full_span_s: float | None = FULL_SPAN_S,
              full_samples: float = FULL_SAMPLES,
              blocks: Sequence[FitStats] | None = None) -> MetricModel:
        """Solve from summed stats; ventilation used with ≥ 50 % intake coverage."""
        use_vent = bool(st.ns) and st.na / st.ns >= 0.5
        return model_from_stats(st, metric, self.devices, self.vcols, use_vent,
                                full_samples=full_samples, full_span_s=full_span_s,
                                blocks=blocks)
