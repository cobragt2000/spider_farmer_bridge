"""4.4.8: one BLAS thread during a pass, the heat model refresh, and gains locked by hand that work
below the confidence limit."""

import threading

import numpy as np
import pytest

from custom_components.sf.features.ai import blas
from custom_components.sf.features.ai import learn as L
from custom_components.sf.features.ai import thermal as TH
from custom_components.sf.features.ai.control import DeviceSpec, GainOverride, MetricTarget, decide
from custom_components.sf.features.ai.model import MetricModel

from . import thermal_sim as TS

controlled = pytest.mark.skipif(blas.threads() is None, reason="no controllable OpenBLAS")


@controlled
def test_one_thread_inside_and_the_old_number_after():
    get, put = blas._control()
    before = get()
    put(3)
    try:
        with blas.one_thread():
            assert blas.threads() == 1
            with blas.one_thread():
                assert blas.threads() == 1
            assert blas.threads() == 1
        assert blas.threads() == 3
        with pytest.raises(ZeroDivisionError), blas.one_thread():
            1 / 0  # noqa: B018
        assert blas.threads() == 3
    finally:
        put(before)


@controlled
def test_overlapping_passes_restore_once():
    get, put = blas._control()
    before = get()
    put(2)
    inside, leave = threading.Event(), threading.Event()

    def other():
        with blas.one_thread():
            inside.set()
            leave.wait(5)

    t = threading.Thread(target=other)
    try:
        with blas.one_thread():
            t.start()
            assert inside.wait(5)
        assert blas.threads() == 1           # the other pass still runs
        leave.set()
        t.join(5)
        assert blas.threads() == 2
    finally:
        leave.set()
        put(before)


def test_without_a_known_blas_nothing_happens(monkeypatch):
    monkeypatch.setattr(blas, "_control", lambda: None)
    with blas.one_thread():
        assert float(np.ones(3) @ np.ones(3)) == 3.0
    assert blas.threads() is None


def test_a_refresh_agrees_with_a_full_fit_and_does_a_fraction_of_the_work(monkeypatch):
    runs = [0]
    columns = TH.columns
    monkeypatch.setattr(TH, "columns", lambda *a: (runs.__setitem__(0, runs[0] + 1), columns(*a))[1])
    sim = TS.simulate(5, 3)
    s = sim["series"]

    def fit(t1, keep):
        runs[0] = 0
        cut = {d: [x for x in v if x[0] <= t1] for d, v in TS.outputs(sim).items()}
        r = L.thermal_result([x for x in s["temp"] if x[0] <= t1], cut, TS.classified(),
                             ambient_c=[x for x in s["ambient"] if x[0] <= t1], ambient_id="x",
                             t0=sim["t0"], t1=t1, unit="°C", keep=keep)
        return r, runs[0]

    keep: dict = {}
    fit(sim["t1"] - 3600.0, keep)
    carry = keep["carry"]
    light, few = fit(sim["t1"], keep)
    full, many = fit(sim["t1"], {})
    assert keep["carry"] is carry
    assert few * 8 < many
    assert light["loss_per_h"] == pytest.approx(full["loss_per_h"], rel=0.05)
    for h, v in full["forecast"].items():
        assert light["forecast"][h] == pytest.approx(v, abs=0.15)
    for key, row in full["inputs"].items():
        if row["rise"] is not None:
            assert light["inputs"][key]["rise"] == pytest.approx(row["rise"], abs=0.3)
            assert light["inputs"][key]["rise_se"] is not None


def test_other_usable_devices_force_a_full_fit():
    sim = TS.simulate(4, 3)
    s = sim["series"]
    keep: dict = {}
    args = {"ambient_c": s["ambient"], "ambient_id": "x", "t0": sim["t0"], "t1": sim["t1"],
            "unit": "°C", "jackknife": False, "keep": keep}
    L.thermal_result(s["temp"], TS.outputs(sim), TS.classified(), **args)
    first = keep["carry"]
    fewer = dict(list(TS.outputs(sim).items())[:1])
    L.thermal_result(s["temp"], fewer, TS.classified(), **args)
    assert keep["carry"] is not first and keep["carry"].active != first.active


# ── locked gains ───────────────────────────────────────────────────────────

HUM = DeviceSpec("hum", "humidity", 1)
DEHUM = DeviceSpec("dehum", "humidity", -1)


def low(value, setpoint, conf=0.03):
    # a model nobody should trust: absurd drift, wrong signs
    model = MetricModel("humidity", 9.0, {"hum": -0.05, "dehum": 0.07}, 100, 0.1, conf, vent={})
    return MetricTarget("humidity", value, setpoint, model, deadband=2.0, horizon_min=10.0)


def test_a_locked_gain_works_below_the_confidence_limit():
    ov = {("dehum", "humidity"): GainOverride(-0.02, locked=True)}
    d = decide(targets=[low(65, 60)], devices=[HUM, DEHUM], overrides=ov, confidence_threshold=0.05)
    assert [(c.key, c.output_pct) for c in d.commands] == [("dehum", 25.0)]     # 0.5 / 0.02
    assert any("using your locked gains only" in n for n in d.notes)


def test_an_unlocked_gain_still_waits_for_confidence():
    ov = {("dehum", "humidity"): GainOverride(-0.02)}
    d = decide(targets=[low(65, 60)], devices=[HUM, DEHUM], overrides=ov, confidence_threshold=0.05)
    assert d.commands == () and any("holding" in n for n in d.notes)


def test_only_the_locked_device_is_used_and_only_in_its_direction():
    ov = {("dehum", "humidity"): GainOverride(-0.02, locked=True)}
    d = decide(targets=[low(50, 60)], devices=[HUM, DEHUM], overrides=ov, confidence_threshold=0.05)
    assert d.commands == () and any("no usable actuator to raise" in n for n in d.notes)


def test_a_confident_model_is_used_as_before():
    ov = {("dehum", "humidity"): GainOverride(-0.02, locked=True)}
    t = low(65, 60, conf=0.9)
    d = decide(targets=[t], devices=[DEHUM], overrides=ov, confidence_threshold=0.05)
    assert d.commands[0].output_pct == 100.0 and not any("locked gains only" in n for n in d.notes)
