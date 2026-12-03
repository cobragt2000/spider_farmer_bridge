"""The two-store heat model (features/ai/thermal.py) on a synthetic tent with known truth.

DEVIATIONS.md "Adaptive climate: heat model". Ground truth: tests/features/ai/thermal_sim.py
(steady loss 14.4 W/K, fast time constant ~25 min, heater 93 W cycling, lamp 3 W/%, mister -20 W).
Tolerances are what the fit achieves on 5 days of 0.1 °C report-on-change readings with a ±3 W
disturbance (open loop); closed loop is biased (audit/4-ki.md F3) and only checked loosely.
"""
from __future__ import annotations

import math

import numpy as np
import pytest

from custom_components.sf.features.ai import learn as L
from custom_components.sf.features.ai import thermal as TH

from . import thermal_sim as TS


def _run(sim, heater: str = "power", jackknife: bool = True, unit: str = "°C"):
    s = sim["series"]
    return L.thermal_result(s["temp"], TS.outputs(sim, heater), TS.classified(heater),
                            ambient_c=s["ambient"], ambient_id="sensor.cellar", t0=sim["t0"],
                            t1=sim["t1"], unit=unit, now=sim["t1"], jackknife=jackknife)


@pytest.fixture(scope="module")
def open_loop():
    out = {}
    for seed in range(1, 7):
        sim = TS.simulate(5, seed)
        out[seed] = _run(sim) | {"_truth": sim["truth"]}
    return out


# ── numerics ──────────────────────────────────────────────────────────────────


def test_bin_means_is_the_exact_time_mean_of_a_held_series():
    edges = np.array([0.0, 10.0, 20.0, 30.0])
    got = TH.bin_means([(0.0, 1.0), (5.0, 3.0), (25.0, None)], edges)
    assert got[0] == pytest.approx(2.0) and got[1] == pytest.approx(3.0)
    assert got[2] == pytest.approx(3.0)        # half unknown: mean of the known half
    assert math.isnan(TH.bin_means([(0.0, 1.0), (21.0, None)], edges)[2])   # < 50 % known


def test_blocked_recursion_equals_the_loop():
    rng = np.random.default_rng(1)
    w = rng.normal(size=(3, 5000))
    for lam in (0.2, 0.9, 0.9999):
        z = np.zeros((3, 5001))
        z[:, 0] = [1.0, -2.0, 0.5]
        for k in range(5000):
            z[:, k + 1] = lam * z[:, k] + w[:, k]
        assert np.allclose(TH._recur(lam, w, z[:, 0]), z, rtol=1e-9, atol=1e-9)


def test_switch_counting_ignores_fades_and_counts_a_burst_once():
    t = 120.0 * np.arange(85)
    fade = np.concatenate([np.zeros(10), np.arange(11, 26), np.full(50, 25.0), np.zeros(10)])
    assert TH.count_switches(fade, t, 10.0) == 2       # on (0 -> 11) and off, not the fade
    burst = np.tile([0.0, 100.0], 7)                   # 13 switchings within 26 min
    assert TH.count_switches(burst, t[:14], 10.0) == 1
    spread = np.repeat(np.tile([0.0, 100.0], 4), 15)   # one switching per half hour
    assert TH.count_switches(spread, 120.0 * np.arange(120), 10.0) == 7
    split = np.array([0.0, 0.0, 6.0, 12.0, 13.0, 14.0])  # 0 -> 12 spread over two bin means
    assert TH.count_switches(split, t[:6], 10.0) == 1


# ── ground truth ──────────────────────────────────────────────────────────────


