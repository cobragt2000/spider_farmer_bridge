"""A tent with a known two-store heat model: ground truth for the heat-model tests.

Truth (calibrated on a real 1 x 1 x 1.8 m tent in a cellar, audit/4-ki.md F3 / analyse/ki/sim_tent.py)::

    C_a dT_a/dt = K (T_m - T_a) + U_a (T_c - T_a) + P_heat + P_lamp - P_mist + q
    C_m dT_m/dt = K (T_a - T_m) + U_m (T_c - T_m)

C_a 30 kJ/K, C_m 600 kJ/K, K 17 W/K, U_a 2.5 W/K, U_m 40 W/K (steady loss 14.4 W/K, fast time
constant ~27 min). The heater draws 93 W in 3-min on / 3-min off cycles whenever its outlet is on;
the lamp gives 3 W per % brightness (17:00-11:00, 15-min fades 11 -> 25 %); the mister takes
20 W of heat while it runs and the circulation fan always runs with it (no heat). A small random
heat disturbance (Ornstein-Uhlenbeck, ``noise_w``). The sensor reports a value whenever its 0.1
rounding changes. Everything is deterministic per seed.

``closed_loop``: the heater outlet follows an automation (on below target - 2, off at target:
25 / 22 °C day / night) and the mister runs on a schedule; otherwise the heater outlet and the
mister switch at random, independent of the readings.
"""
from __future__ import annotations

import gzip
import json
import math
from typing import Any

import numpy as np

from custom_components.sf.features.ai import classify as C

T0 = 1_790_035_200.0          # a UTC midnight (Nov 2026)
TRUTH: dict[str, float] = {"C_a": 30e3, "C_m": 600e3, "K": 17.0, "U_a": 2.5, "U_m": 40.0,
                           "heater_w": 93.0, "lamp_w_per_pct": 3.0, "mist_w": 20.0}


def ua_steady(p: dict[str, float] = TRUTH) -> float:
    return p["U_a"] + p["K"] * p["U_m"] / (p["K"] + p["U_m"])


def tau_fast_min(p: dict[str, float] = TRUTH) -> float:
    A = np.array([[-(p["K"] + p["U_a"]) / p["C_a"], p["K"] / p["C_a"]],
                  [p["K"] / p["C_m"], -(p["K"] + p["U_m"]) / p["C_m"]]])
    return float(min(-1.0 / np.linalg.eigvals(A).real) / 60.0)


def _lamp(tod_h: float) -> float:
    if not (tod_h >= 17.0 or tod_h < 11.0):
        return 0.0
    since = (tod_h - 17.0) % 24.0
    until = (11.0 - tod_h) % 24.0
    b = 25.0
    if since < 0.25:
        b = 11.0 + 14.0 * since / 0.25
    if until < 0.25:
        b = 11.0 + 14.0 * until / 0.25
    return float(round(b))


