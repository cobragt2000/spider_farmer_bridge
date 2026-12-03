"""A small simulated tent for the adaptive-climate tests (deterministic per seed).

Temperature and humidity follow a linear response to a blower (speed), a heater (gear 1..10),
a dehumidifier (Low/High) and a grow light with a 10 h / 14 h cycle, plus sensor noise and an
optional intake (ambient) temperature with a gap. Capture is event-driven like the store's:
rows every 6-300 s.
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Any

T0 = 1_790_000_000.0          # a realistic epoch (Nov 2026)
METRICS = ["temperature", "humidity"]
DEVICES = ["blower", "heater", "dehumidifier", "light_1"]


@dataclass
class Row:
    t: float
    metrics: dict[str, float]
    outputs: dict[str, float]

    def values(self) -> dict[str, float]:
        return {**self.metrics, **self.outputs}


def tent(n: int = 2500, seed: int = 1, *, intake: bool = True, gap: tuple[int, int] | None = None,
         t0: float = T0, light_period: int = 600) -> list[Row]:
    """``n`` rows; ``gap`` = row index range without an intake reading."""
    rnd = random.Random(seed)
    temp, hum = 24.0, 55.0
    blower, heater, dehum = 30.0, 0.0, 0.0
    t = t0
    rows: list[Row] = []
    for i in range(n):
        t += rnd.choice((6.0, 6.0, 12.0, 30.0, 60.0, 300.0)) + rnd.uniform(0.0, 0.5)
        light = 100.0 if (i % light_period) < light_period * 10 // 24 else 0.0
        if rnd.random() < 0.05:
            blower = rnd.choice((0.0, 25.0, 50.0, 75.0, 100.0))
        if rnd.random() < 0.04:
            heater = rnd.choice((0.0, 0.0, 30.0, 60.0, 100.0))
        if rnd.random() < 0.03:
            dehum = rnd.choice((0.0, 50.0, 100.0))
        dt_min = (t - rows[-1].t) / 60.0 if rows else 0.1
        temp += dt_min * (0.012 * light / 100 - 0.0006 * blower + 0.01 * heater / 100
                          - 0.002 * (temp - 21.0)) + rnd.gauss(0.0, 0.02)
        hum += dt_min * (0.01 * light / 100 - 0.0012 * blower - 0.02 * dehum / 100
                         + 0.004 * (60.0 - hum)) + rnd.gauss(0.0, 0.15)
        out: dict[str, float] = {"blower": blower, "heater": heater, "dehumidifier": dehum,
                                 "light_1": light}
        if intake and not (gap and gap[0] <= i < gap[1]):
            out["ambient_temperature"] = 15.0 + rnd.gauss(0.0, 0.2)
        rows.append(Row(t, {"temperature": round(temp, 3), "humidity": round(hum, 2)}, out))
    return rows


def samples(mod: Any, rows: list[Row]) -> list[Any]:
    """``rows`` as ``mod.Sample`` objects (baseline ai_climate or the rewrite's model)."""
    return [mod.Sample(r.t, dict(r.metrics), dict(r.outputs)) for r in rows]


def fill(store: Any, rows: list[Row], panel: str = "dp1") -> None:
    for r in rows:
        store.append(panel, r.t, r.values())
