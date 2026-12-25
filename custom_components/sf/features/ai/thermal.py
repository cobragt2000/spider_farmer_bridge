"""Two-store heat model of a tent: air + thermal mass, heat loss to the ambient. Pure (numpy).

Model (per bin of ``STEP_S``, inputs held as their bin means, exact zero-order-hold discretisation)::

    dT_a/dt = k_am (T_m - T_a) + k_ac (T_c - T_a) + sum_j g_j u_j + q
    dT_m/dt = k_ma (T_a - T_m) + k_mc (T_c - T_m)

``T_a`` is the tent sensor, ``T_m`` an unseen thermal mass (pots, floor, walls), ``T_c`` the
ambient reference (``ai_ambient_temp``, e.g. a cellar sensor; without one a constant ambient level is
estimated instead of ``q``). Every device is an input ``u_j``: measured power in W for a power
sensor, else its effort 0..100 % (lamp brightness, switch on/off, gear). The blower is a
ventilation input ``u = effort * (T_c - T_a)`` when an ambient reference exists. Devices that always
switch together are merged into one input; a device that switched in fewer than ``MIN_SWITCHES``
separate half hours is left out.

Fit: output error (the model runs open loop over the whole window and is never told the measured
temperature after a segment start), separable least squares — Levenberg-Marquardt over the four
log rate constants, the input gains, offset and initial mass temperatures by linear least squares.
Uncertainty: leave-one-day-out jackknife of the whole fit (warm-started). Skill: the model is fitted
again without the newest quarter of the window and forecasts it from every 15 min, re-anchored on the
measured temperature, against "no change" (persistence). Prototype and validation on a real tent:, F2 and proposal 1,.
"""
from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

STEP_S = 120.0
HORIZONS_MIN = (15, 60, 180, 360)
SKILL_HORIZONS_MIN = (15, 60, 180)
MIN_SPAN_S = 12 * 3600.0                # valid temperature data needed for a fit
MIN_HOLDOUT_S = 6 * 3600.0
HOLDOUT_FRAC = 0.25
SEGMENT_GAP_S = 3600.0                  # a longer temperature gap restarts the simulation
MIN_SEGMENT_S = 3 * 3600.0
MAX_SEGMENTS = 8
MIN_SWITCHES = 4                        # half hours with a switching needed to learn an input
SWITCH_FRAC = 0.1                       # a "switching" moves the input by 10 % of its range
SWITCH_SLOT_S = 1800.0
COLLINEAR_R = 0.95                      # inputs this correlated are one combined input
SIGNIFICANT_SE = 2.0
JACKKNIFE_MIN_DAYS = 3
FORECAST_EVERY_S = 900.0
HEATER_MIN_RISE_K = 0.5                 # an unlabelled input this warm (and significant) is a heater
LAMP_CHECK_S = 600.0                    # anomaly check 10 min after lights-on
LAMP_CHECK_MIN_K = 0.4
DAY_S = 86400.0
MASS0_SD = 3.0                          # K: soft tie of the unseen mass to the air at a segment start

# Bounds and prior of log(k) [1/s]: k_am, k_ac, k_ma, k_mc.
_LO = np.log([1 / (12 * 3600.0), 1e-7, 1 / (14 * DAY_S), 1e-7])
_HI = np.log([1 / 60.0, 1 / 60.0, 1 / 600.0, 1 / 600.0])
_PRIOR = np.log([1 / 1800.0, 1 / (4 * 3600.0), 1 / (12 * 3600.0), 1 / (12 * 3600.0)])
_PRIOR_SD = 2.5
_PRIOR_W = 0.05
_STARTS = (np.log([1 / 600.0, 1 / (2 * 3600.0), 1 / (6 * 3600.0), 1 / (6 * 3600.0)]),
           _PRIOR,
           np.log([1 / 5400.0, 1 / (8 * 3600.0), 1 / (24 * 3600.0), 1 / (24 * 3600.0)]))


# ── gridding ──────────────────────────────────────────────────────────────────

Series = Sequence[tuple[float, float | None]]


def bin_means(series: Series, edges: np.ndarray, min_cover: float = 0.5) -> np.ndarray:
    """Exact time mean of a zero-order-hold series over each bin [edges[i], edges[i+1]).

    ``None``/NaN values are unknown; a bin needs ``min_cover`` known time, else it is NaN."""
    n = len(edges) - 1
    if not series:
        return np.full(n, np.nan)
    t = np.asarray([p[0] for p in series], dtype=float)
    v = np.asarray([np.nan if p[1] is None else float(p[1]) for p in series], dtype=float)
    known = ~np.isnan(v)
    vv = np.where(known, v, 0.0)
    kk = known.astype(float)
    span = np.diff(t)

    def integral(vals: np.ndarray, x: np.ndarray) -> np.ndarray:
        cum = np.concatenate([[0.0], np.cumsum(vals[:-1] * span)])
        j = np.searchsorted(t, x, side="right") - 1
        jj = np.clip(j, 0, None)
        out = cum[jj] + vals[jj] * (x - t[jj])
        return np.where(j >= 0, out, 0.0)

    fv = integral(vv, edges)
    fk = integral(kk, edges)
    cover = np.diff(fk)
    width = np.diff(edges)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = np.diff(fv) / cover
    return np.where(cover >= min_cover * width, mean, np.nan)