def simulate(days: float = 5.0, seed: int = 1, *, dt: float = 10.0,  # noqa: PLR0915 - one loop
             noise_w: float = 3.0,
             closed_loop: bool = False, t0: float = T0, lamp_w0: float = 0.0,
             heater_from: tuple[float, bool] | None = None,
             lamp_dead_from: float | None = None) -> dict[str, Any]:
    """Event series as the recorder would hold them, plus the truth. ``heater_from`` = (t, on):
    from t on the heater outlet stays on / off; ``lamp_dead_from``: from then on the lamp gives
    no heat while its brightness still reads on."""
    rng = np.random.default_rng(seed)
    p = TRUTH
    n = int(days * 86400 / dt)
    Ta = Tm = 18.0
    q = 0.0
    wander = 0.0
    heat_sw = False
    phase = 0.0
    mist = False
    mist_until = next_mist = next_heat = 0.0
    log: dict[str, list[tuple[float, Any]]] = {k: [] for k in (
        "temp", "ambient", "light_1", "heater_w", "heater_sw", "mister", "fan")}
    last_rep = None
    for i in range(n):
        t = t0 + i * dt
        tod = ((t - t0) % 86400.0) / 3600.0
        light = _lamp(tod)
        wander = 0.9999 * wander + rng.normal(0.0, 0.002)
        Tc = 17.0 + 0.3 * math.sin(2 * math.pi * (t - t0) / 86400.0) + wander
        if heater_from is not None and t >= heater_from[0]:
            heat_sw = heater_from[1]
            if not mist and t >= next_mist:
                mist, mist_until = True, t + 120.0
            if mist and t >= mist_until:
                mist, next_mist = False, t + 900.0
        elif closed_loop:
            target = 25.0 if light > 0 else 22.0
            rep = last_rep if last_rep is not None else Ta
            if rep < target - 2.0:
                heat_sw = True
            elif rep >= target:
                heat_sw = False
            if not mist and t >= next_mist:
                mist, mist_until = True, t + 120.0
            if mist and t >= mist_until:
                mist, next_mist = False, t + 900.0
        else:
            if t >= next_heat:
                heat_sw = not heat_sw
                next_heat = t + rng.exponential(2400.0)
            if not mist and t >= next_mist:
                mist, mist_until = True, t + 120.0
            if mist and t >= mist_until:
                mist, next_mist = False, t + rng.exponential(900.0)
        if heat_sw:
            phase = (phase + dt) % 360.0
            p_heat = p["heater_w"] if phase < 180.0 else 0.0
        else:
            phase, p_heat = 0.0, 0.0
        q += -q * dt / 1800.0 + rng.normal(0.0, noise_w * math.sqrt(2 * dt / 1800.0))
        p_lamp = p["lamp_w_per_pct"] * light + (lamp_w0 if light > 0 else 0.0)
        if lamp_dead_from is not None and t >= lamp_dead_from:
            p_lamp = 0.0
        dTa = (p["K"] * (Tm - Ta) + p["U_a"] * (Tc - Ta) + p_heat + p_lamp
               - (p["mist_w"] if mist else 0.0) + q) / p["C_a"]
        dTm = (p["K"] * (Ta - Tm) + p["U_m"] * (Tc - Tm)) / p["C_m"]
        Ta += dTa * dt
        Tm += dTm * dt
        reading = round(Ta + rng.normal(0.0, 0.02), 1)
        if reading != last_rep:
            log["temp"].append((t, reading))
            last_rep = reading
        for key, val in (("light_1", light), ("heater_w", round(p_heat, 1)),
                         ("heater_sw", 100.0 if heat_sw else 0.0),
                         ("mister", 100.0 if mist else 0.0), ("fan", 100.0 if mist else 0.0)):
            if not log[key] or log[key][-1][1] != val:
                log[key].append((t, val))
        if i % 60 == 0:
            log["ambient"].append((t, round(Tc, 2)))
    return {"series": log, "t0": t0, "t1": t0 + n * dt,
            "truth": {"ua_w_per_k": ua_steady(), "tau_fast_min": tau_fast_min(),
                      "lamp_k_per_pct": p["lamp_w_per_pct"] / ua_steady(),
                      "heater_k_per_w": 1.0 / ua_steady(),
                      "mist_k_per_pct": -p["mist_w"] / 100.0 / ua_steady()}}


def classified(heater: str = "power") -> dict[str, Any]:
    """A zone as the integration classifies it: Light 1 + external mister, fan, heater."""
    ext = (C.foreign("sensor.heater_power") if heater == "power" else C.foreign("switch.heater"))
    devices: dict[str, Any] = {
        "light_1": {"effort": "speed", "speed": C.own("dp1", "light_1_brightness", "sensor")},
        "ext_1": {"effort": "switch", "switch": C.foreign("switch.mister"), "external": True,
                  "role": "other"},
        "ext_2": {"effort": "switch", "switch": C.foreign("switch.fan"), "external": True,
                  "role": "other"},
        "ext_3": ({"effort": "power", "power": ext, "external": True, "role": "other"}
                  if heater == "power" else
                  {"effort": "switch", "switch": ext, "external": True, "role": "other"}),
    }
    return {"metrics": {"temperature": C.own("dp1", "temperature", "sensor")},
            "devices": devices}


def outputs(sim: dict[str, Any], heater: str = "power") -> dict[str, list[tuple[float, Any]]]:
    s = sim["series"]
    return {"light_1": s["light_1"], "ext_1": s["mister"], "ext_2": s["fan"],
            "ext_3": s["heater_w"] if heater == "power" else s["heater_sw"]}


DATASET = "data/synthetic_tent.json.gz"


def write_dataset(path: str, days: float = 4.0, seed: int = 7) -> None:
    """The committed regression dataset (test_thermal_regression.py): 4 days, closed loop,
    lamp 3 W/% + 4.72 W when on (an unmodelled offset, as on the real SE3000)."""
    sim = simulate(days, seed, closed_loop=True, lamp_w0=4.72)
    s = sim["series"]
    data = {"t0": sim["t0"], "t1": sim["t1"],
            "series": {k: s[k] for k in ("temp", "ambient", "light_1", "heater_w", "mister",
                                         "fan")}}
    with open(path, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as fh:
        fh.write(json.dumps(data, separators=(",", ":")).encode())
