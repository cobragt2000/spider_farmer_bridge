"""Exact sliding-window fit for the 1/3/7-day learning levels (M3).

The original refit the whole window from the store on every 15-s pass:
0.15 s per fit at 20k samples on a Mac, several times that on a Pi (M3). Here the rows
of each settled hour are folded into :class:`~.model.FitStats` once (with full context, like
:class:`~.model.IncrementalFit`) and a pass sums

    head (rows starting in [since, B), scanned fresh) + folded hours [B, t_cut) + tail.

The head is scanned from ``since`` exactly refit, so its truncated
smoothing context and intake carry-forward match. ``B`` is the first hour boundary at which the
folded rows are guaranteed to equal the window refit's rows: at least one smoothing half-window
past ``since`` and, when the ventilation term is in play, past an intake reading inside the window
(or the full history had none yet). Otherwise the pass falls back to the original full scan.
The models solved from the sum equal the original refit up to floating-point summation order.
"""
from __future__ import annotations

import math
from collections.abc import Sequence
from typing import Any

from .model import MAX_DT_S, FitStats, IncrementalFit, Loader, Sample, merge_blocks, regime_split

CHUNK_S = 3600.0
MAX_HEAD_CHUNKS = 6


class WindowedFit:
    """Folded hourly statistics of one panel's stream; ``update`` returns the window's totals."""

    def __init__(self, inc: IncrementalFit) -> None:
        self.inc = inc
        self.chunks: dict[float, tuple[dict[Any, FitStats], dict[Any, float],
                                       dict[Any, dict[float, FitStats]]]] = {}
        self.t_cut: float | None = None
        self.seed: dict[Any, float] = {}
        self.loaded = 0                 # samples read by the last update (tests)
        self.fallback = False           # the last update scanned the whole window
        self.day_blocks: dict[Any, list[FitStats]] = {}   # jackknife blocks of the last totals

    def _keys(self) -> list[tuple[str, str]]:
        return [(r, m) for r in self.inc.regimes for m in self.inc.metrics]

    def _fold_chunks(self, load: Loader, newest: float) -> None:
        inc = self.inc
        assert self.t_cut is not None
        target = newest - inc.lag()
        ctx = inc.ctx()
        while self.t_cut + CHUNK_S <= target:
            c = self.t_cut
            ss = load(c - ctx, c + CHUNK_S + MAX_DT_S + inc.h + 1.0)
            self.loaded += len(ss)
            st = inc.scan(ss, c, c + CHUNK_S, self.seed)
            self.chunks[c] = ({k: st[k] for k in self._keys()}, dict(self.seed),
                              {k: st["_days"][k] for k in self._keys()})
            self.seed = st["_seed"]
            self.t_cut = c + CHUNK_S

    def _head_ok(self, head: Sequence[Sample], since: float, b: float) -> bool:
        """Do folded rows from ``b`` on equal the window refit's rows (intake carry-forward)?"""
        inc = self.inc
        if not inc.vcols:
            return True
        start = since + 2.0 * inc.h
        split = regime_split(head, inc.lights)
        seeds = self.chunks[b][1]
        for reg in inc.regimes:
            rs = split.get(reg, ([], []))[0]
            for m in inc.metrics:
                if seeds.get((reg, m), math.nan) != seeds.get((reg, m), math.nan):
                    continue            # the full history had no intake before b: both NaN
                key = f"ambient_{m}"
                if not any(start <= s.t < b and s.outputs.get(key) is not None for s in rs):
                    return False
        return True

    def update(self, load: Loader, first_ts: float | None, newest_ts: float | None,
               since: float) -> dict[tuple[str, str], FitStats]:
        """Totals of every row the original refit of ``samples(since..)`` would build."""
        inc = self.inc
        self.loaded = 0
        self.fallback = False
        if first_ts is None or newest_ts is None:
            return {k: FitStats.empty(inc.k) for k in self._keys()}
        start = max(float(since), float(first_ts))
        if self.t_cut is None:
            self.t_cut = math.floor(start / CHUNK_S) * CHUNK_S
            self.seed = {k: math.nan for k in self._keys()}
        self._fold_chunks(load, float(newest_ts))
        for c in [c for c in self.chunks if c + CHUNK_S <= since]:
            del self.chunks[c]
        b = math.ceil((since + inc.h + 1.0) / CHUNK_S) * CHUNK_S
        head: list[Sample] | None = None
        for _ in range(MAX_HEAD_CHUNKS):
            if b not in self.chunks or b >= self.t_cut:
                head = None
                break
            head = load(since, b + MAX_DT_S + inc.h + 1.0)
            self.loaded += len(head)
            if self._head_ok(head, since, b):
                break
            head = None
            b += CHUNK_S
        if head is None:
            self.fallback = True
            self.day_blocks = {}
            window = load(since, None)
            self.loaded += len(window)
            st = inc.scan(window, since, math.inf, None, seed_from=-math.inf)
            return {k: st[k] for k in self._keys()}
        hs = inc.scan(head, since, b, None, seed_from=-math.inf)
        totals = {k: hs[k] for k in self._keys()}
        days = {k: dict(hs["_days"][k]) for k in self._keys()}
        c = b
        while c < self.t_cut:
            for k, v in self.chunks[c][0].items():
                totals[k] = totals[k] + v
                days[k] = merge_blocks(days[k], self.chunks[c][2][k])
            c += CHUNK_S
        tail = load(self.t_cut - inc.ctx(), None)
        self.loaded += len(tail)
        ts = inc.scan(tail, self.t_cut, math.inf, self.seed)
        for k in self._keys():
            totals[k] = totals[k] + ts[k]
        self.day_blocks = {k: list(merge_blocks(days[k], ts["_days"][k]).values())
                           for k in self._keys()}
        return totals