def test_recovers_loss_time_constant_and_effects(open_loop):
    for seed, r in open_loop.items():
        tr = r["_truth"]
        ins = r["inputs"]
        assert r["status"] == "ok" and r["ambient"] == "sensor.cellar"
        assert r["loss_w_per_k"] == pytest.approx(tr["ua_w_per_k"], rel=0.08), seed
        assert r["tau_fast_min"] == pytest.approx(tr["tau_fast_min"], rel=0.08), seed
        heat = ins["ext_3"]
        assert heat["unit"] == "W" and 44.0 <= heat["level"] <= 50.0     # 93 W, 3 min on / off
        assert heat["rise"] == pytest.approx(tr["heater_k_per_w"] * heat["level"], rel=0.08)
        lamp = ins["light_1"]
        assert lamp["rise"] == pytest.approx(tr["lamp_k_per_pct"] * lamp["level"], rel=0.08)
        assert r["heaters"] == ["ext_3"] and r["heater_rise"] == heat["rise"]


def test_mister_and_fan_that_always_run_together_are_one_input(open_loop):
    for r in open_loop.values():
        assert "ext_1" not in r["inputs"] and "ext_2" not in r["inputs"]
        mist = r["inputs"]["ext_1+ext_2"]
        assert mist["members"] == ["ext_1", "ext_2"] and mist["rise"] < 0
        truth = r["_truth"]["mist_k_per_pct"] * mist["level"]
        assert abs(mist["rise"] - truth) < max(0.15, 3 * mist["rise_se"])


def test_standard_errors_cover_the_truth(open_loop):
    """|estimate - truth| <= 2 SE in at least 5 of 6 seeds for the loss and the heater."""
    loss = heat = lamp = 0
    for r in open_loop.values():
        tr = r["_truth"]
        loss += abs(r["loss_w_per_k"] - tr["ua_w_per_k"]) <= 2 * r["loss_w_per_k_se"]
        h = r["inputs"]["ext_3"]
        heat += abs(h["rise"] - tr["heater_k_per_w"] * h["level"]) <= 2 * h["rise_se"]
        lp = r["inputs"]["light_1"]
        lamp += abs(lp["rise"] - tr["lamp_k_per_pct"] * lp["level"]) <= 2 * lp["rise_se"]
        assert all(i["status"] == "significant" for i in r["inputs"].values())
    assert loss >= 5 and heat >= 5 and lamp >= 4


def test_forecasts_beat_no_change_and_confidence_is_their_skill(open_loop):
    for r in open_loop.values():
        for h in ("15", "60", "180", "360"):
            assert r["mae"][h] < r["mae_persistence"][h]
            assert r["skill"][h] > 0.5
        score = sum(min(1.0, max(0.0, r["skill"][h])) for h in ("15", "60", "180")) / 3
        assert r["confidence"] == pytest.approx(100 * score, abs=0.2)
        assert r["confidence"] < 100
        assert set(r["forecast"]) == {"15", "60", "180", "360"}


def test_night_end_with_and_without_heater_matches_the_truth():
    """History ends 10 min after lights-off (11:10); the truth then runs on with the heater
    held on, or off, until lights-on at 17:00."""
    days = 4 + (11 + 10 / 60) / 24
    t_cut = TS.T0 + days * 86400
    t_end = TS.T0 + 4 * 86400 + 17 * 3600
    for seed in (1, 2):
        truth = {}
        for on in (True, False):
            full = TS.simulate(4.8, seed, heater_from=(t_cut, on))
            truth[on] = [v for t, v in full["series"]["temp"] if t < t_end][-1]
        night = _run(TS.simulate(days, seed))["night"]
        assert night["start"] == pytest.approx(t_cut, abs=150) and night["end"] == t_end
        assert night["with_heater"] == pytest.approx(truth[True], abs=0.4)
        assert night["without_heater"] == pytest.approx(truth[False], abs=0.4)
        assert night["without_heater"] < night["expected"] <= night["with_heater"] + 0.05


def test_switch_only_heater_gives_a_rate_but_no_watts():
    sim = TS.simulate(5, 3)
    r = _run(sim, heater="switch")
    assert r["loss_w_per_k"] is None and r["loss_w_per_k_se"] is None
    lam = 1.0 / (TS.TRUTH["C_a"] / TS.ua_steady()) * 3600.0      # K/h per K of the truth
    assert r["loss_per_h"] == pytest.approx(lam, rel=0.12)
    heat = r["inputs"]["ext_3"]
    assert heat["unit"] == "%" and heat["level"] == pytest.approx(100.0)
    assert heat["rise"] == pytest.approx(46.5 / TS.ua_steady(), rel=0.1)
    assert r["heaters"] == ["ext_3"]           # found by its effect: role "other", +3 K


