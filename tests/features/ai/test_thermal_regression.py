"""Regression: the finished adaptive-climate code on a committed synthetic dataset.

``data/synthetic_tent.json.gz`` is 4 days of a closed-loop tent from ``thermal_sim.write_dataset``
(heater automation, mister + fan together, lamp 3 W/% + 4.72 W, 0.1 °C report-on-change sensor,
±3 W disturbance). Truth: loss 14.4 W/K, heater +3.22 K at 46.5 W, lamp +5.52 K at 25 %. The
pinned values are what the code gave when the heat model was added (closed loop biases the loss
~5 % high, audit/4-ki.md F3); the tolerances only absorb numerical noise across numpy versions.
The private real-tent extracts are never used in tests (analyse/ki/evaluate_feature.py).
"""
from __future__ import annotations

import gzip
import json
from pathlib import Path

import pytest

from custom_components.sf.features.ai import learn as L

from . import thermal_sim as TS

DATA = Path(__file__).with_name("data") / "synthetic_tent.json.gz"


@pytest.fixture(scope="module")
def tent():
    with gzip.open(DATA, "rt", encoding="utf-8") as fh:
        d = json.load(fh)
    s = d["series"]
    outputs = {"light_1": s["light_1"], "ext_1": s["mister"], "ext_2": s["fan"],
               "ext_3": s["heater_w"]}
    thermal = L.thermal_result(s["temp"], outputs, TS.classified(), ambient_c=s["ambient"],
                               ambient_id="sensor.cellar", t0=d["t0"], t1=d["t1"], unit="°C",
                               now=d["t1"])
    rate = L.learn({"temperature": s["temp"]}, outputs, light_keys=["light_1"])
    rate.pop("_slow")
    return thermal, L.combine(rate, thermal)


def test_heat_model_numbers(tent):
    th, _ = tent
    assert th["status"] == "ok" and th["days"] == 4.0
    assert th["loss_w_per_k"] == pytest.approx(15.1, abs=0.3)
    assert th["loss_w_per_k_se"] == pytest.approx(0.8, abs=0.3)
    assert th["tau_fast_min"] == pytest.approx(24.1, abs=0.6)
    assert th["heaters"] == ["ext_3"]
    assert th["heater_rise"] == pytest.approx(3.07, abs=0.06)
    ins = th["inputs"]
    assert set(ins) == {"light_1", "ext_1+ext_2", "ext_3"}
    assert ins["light_1"]["rise"] == pytest.approx(5.39, abs=0.08)
    assert ins["ext_1+ext_2"]["rise"] == pytest.approx(-0.20, abs=0.03)
    assert all(i["status"] == "significant" for i in ins.values())


def test_heat_model_forecasts(tent):
    th, _ = tent
    night = th["night"]
    assert night["with_heater"] == pytest.approx(20.19, abs=0.08)
    assert night["without_heater"] == pytest.approx(17.30, abs=0.08)
    assert night["end"] - night["start"] == 6 * 3600
    for h, want in (("15", 0.875), ("60", 0.906), ("180", 0.915), ("360", 0.949)):
        assert th["skill"][h] == pytest.approx(want, abs=0.015), h
    assert th["confidence"] == pytest.approx(89.9, abs=1.0)
    assert th["anomalies"] == []


def test_rate_model_is_honest_about_itself(tent):
    _, res = tent
    md = res["models"]["temperature"]
    assert md["groups"] == [["ext_1", "ext_2"]]
    assert md["gains"]["ext_1"] == md["gains"]["ext_2"]
    assert md["confidence"] == pytest.approx(0.18, abs=0.03)       # good at 15 min only
    assert md["forecast"]["horizons"]["15"] > 0.3 > md["forecast"]["horizons"]["60"]
    assert res["confidence_parts"]["temperature"]["source"] == "thermal"
    assert res["confidence"] == pytest.approx(89.9, abs=1.0)