def _ffill(v: np.ndarray, default: float = 0.0) -> np.ndarray:
    ok = ~np.isnan(v)
    if not ok.any():
        return np.full_like(v, default)
    idx = np.where(ok, np.arange(len(v)), 0)
    np.maximum.accumulate(idx, out=idx)
    out = v[idx]
    first = int(np.argmax(ok))
    out[:first] = v[first]
    return out


@dataclass
class Grid:
    """The tent on a regular grid: bin starts ``t``, temperatures in °C, inputs filled."""

    t: np.ndarray
    temp: np.ndarray                        # NaN = no reading in that bin
    amb: np.ndarray | None                  # filled; None = no ambient reference
    raw: dict[str, np.ndarray]              # device -> bin means (filled)
    units: dict[str, str]                   # device -> "W" | "%"
    kinds: dict[str, str]                   # device -> "light" | "heater" | "vent" | "other"
    step: float = STEP_S

    @property
    def n(self) -> int:
        return len(self.t)


def make_grid(temp: Series, devices: Mapping[str, Series], *, units: Mapping[str, str],
              kinds: Mapping[str, str], ambient: Series | None, t0: float, t1: float,
              step: float = STEP_S) -> Grid | None:
    """Bin the raw series (°C, efforts 0..100 or W) into ``[t0, t1)``; the grid starts at the
    first temperature reading when that is later."""
    first = next((t for t, v in temp if v is not None), None)
    if first is None:
        return None
    start = math.ceil(max(t0, first) / step) * step
    n = int((t1 - start) // step)
    if n < 10:
        return None
    edges = start + step * np.arange(n + 1)
    tm = bin_means(temp, edges)
    raw = {d: _ffill(bin_means(s, edges)) for d, s in devices.items()}
    amb = None
    if ambient:
        a = bin_means(ambient, edges, min_cover=0.01)
        if np.mean(~np.isnan(a)) >= 0.5:
            amb = _ffill(a)
    return Grid(edges[:-1], tm, amb, raw, {d: units.get(d, "%") for d in devices},
                {d: kinds.get(d, "other") for d in devices}, step)


# ── input selection ───────────────────────────────────────────────────────────


def count_switches(v: np.ndarray, t: np.ndarray, step: float) -> int:
    """UTC half hours in which the input moved by at least ``step`` within two bins (a switching
    split over two bin means still counts; a fade does not; a burst counts once), as in model.py."""
    if step <= 0 or len(v) < 2:
        return 0
    d = np.abs(np.diff(v))
    if len(v) > 2:
        d[1:] = np.maximum(d[1:], np.abs(v[2:] - v[:-2]))
    moved = np.flatnonzero(d >= step) + 1
    return len(np.unique(np.floor(t[moved] / SWITCH_SLOT_S)))


@dataclass
class Input:
    key: str
    members: list[str]
    unit: str
    kind: str
    u: np.ndarray                           # what the model sees (vent: effort * gap)
    level: float                            # full level for reporting: max 1-h mean of the effort
    switches: int
    active: bool


def select_inputs(g: Grid, mask: np.ndarray | None = None) -> list[Input]:
    """Merge collinear devices, gate on switchings, build the model inputs. Correlations,
    switchings and levels are taken over ``mask`` (default: the whole grid)."""
    sel = np.ones(g.n, dtype=bool) if mask is None else mask
    names = list(g.raw)
    groups: list[list[str]] = []
    for d in names:
        if g.kinds.get(d) == "vent":
            groups.append([d])
            continue
        for grp in groups:
            other = grp[0]
            if g.kinds.get(other) == "vent" or g.units[other] != g.units[d]:
                continue
            a, b = g.raw[d][sel], g.raw[other][sel]
            if np.std(a) > 0 and np.std(b) > 0 and abs(float(np.corrcoef(a, b)[0, 1])) > COLLINEAR_R:
                grp.append(d)
                break
        else:
            groups.append([d])
    per_hour = max(1, round(3600.0 / g.step))
    out: list[Input] = []
    gap = None
    if g.amb is not None:
        gap = g.amb - _ffill(g.temp.copy(), float(np.nanmean(g.temp)))
    for grp in groups:
        eff = np.mean([g.raw[d] for d in grp], axis=0)
        es = eff[sel]
        rng = float(np.max(es) - np.min(es)) if len(es) else 0.0
        sw = count_switches(es, g.t[sel], SWITCH_FRAC * (rng if g.units[grp[0]] == "W" else 100.0))
        hourly = np.convolve(es, np.ones(per_hour) / per_hour, mode="valid") if len(es) >= per_hour \
            else es
        level = float(np.max(hourly)) if len(hourly) else 0.0
        kinds = {g.kinds.get(d, "other") for d in grp}
        kind = ("light" if "light" in kinds else "heater" if "heater" in kinds
                else "vent" if "vent" in kinds else "other")
        u = eff * gap if (kind == "vent" and gap is not None) else eff
        out.append(Input("+".join(grp), grp, g.units[grp[0]], kind, u, level, sw,
                         sw >= MIN_SWITCHES and rng > 0))
    return out


# ── simulation ────────────────────────────────────────────────────────────────


def _recur(lam: float, w: np.ndarray, z0: np.ndarray) -> np.ndarray:
    """z[:,0] = z0, z[:,k+1] = lam z[:,k] + w[:,k]; returns (c, n+1). Blocked cumulative sums."""
    c, n = w.shape
    out = np.empty((c, n + 1))
    out[:, 0] = z0
    if n == 0:
        return out
    blk = n if lam >= 1.0 - 1e-15 else max(1, min(n, int(30.0 / -math.log(lam))))
    z = np.asarray(z0, dtype=float).copy()
    k = 0
    while k < n:
        m = min(blk, n - k)
        p = lam ** np.arange(1, m + 1)
        s = np.cumsum(w[:, k:k + m] / p, axis=1)
        out[:, k + 1:k + m + 1] = p * (z[:, None] + s)
        z = out[:, k + m]
        k += m
    return out


@dataclass(frozen=True)
class Modes:
    lam: np.ndarray        # discrete eigenvalues (2)
    mu: np.ndarray         # continuous (2)
    V: np.ndarray
    Vi: np.ndarray
    h: np.ndarray          # ZOH input factors (2)

    def power(self, steps: np.ndarray) -> np.ndarray:
        """Ad^s for each s: (len(steps), 2, 2)."""
        lp = self.lam[None, :] ** steps[:, None]
        return np.asarray(np.einsum("ij,sj,jk->sik", self.V, lp, self.Vi))


def modes(lk: np.ndarray, step: float) -> Modes:
    a, b, c, d = np.exp(lk)
    A = np.array([[-(a + b), a], [c, -(c + d)]])
    mu, V = np.linalg.eig(A)
    mu, V = np.real(mu), np.real(V)
    order = np.argsort(mu)
    mu, V = mu[order], V[:, order]
    lam = np.exp(mu * step)
    return Modes(lam, mu, V, np.linalg.inv(V), (lam - 1.0) / mu)


def _respond(md: Modes, drive: np.ndarray, x0: np.ndarray | None = None) -> np.ndarray:
    """Air temperature (bin means) of ``drive`` (c, 2, n) inputs into the two nodes, from x0 (c, 2)."""
    c = drive.shape[0]
    w = np.einsum("ij,cjn->cin", md.Vi, drive) * md.h[None, :, None]
    z0 = np.zeros((c, 2)) if x0 is None else x0 @ md.Vi.T
    za = _recur(float(md.lam[0]), w[:, 0, :], z0[:, 0])
    zb = _recur(float(md.lam[1]), w[:, 1, :], z0[:, 1])
    xa = md.V[0, 0] * za + md.V[0, 1] * zb                 # (c, n+1) air states
    xm = md.V[1, 0] * za + md.V[1, 1] * zb
    return np.stack([0.5 * (xa[:, :-1] + xa[:, 1:]), xa[:, 1:], xm[:, 1:]], axis=1)


@dataclass
class Design:
    """Everything the fit needs that does not depend on the rate constants."""

    y: np.ndarray            # measured temperature (NaN = missing)
    amb: np.ndarray | None
    U: np.ndarray            # (m, n) active inputs
    segs: list[tuple[int, int]]
    t0s: list[float]         # measured air temperature at each segment start
    mask: np.ndarray         # bins used in the residual


def segments(temp: np.ndarray, step: float) -> list[tuple[int, int]]:
    ok = ~np.isnan(temp)
    out: list[tuple[int, int]] = []
    gap = int(SEGMENT_GAP_S // step)
    i, n = 0, len(temp)
    while i < n:
        if not ok[i]:
            i += 1
            continue
        j = i
        last = i
        while j < n and (ok[j] or j - last < gap):
            if ok[j]:
                last = j
            j += 1
        if (last + 1 - i) * step >= MIN_SEGMENT_S:
            out.append((i, last + 1))
        i = j
    return out[-MAX_SEGMENTS:]


def design(g: Grid, inputs: Sequence[Input], mask: np.ndarray | None = None) -> Design | None:
    segs = segments(g.temp, g.step)
    if not segs:
        return None
    use = np.zeros(g.n, dtype=bool)
    for a, b in segs:
        use[a:b] = True
    use &= ~np.isnan(g.temp)
    if mask is not None:
        use &= mask
    U = np.array([i.u for i in inputs if i.active]).reshape(-1, g.n)
    return Design(g.temp, g.amb, U, segs, [float(g.temp[a]) for a, _ in segs], use)


def columns(lk: np.ndarray, d: Design, step: float) -> tuple[np.ndarray, np.ndarray, Modes]:
    """(known (n), Phi (p, n)) of the air temperature; p = segments + inputs + 1 constant."""
    md = modes(lk, step)
    _a, b, _c, dd = np.exp(lk)
    n = len(d.y)
    known = np.full(n, np.nan)
    nseg, m = len(d.segs), d.U.shape[0]
    phi = np.zeros((nseg + m + 1, n))
    bc = np.array([b, dd])                                  # ambient enters both nodes
    for s, (i0, i1) in enumerate(d.segs):
        L = i1 - i0
        drives = np.zeros((m + 2, 2, L))
        drives[:m, 0, :] = d.U[:, i0:i1]
        if d.amb is not None:
            drives[m, 0, :] = 1.0                           # offset q
            drives[m + 1] = bc[:, None] * d.amb[None, i0:i1]
        else:
            drives[m] = bc[:, None] * np.ones(L)[None, :]   # constant ambient level
        x0 = np.zeros((m + 2, 2))
        resp = _respond(md, drives, x0)[:, 0, :]
        free = _respond(md, np.zeros((2, 2, L)), np.array([[d.t0s[s], 0.0], [0.0, 1.0]]))[:, 0, :]
        known[i0:i1] = free[0] + (resp[m + 1] if d.amb is not None else 0.0)
        phi[s, i0:i1] = free[1]
        phi[nseg:nseg + m, i0:i1] = resp[:m]
        phi[nseg + m, i0:i1] = resp[m]
    return known, phi, md


def _solve(known: np.ndarray, phi: np.ndarray, d: Design, mask: np.ndarray
           ) -> tuple[np.ndarray, np.ndarray]:
    """Linear stage. The initial mass temperatures are tied softly to the measured air
    temperature at the segment start (one pseudo-observation each, ``MASS0_SD``): a segment whose
    start lies far before the fitted rows would otherwise leave them undetermined."""
    A = phi[:, mask].T
    rhs = d.y[mask] - known[mask]
    nseg = len(d.segs)
    prior = np.zeros((nseg, A.shape[1]))
    prior[np.arange(nseg), np.arange(nseg)] = 1.0 / MASS0_SD
    Aa = np.vstack([A, prior])
    ra = np.concatenate([rhs, np.asarray(d.t0s) / MASS0_SD])
    scale = np.sqrt(np.sum(Aa * Aa, axis=0))
    scale[scale == 0] = 1.0
    beta, *_ = np.linalg.lstsq(Aa / scale, ra, rcond=1e-10)
    beta = beta / scale
    return beta, rhs - A @ beta


def _residual(lk: np.ndarray, d: Design, step: float, mask: np.ndarray
              ) -> tuple[np.ndarray, np.ndarray]:
    known, phi, _ = columns(lk, d, step)
    beta, r = _solve(known, phi, d, mask)
    prior = _PRIOR_W * (lk - _PRIOR) / _PRIOR_SD
    return np.concatenate([r, prior]), beta


def _lm(lk0: np.ndarray, d: Design, step: float, mask: np.ndarray, iters: int = 40
        ) -> tuple[np.ndarray, float]:
    """Levenberg-Marquardt over the log rate constants (box bounds by projection)."""
    lk = np.clip(lk0, _LO, _HI)
    r, _ = _residual(lk, d, step, mask)
    cost = float(r @ r)
    mu = 1e-2
    eps = 1e-4
    for _ in range(iters):
        J = np.empty((len(r), 4))
        for i in range(4):
            dl = lk.copy()
            dl[i] += eps
            J[:, i] = (_residual(dl, d, step, mask)[0] - r) / eps
        H = J.T @ J
        gr = J.T @ r
        improved = False
        for _try in range(8):
            delta = np.linalg.solve(H + mu * np.diag(np.diag(H) + 1e-12), -gr)
            cand = np.clip(lk + delta, _LO, _HI)
            rc, _ = _residual(cand, d, step, mask)
            cc = float(rc @ rc)
            if cc < cost:
                gain = cost - cc
                lk, r, cost = cand, rc, cc
                mu = max(1e-7, mu / 3.0)
                improved = True
                break
            mu *= 4.0
        if not improved or gain < 1e-9 * max(cost, 1e-12):
            break
    return lk, cost


# ── fitted model ──────────────────────────────────────────────────────────────


@dataclass
class Fit:
    lk: np.ndarray
    beta: np.ndarray
    inputs: list[Input]
    design: Design
    step: float
    rmse: float

    @property
    def active(self) -> list[Input]:
        return [i for i in self.inputs if i.active]

    def k(self) -> np.ndarray:
        return np.exp(self.lk)

    def loss_rate(self) -> float:
        """Steady loss rate [1/s] = tent rise per unit air heating input, inverted."""
        a, b, c, d = self.k()
        return float(b + a * d / (c + d))

    def gain(self, key: str) -> float:
        nseg = len(self.design.segs)
        keys = [i.key for i in self.active]
        return float(self.beta[nseg + keys.index(key)])

    def taus(self) -> tuple[float, float]:
        md = modes(self.lk, self.step)
        t = sorted(-1.0 / md.mu)
        return float(t[0]), float(t[1])


def fit(g: Grid, inputs: Sequence[Input] | None = None, mask: np.ndarray | None = None,
        start: np.ndarray | None = None, iters: int = 40) -> Fit | None:
    inputs = list(select_inputs(g) if inputs is None else inputs)
    d = design(g, inputs, mask)
    if d is None or d.mask.sum() * g.step < MIN_SPAN_S:
        return None
    starts = (start,) if start is not None else _STARTS
    best: tuple[np.ndarray, float] | None = None
    for s0 in starts:
        lk, cost = _lm(np.asarray(s0, dtype=float), d, g.step, d.mask, iters)
        if best is None or cost < best[1]:
            best = (lk, cost)
    assert best is not None
    known, phi, _ = columns(best[0], d, g.step)
    beta, r = _solve(known, phi, d, d.mask)
    return Fit(best[0], beta, inputs, d, g.step, float(np.sqrt(np.mean(r * r))))


def simulate(f: Fit, g: Grid, x0: np.ndarray | None = None) -> np.ndarray:
    """Open-loop states (3, n): bin-mean air, end-of-bin air, end-of-bin mass; NaN outside segments."""
    out = np.full((3, g.n), np.nan)
    d = f.design
    _a, b, _c, dd = f.k()
    md = modes(f.lk, f.step)
    nseg = len(d.segs)
    gains = f.beta[nseg:nseg + d.U.shape[0]]
    const = f.beta[-1]
    for s, (i0, i1) in enumerate(d.segs):
        drive = np.zeros((1, 2, i1 - i0))
        drive[0, 0] = gains @ d.U[:, i0:i1] if len(gains) else 0.0
        if d.amb is not None:
            drive[0, 0] += const
            drive[0] += np.array([b, dd])[:, None] * d.amb[None, i0:i1]
        else:
            drive[0] += np.array([b, dd])[:, None] * const
        start = np.array([[d.t0s[s], f.beta[s]]]) if x0 is None or s else x0[None, :]
        out[:, i0:i1] = _respond(md, drive, start)[0]
    return out


def _start_state(states: np.ndarray, temp: np.ndarray, i: int) -> np.ndarray | None:
    """State at the start of bin ``i`` re-anchored on the measured air temperature (both nodes
    shifted by the air offset, as in the prototype)."""
    if i < 1 or np.isnan(states[1, i - 1]) or np.isnan(temp[i]):
        return None
    xa, xm = states[1, i - 1], states[2, i - 1]
    off = temp[i] - states[0, i]
    return np.array([xa + off, xm + off])


def rollout(f: Fit, g: Grid, i: int, n: int, *, U: np.ndarray | None = None,
            states: np.ndarray | None = None) -> np.ndarray | None:
    """Bin means of bins i.. i+n-1 from the re-anchored state at the start of bin ``i``, with
    inputs ``U`` (default: the measured ones) and the measured ambient."""
    st = simulate(f, g) if states is None else states
    x0 = _start_state(st, g.temp, i)
    if x0 is None or i + n > g.n:
        return None
    d = f.design
    UU = d.U[:, i:i + n] if U is None else U
    amb = d.amb[i:i + n] if d.amb is not None else np.zeros(n)
    return _run_future(f, g, x0, UU, amb)


def forecast_errors(f: Fit, g: Grid, since: float, until: float | None = None
                    ) -> dict[int, tuple[float, float, int]]:
    """{horizon_min: (MAE model, MAE persistence, n)} for starts every 15 min in [since, until)."""
    st = simulate(f, g)
    md = modes(f.lk, f.step)
    every = max(1, int(FORECAST_EVERY_S // g.step))
    until = g.t[-1] + g.step if until is None else until
    starts = [i for i in range(1, g.n) if since <= g.t[i] < until][::every]
    out: dict[int, tuple[float, float, int]] = {}
    for hmin in HORIZONS_MIN:
        h = max(1, round(hmin * 60 / g.step))
        P = md.power(np.array([h, h + 1], dtype=float))     # start of bin i -> bin i + h
        em, ep = [], []
        for i in starts:
            j = i + h                                        # bin mean of the target bin
            if j >= g.n or g.t[j] >= until or np.isnan(g.temp[j]) or np.isnan(g.temp[i]):
                continue
            if np.isnan(st[0, j]) or np.isnan(st[1, i - 1]):
                continue
            x0 = _start_state(st, g.temp, i)
            if x0 is None:
                continue
            delta = x0 - st[1:, i - 1]
            dev = 0.5 * ((P[0] @ delta)[0] + (P[1] @ delta)[0])
            em.append(abs(g.temp[j] - (st[0, j] + dev)))
            ep.append(abs(g.temp[j] - g.temp[i]))
        if em:
            out[hmin] = (float(np.mean(em)), float(np.mean(ep)), len(em))
    return out


def _future(f: Fit, g: Grid, n: int, heaters: Sequence[str], heat: str | None
            ) -> tuple[np.ndarray, np.ndarray] | None:
    """Model input drive for the next ``n`` bins: lights (and with ``heat`` == "pattern" every
    input) as 24 h earlier, other inputs as their mean over the last 30 min; ambient held."""
    d = f.design
    per_day = round(DAY_S / g.step)
    last30 = max(1, int(1800 // g.step))
    rows = []
    for inp in f.active:
        hist = inp.u
        if inp.kind == "light" or heat == "pattern":
            if g.n < per_day:
                return None
            row = hist[g.n - per_day + (np.arange(n) % per_day)]
        else:
            row = np.full(n, float(np.mean(hist[-last30:])))
        rows.append(row)
    U = np.array(rows).reshape(-1, n)
    amb = None if d.amb is None else np.full(n, float(d.amb[-1]))
    return U, (np.zeros(n) if amb is None else amb)


def _run_future(f: Fit, g: Grid, x0: np.ndarray, U: np.ndarray, amb: np.ndarray) -> np.ndarray:
    _a, b, _c, dd = f.k()
    md = modes(f.lk, f.step)
    nseg = len(f.design.segs)
    gains = f.beta[nseg:nseg + U.shape[0]]
    n = U.shape[1]
    drive = np.zeros((1, 2, n))
    drive[0, 0] = gains @ U if len(gains) else 0.0
    if f.design.amb is not None:
        drive[0, 0] += f.beta[-1]
        drive[0] += np.array([b, dd])[:, None] * amb[None, :]
    else:
        drive[0] += np.array([b, dd])[:, None] * f.beta[-1]
    return np.asarray(_respond(md, drive, x0[None, :])[0, 0])


def _now_state(f: Fit, g: Grid) -> np.ndarray | None:
    st = simulate(f, g)
    i = g.n - 1
    while i > 0 and np.isnan(g.temp[i]):
        i -= 1
    if g.n - 1 - i > int(1800 // g.step) or np.isnan(st[1, g.n - 1]):
        return None
    off = g.temp[i] - st[0, i]
    return np.array([st[1, g.n - 1] + off, st[2, g.n - 1] + off])


def lit_mask(f: Fit, U: np.ndarray) -> np.ndarray | None:
    rows = [k for k, i in enumerate(f.active) if i.kind == "light"]
    if not rows:
        return None
    lv = np.array([max(1e-9, f.active[k].level) for k in rows])
    return np.asarray((U[rows] / lv[:, None]).max(axis=0) > 0.05)


def predict(f: Fit, g: Grid, heaters: Sequence[str]) -> dict[str, Any]:
    """Forecast from now and the end of the next dark period with / without the heaters."""
    out: dict[str, Any] = {"forecast": {}, "night": None}
    x0 = _now_state(f, g)
    if x0 is None:
        return out
    horizon = int(max(HORIZONS_MIN) * 60 / g.step) + 1
    fut = _future(f, g, horizon, heaters, None)
    if fut is None:
        last30 = max(1, int(1800 // g.step))
        U = np.array([np.full(horizon, float(np.mean(i.u[-last30:]))) for i in f.active]
                     ).reshape(-1, horizon)
        fut = (U, np.full(horizon, float(f.design.amb[-1])) if f.design.amb is not None
               else np.zeros(horizon))
    y = _run_future(f, g, x0, *fut)
    out["forecast"] = {str(h): float(y[max(0, round(h * 60 / g.step - 0.5))])
                       for h in HORIZONS_MIN}
    n36 = int(36 * 3600 / g.step)
    pat = _future(f, g, n36, heaters, "pattern")
    if pat is None:
        return out
    U, amb = pat
    lit = lit_mask(f, U)
    if lit is None:
        return out
    if lit[0]:
        dark = np.flatnonzero(~lit)
        if not len(dark):
            return out
        s = int(dark[0])
    else:
        s = 0
    on_after = np.flatnonzero(lit[s:])
    if not len(on_after):
        return out
    e = s + int(on_after[0])
    if (e - s) * g.step < 3600:
        return out
    keys = [i.key for i in f.active]
    res: dict[str, float | None] = {
        "start": float(g.t[-1] + g.step * (s + 1)), "end": float(g.t[-1] + g.step * (e + 1)),
        "expected": float(_run_future(f, g, x0, U, amb)[e - 1])}
    rows = [keys.index(h) for h in heaters if h in keys]
    for label, level in (("with_heater", True), ("without_heater", False)):
        if label == "with_heater" and not rows:
            res[label] = None
            continue
        V = U.copy()
        for r in rows:
            V[r, s:e] = f.active[r].level if level else 0.0
        res[label] = float(_run_future(f, g, x0, V, amb)[e - 1])
    out["night"] = res
    return out


def lamp_anomalies(f: Fit, g: Grid, lookback_s: float = DAY_S) -> list[dict[str, Any]]:
    """Lights switched on in the last ``lookback_s`` but the tent did not warm as the model expects:
    10 min after lights-on the measurement sits closer to the "lamp off" simulation."""
    st = simulate(f, g)
    md = modes(f.lk, f.step)
    keys = [i.key for i in f.active]
    nseg = len(f.design.segs)
    out: list[dict[str, Any]] = []
    h = int(LAMP_CHECK_S // g.step)
    for inp in f.active:
        if inp.kind != "light":
            continue
        on = inp.u > 0.05 * max(inp.level, 1e-9)
        ev = [i for i in range(1, g.n) if on[i] and not on[i - 1] and g.t[i] >= g.t[-1] - lookback_s]
        if not ev:
            continue
        i = ev[-1]
        j = i + h
        if j >= g.n or np.isnan(g.temp[j]):
            continue
        x0 = _start_state(st, g.temp, i)
        if x0 is None:
            continue
        gain = float(f.beta[nseg + keys.index(inp.key)])
        drive = np.zeros((1, 2, h + 1))
        drive[0, 0] = -gain * inp.u[i:j + 1]
        dev = _respond(md, drive)[0, 0, -1]                  # effect of removing the lamp
        with_lamp = st[0, j] + _shift(md, x0 - st[1:, i - 1], h)
        without = with_lamp + dev
        sep = with_lamp - without
        if abs(sep) < LAMP_CHECK_MIN_K:
            continue
        if (g.temp[j] - without) / sep < 0.3:
            out.append({"kind": "lamp_no_heat", "device": inp.key, "at": float(g.t[i])})
    return out


def _shift(md: Modes, delta: np.ndarray, h: int) -> float:
    """Air bin-mean deviation ``h`` bins after a state deviation ``delta`` at a bin start."""
    P = md.power(np.array([h, h + 1], dtype=float))
    return float(0.5 * ((P[0] @ delta)[0] + (P[1] @ delta)[0]))


# ── the published summary ─────────────────────────────────────────────────────


@dataclass
class Summary:
    data: dict[str, Any]
    skill: dict[int, float | None] = field(default_factory=dict)
    carry: Carry | None = None

    @property
    def score(self) -> float:
        vals = [max(0.0, min(1.0, self.skill.get(h) or 0.0)) for h in SKILL_HORIZONS_MIN]
        return sum(vals) / len(vals)


def jackknife(g: Grid, f: Fit, fns: Mapping[str, Any]) -> dict[str, float | None]:
    """Leave-one-day-out jackknife SEs of several ``fn(fit)`` (one warm-started refit per day)."""
    days = np.floor(g.t / DAY_S)
    vals: dict[str, list[float]] = {k: [] for k in fns}
    for day in np.unique(days[f.design.mask]):
        keep = f.design.mask & (days != day)
        if keep.sum() * g.step < MIN_SPAN_S or (f.design.mask & (days == day)).sum() < 30:
            continue
        sub = fit(g, f.inputs, keep, start=f.lk, iters=8)
        if sub is None:
            continue
        for key, fn in fns.items():
            try:
                v = fn(sub)
            except (ValueError, ZeroDivisionError):
                v = None
            if v is not None and math.isfinite(v):
                vals[key].append(float(v))
    out: dict[str, float | None] = {}
    for key, vs in vals.items():
        if len(vs) < JACKKNIFE_MIN_DAYS:
            out[key] = None
            continue
        arr = np.asarray(vs)
        k = len(arr)
        out[key] = float(math.sqrt((k - 1) / k * float(np.sum((arr - arr.mean()) ** 2))))
    return out


def _status(value: float | None, se: float | None) -> str:
    if value is None:
        return "pending"
    if se is None:
        return "pending"
    return "significant" if abs(value) > SIGNIFICANT_SE * se else "uncertain"


def _skill(g: Grid, inputs: Sequence[Input], valid: np.ndarray, span: float
           ) -> tuple[dict[int, float | None], dict[int, float | None], dict[int, float | None]]:
    """Out-of-sample skill: fit without the newest quarter (multi-start), forecast that quarter."""
    skill: dict[int, float | None] = dict.fromkeys(HORIZONS_MIN)
    mae: dict[int, float | None] = dict.fromkeys(HORIZONS_MIN)
    mae_p: dict[int, float | None] = dict.fromkeys(HORIZONS_MIN)
    hold = max(MIN_HOLDOUT_S, HOLDOUT_FRAC * span)
    split = g.t[valid[-1]] + g.step - hold
    if split - g.t[valid[0]] < MIN_SPAN_S:
        return skill, mae, mae_p
    ft = fit(g, inputs, g.t < split)
    if ft is None:
        return skill, mae, mae_p
    for h, (em, ep, n) in forecast_errors(ft, g, split).items():
        if n >= 4 and ep > 1e-9:
            skill[h], mae[h], mae_p[h] = 1.0 - em / ep, em, ep
    return skill, mae, mae_p


def _effects(g: Grid, f: Fit, inputs: Sequence[Input], gap_now: float, jackknife_on: bool,
             known: Mapping[str, float | None] | None = None
             ) -> tuple[dict[str, Any], dict[str, float | None]]:
    """Steady-state effect of every input, the heaters and the loss in W/K, with their SEs. The
    SEs are the ``known`` ones (of the last full fit) or a jackknife; they are returned too."""

    def rise_of(fx: Fit, inp: Input) -> float:
        level = inp.level * (gap_now if inp.kind == "vent" else 1.0)
        return fx.gain(inp.key) * level / fx.loss_rate()

    rises = {i.key: rise_of(f, i) for i in inputs if i.active}
    fns: dict[str, Any] = {i.key: (lambda fx, i=i: rise_of(fx, i)) for i in inputs if i.active}
    metered = [i for i in inputs if i.active and i.unit == "W" and i.kind != "vent"
               and rises[i.key] > 0]
    cal = max(metered, key=lambda i: rises[i.key]) if metered else None
    if cal is not None:
        fns["_loss_w"] = lambda fx: fx.loss_rate() / fx.gain(cal.key)
    ses: dict[str, float | None] = (dict(known) if known is not None
                                    else jackknife(g, f, fns) if jackknife_on else {})
    per_input: dict[str, dict[str, Any]] = {}
    for inp in inputs:
        row: dict[str, Any] = {"members": inp.members, "unit": inp.unit,
                               "level": round(inp.level, 2), "switches": inp.switches}
        if inp.active:
            se = ses.get(inp.key)
            row.update(rise=rises[inp.key], rise_se=se, status=_status(rises[inp.key], se))
            if inp.kind == "vent" and g.amb is not None and f.gain(inp.key) < 0:
                # Ventilation can only pull the tent TOWARDS the intake air. A negative exchange
                # says the opposite: the fit uses the blower as a stand-in for something it does
                # not see (it runs hard when the tent is warm). The term stays in the model - the
                # forecasts are better with it - but it is not an effect of the blower.
                row.update(rise=None, rise_se=None, status="uncertain")
        else:
            row.update(rise=None, rise_se=None, status="inactive")
        per_input[inp.key] = row
    heaters = [i.key for i in inputs if i.active and i.kind == "heater"]
    if not heaters:
        heaters = [i.key for i in inputs if i.active and i.kind == "other"
                   and per_input[i.key]["status"] == "significant"
                   and rises[i.key] >= HEATER_MIN_RISE_K]
    heater_se = ses.get(heaters[0]) if len(heaters) == 1 else None
    if len(heaters) > 1:
        if known is None and jackknife_on:
            ses["_heaters"] = jackknife(g, f, {"h": lambda fx: sum(
                rise_of(fx, i) for i in fx.active if i.key in heaters)})["h"]
        heater_se = ses.get("_heaters")
    loss_w = loss_se = None
    if cal is not None and per_input[cal.key]["status"] == "significant":
        loss_w = f.loss_rate() / f.gain(cal.key)
        loss_se = ses.get("_loss_w")
    return {"loss_w_per_k": loss_w, "loss_w_per_k_se": loss_se, "inputs": per_input,
            "heaters": heaters,
            "heater_rise": sum(rises[h] for h in heaters) if heaters else None,
            "heater_rise_se": heater_se}, ses


REFRESH_ITERS = 6                       # fit steps of a refresh (starts at the last full fit)


@dataclass(frozen=True)
class Carry:
    """What a refresh takes over from the last full fit. Finding the rate constants from several
    starts, the held-out skill and the error bars are 97 % of the work and hardly move within
    hours on a 10-day window."""

    active: tuple[str, ...]
    lk: np.ndarray
    skill: dict[int, float | None]
    mae: dict[int, float | None]
    mae_p: dict[int, float | None]
    ses: dict[str, float | None]


def summarize(g: Grid, *, ambient_id: str | None = None, now: float | None = None,
              jackknife_on: bool = True, prev: Carry | None = None) -> Summary:
    """Fit, validate and describe the heat model of one tent (values in °C / K). With ``prev`` and
    the same usable devices this is a refresh, see :class:`Carry`."""
    valid = np.flatnonzero(~np.isnan(g.temp))
    if not len(valid):
        return Summary({"status": "pending", "reason": "no_data"})
    span = float(g.t[valid[-1]] - g.t[valid[0]] + g.step)
    inputs = select_inputs(g)
    active = tuple(i.key for i in inputs if i.active)
    if prev is not None and prev.active != active:
        prev = None
    f = None
    if span >= MIN_SPAN_S:
        f = (fit(g, inputs) if prev is None
             else fit(g, inputs, start=prev.lk, iters=REFRESH_ITERS))
    if f is None:
        return Summary({"status": "pending", "reason": "short", "days": round(span / DAY_S, 2)})
    skill, mae, mae_p = (_skill(g, inputs, valid, span) if prev is None
                         else (prev.skill, prev.mae, prev.mae_p))
    gap_now = float(g.amb[-1] - g.temp[valid[-1]]) if g.amb is not None else 1.0
    effects, ses = _effects(g, f, inputs, gap_now, jackknife_on, prev.ses if prev else None)
    pred = predict(f, g, effects["heaters"])
    tau_f, tau_s = f.taus()
    data: dict[str, Any] = {
        "status": "ok", "days": round(span / DAY_S, 2), "step_s": g.step,
        "ambient": ambient_id if g.amb is not None else None,
        "ambient_now": float(g.amb[-1]) if g.amb is not None else None,
        **effects, "loss_per_h": f.loss_rate() * 3600.0, "tau_fast_min": tau_f / 60.0,
        "tau_slow_h": tau_s / 3600.0, "forecast": pred["forecast"], "night": pred["night"],
        "skill": {str(h): skill[h] for h in HORIZONS_MIN},
        "mae": {str(h): mae[h] for h in HORIZONS_MIN},
        "mae_persistence": {str(h): mae_p[h] for h in HORIZONS_MIN},
        "rmse": f.rmse, "anomalies": lamp_anomalies(f, g),
    }
    summ = Summary(data, skill, prev or Carry(active, f.lk, skill, mae, mae_p, ses))
    data["confidence"] = round(100.0 * summ.score, 1)
    if now is not None:
        data["fitted_at"] = now
    return summ


# ── units ─────────────────────────────────────────────────────────────────────

_ABS_KEYS = ("ambient_now",)
_DIFF_KEYS = ("heater_rise", "heater_rise_se")


def to_display(data: Mapping[str, Any], unit: str, digits: int = 2) -> dict[str, Any]:
    """°C / K values -> the tent sensor's display unit, rounded; a NEW dict."""
    fahr = str(unit or "").strip().upper().endswith("F")
    k = 1.8 if fahr else 1.0

    def ab(v: Any) -> Any:
        return None if v is None else round(v * k + (32.0 if fahr else 0.0), digits)

    def df(v: Any) -> Any:
        return None if v is None else round(v * k, digits)

    def rd(v: Any, nd: int = digits) -> Any:
        return None if v is None else round(float(v), nd)

    out = dict(data)
    out["unit"] = "°F" if fahr else "°C"
    if out.get("status") != "ok":
        return out
    for key in _ABS_KEYS:
        out[key] = ab(out.get(key))
    for key in _DIFF_KEYS:
        out[key] = df(out.get(key))
    out["inputs"] = {key: {**row, "rise": df(row.get("rise")), "rise_se": df(row.get("rise_se"))}
                     for key, row in (out.get("inputs") or {}).items()}
    out["forecast"] = {h: ab(v) for h, v in (out.get("forecast") or {}).items()}
    if out.get("night"):
        n = dict(out["night"])
        for key in ("with_heater", "without_heater", "expected"):
            n[key] = ab(n.get(key))
        out["night"] = n
    out["mae"] = {h: df(v) for h, v in (out.get("mae") or {}).items()}
    out["mae_persistence"] = {h: df(v) for h, v in (out.get("mae_persistence") or {}).items()}
    out["rmse"] = df(out.get("rmse"))
    out["skill"] = {h: rd(v, 3) for h, v in (out.get("skill") or {}).items()}
    for key in ("loss_w_per_k", "loss_w_per_k_se"):
        out[key] = rd(out.get(key), 1)
    out["loss_per_h"] = rd(out.get("loss_per_h"), 3)
    out["tau_fast_min"] = rd(out.get("tau_fast_min"), 1)
    out["tau_slow_h"] = rd(out.get("tau_slow_h"), 1)
    return out