def test_closed_loop_is_still_useful():
    r = _run(TS.simulate(5, 2, closed_loop=True))
    assert r["loss_w_per_k"] == pytest.approx(TS.ua_steady(), rel=0.2)
    assert r["skill"]["60"] > 0.5 and r["confidence"] > 50


def test_lamp_that_gives_no_heat_is_flagged():
    t_dead = TS.T0 + 4 * 86400 + 16.9 * 3600
    dead = _run(TS.simulate(4 + 17.3 / 24, 2, lamp_dead_from=t_dead), jackknife=False)
    fine = _run(TS.simulate(4 + 17.3 / 24, 2), jackknife=False)
    assert [a["kind"] for a in dead["anomalies"]] == ["lamp_no_heat"]
    assert dead["anomalies"][0]["device"] == "light_1"
    assert fine["anomalies"] == []


# ── gates, pending, units ─────────────────────────────────────────────────────


def test_a_short_episode_is_inactive_not_a_learned_effect():
    sim = TS.simulate(4, 5)
    s = sim["series"]
    t_ep = TS.T0 + 2 * 86400
    blower = [(TS.T0, 0.0), (t_ep, 30.0), (t_ep + 27 * 60, 0.0)]
    cl = TS.classified()
    cl["devices"]["blower"] = {"effort": "speed", "speed": object()}
    out = {**TS.outputs(sim), "blower": blower}
    r = L.thermal_result(s["temp"], out, cl, ambient_c=s["ambient"], ambient_id="x",
                         t0=sim["t0"], t1=sim["t1"], unit="°C", jackknife=False)
    b = r["inputs"]["blower"]
    assert b["status"] == "inactive" and b["rise"] is None
    assert 0 < b["switches"] < TH.MIN_SWITCHES


def test_too_little_data_is_pending():
    sim = TS.simulate(0.4, 1)
    r = _run(sim)
    assert r["status"] == "pending" and r["reason"] == "short" and r["confidence"] == 0.0
    assert r["unit"] == "°C"


def test_without_ambient_a_constant_ambient_is_estimated():
    sim = TS.simulate(4, 4)
    s = sim["series"]
    r = L.thermal_result(s["temp"], TS.outputs(sim), TS.classified(), ambient_c=None,
                         ambient_id=None, t0=sim["t0"], t1=sim["t1"], unit="°C", jackknife=False)
    assert r["status"] == "ok" and r["ambient"] is None and r["ambient_now"] is None
    assert r["skill"]["60"] > 0.5


def test_heater_found_by_its_effect_needs_a_standard_error():
    """An unlabelled input counts as a heater only once its warming is significant."""
    sim = TS.simulate(4, 1)
    r = _run(sim, jackknife=False)
    assert r["inputs"]["ext_3"]["status"] == "pending" and r["heaters"] == []
    assert r["heater_rise"] is None and r["night"]["with_heater"] is None


def test_fahrenheit_display():
    sim = TS.simulate(4, 1)
    c = _run(sim)
    f = _run(sim, unit="°F")
    assert f["unit"] == "°F" and c["unit"] == "°C"
    assert f["forecast"]["60"] == pytest.approx(c["forecast"]["60"] * 1.8 + 32, abs=0.02)
    assert f["heater_rise"] == pytest.approx(c["heater_rise"] * 1.8, abs=0.02)
    assert f["inputs"]["light_1"]["rise"] == pytest.approx(c["inputs"]["light_1"]["rise"] * 1.8,
                                                           abs=0.02)
    assert f["loss_w_per_k"] == c["loss_w_per_k"]           # physical unit, W/K
    assert f["mae"]["60"] == pytest.approx(c["mae"]["60"] * 1.8, abs=0.02)
