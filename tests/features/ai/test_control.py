"""Shadow-mode control decision engine (pure; no HA, no actuation).

Checks feed-forward direction + magnitude, the confidence gate, the gain blend/lock,
the wrong-sign-gain skip and its override rescue, rate limiting, output clamping, the
cross-effect pre-trigger, and that dispatch stays off unless live + allowed.
"""

import pytest

from custom_components.sf.features.ai.control import (
    ControlDecision,
    DeviceSpec,
    GainOverride,
    MetricTarget,
    decide,
    effective_gain,
)
from custom_components.sf.features.ai.model import MetricModel


def mk_model(metric, drift, gains, confidence=1.0, n=1000, r2=0.5):
    return MetricModel(metric=metric, drift=drift, gains=gains, n=n, r2=r2, confidence=confidence)


HUMIDIFIER = DeviceSpec(key="hum", metric="humidity", direction=1)
DEHUM = DeviceSpec(key="dehum", metric="humidity", direction=-1)
HEATER = DeviceSpec(key="heater", metric="temperature", direction=1)


def _humidity_target(value, setpoint, gains, confidence=1.0, **kw):
    return MetricTarget(
        metric="humidity",
        value=value,
        setpoint=setpoint,
        model=mk_model("humidity", 0.0, gains, confidence),
        **kw,
    )


def test_raise_humidity_picks_humidifier():
    t = _humidity_target(50.0, 60.0, {"hum": 0.02})
    d = decide(targets=[t], devices=[HUMIDIFIER, DEHUM])
    assert len(d.commands) == 1
    cmd = d.commands[0]
    assert cmd.key == "hum"
    assert cmd.output_pct > 0
    assert not d.dispatch  # shadow default


def test_lower_humidity_picks_dehumidifier():
    t = _humidity_target(70.0, 60.0, {"dehum": -0.02})
    d = decide(targets=[t], devices=[HUMIDIFIER, DEHUM])
    assert [c.key for c in d.commands] == ["dehum"]
    assert d.commands[0].output_pct > 0


def test_within_deadband_no_command():
    t = _humidity_target(59.5, 60.0, {"hum": 0.02}, deadband=1.0)
    d = decide(targets=[t], devices=[HUMIDIFIER, DEHUM])
    assert d.commands == ()


def test_confidence_gate_holds():
    t = _humidity_target(50.0, 60.0, {"hum": 0.02}, confidence=0.2)
    d = decide(targets=[t], devices=[HUMIDIFIER], confidence_threshold=0.5)
    assert d.commands == ()
    assert any("confidence" in n for n in d.notes)


def test_no_actuator_for_metric():
    t = MetricTarget("temperature", 20.0, 26.0, mk_model("temperature", 0.0, {}))
    d = decide(targets=[t], devices=[HUMIDIFIER, DEHUM])
    assert d.commands == ()
    assert any("no usable actuator" in n for n in d.notes)


def test_output_closes_error_by_the_model():
    # required_rate = err/horizon = 10/10 = 1.0 %/min; out = (1.0 - drift)/gain = 1.0/0.05 = 20.
    t = _humidity_target(50.0, 60.0, {"hum": 0.05}, horizon_min=10.0)
    d = decide(targets=[t], devices=[DeviceSpec("hum", "humidity", 1)])
    assert d.commands[0].output_pct == pytest.approx(20.0, abs=1e-6)


def test_output_clamped_to_bounds():
    # A huge error would demand >100%; clamp to out_max.
    t = _humidity_target(10.0, 90.0, {"hum": 0.01}, horizon_min=5.0)
    dev = DeviceSpec("hum", "humidity", 1, out_max=100.0)
    d = decide(targets=[t], devices=[dev])
    assert d.commands[0].output_pct == 100.0


def test_rate_limit_caps_the_step():
    t = _humidity_target(50.0, 60.0, {"hum": 0.05}, horizon_min=10.0)  # wants 20%
    dev = DeviceSpec("hum", "humidity", 1, max_step=5.0)
    d = decide(targets=[t], devices=[dev], prev_output={"hum": 10.0})
    assert d.commands[0].output_pct == pytest.approx(15.0)  # 10 + max_step


def test_effective_gain_blend_and_lock():
    # unlocked: confidence-weighted between override and learned.
    assert effective_gain(0.02, GainOverride(0.10), 0.5) == pytest.approx(0.06)
    # low confidence leans on the user's value.
    assert effective_gain(0.02, GainOverride(0.10), 0.0) == pytest.approx(0.10)
    # high confidence leans on the data.
    assert effective_gain(0.02, GainOverride(0.10), 1.0) == pytest.approx(0.02)
    # locked => authoritative; None => learned.
    assert effective_gain(0.02, GainOverride(0.10, locked=True), 1.0) == pytest.approx(0.10)
    assert effective_gain(0.02, None, 0.3) == pytest.approx(0.02)


def test_wrong_sign_gain_skipped_then_rescued_by_locked_override():
    # Collinearity mis-learned the humidifier as drying (negative) -> skipped with a note.
    t = _humidity_target(50.0, 60.0, {"hum": -0.02})
    skipped = decide(targets=[t], devices=[HUMIDIFIER])
    assert skipped.commands == ()
    assert any("unusable for direction" in n for n in skipped.notes)
    # A locked positive override teaches the right gain -> a command appears.
    rescued = decide(
        targets=[t],
        devices=[HUMIDIFIER],
        overrides={("hum", "humidity"): GainOverride(0.03, locked=True)},
    )
    assert [c.key for c in rescued.commands] == ["hum"]
    assert rescued.commands[0].output_pct > 0


def test_cross_effect_pretrigger_note():
    # Heater drives temperature up but dries the air; predicted humidity leaves its band.
    # heater gain 0.05 -> out = (4/10)/0.05 = 8%; humidity cross -0.1 -> predicted
    # 55 + (-0.1*8*10) = 47, below the lo=50 band.
    temp = MetricTarget("temperature", 22.0, 26.0, mk_model("temperature", 0.0, {"heater": 0.05}), horizon_min=10.0)
    hum = MetricTarget(
        "humidity", 55.0, 55.0,  # on-setpoint, so humidity itself issues no command
        mk_model("humidity", 0.0, {"heater": -0.1}),
        deadband=1.0, horizon_min=10.0, lo=50.0, hi=65.0,
    )
    d = decide(targets=[temp, hum], devices=[HEATER])
    assert [c.key for c in d.commands] == ["heater"]
    assert any("pre-trigger" in n and "humidity" in n for n in d.notes)


def test_dispatch_only_when_live_and_allowed():
    t = _humidity_target(50.0, 60.0, {"hum": 0.02})
    assert decide(targets=[t], devices=[HUMIDIFIER], shadow=True, allow_control=True).dispatch is False
    assert decide(targets=[t], devices=[HUMIDIFIER], shadow=False, allow_control=False).dispatch is False
    live = decide(targets=[t], devices=[HUMIDIFIER], shadow=False, allow_control=True)
    assert live.dispatch is True
    assert isinstance(live, ControlDecision)


def test_picks_strongest_gain_among_candidates():
    t = _humidity_target(50.0, 60.0, {"hum": 0.02, "hum2": 0.08})
    dev2 = DeviceSpec("hum2", "humidity", 1)
    d = decide(targets=[t], devices=[HUMIDIFIER, dev2])
    assert d.commands[0].key == "hum2"  # larger gain reaches target faster
