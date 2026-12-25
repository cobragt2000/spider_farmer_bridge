"""Devices sharing a job, holding a metric another device disturbs, the lights as disturbance, and
the temperature target that follows the grow plan."""

import json

import pytest

from custom_components.sf.features.ai.control import (
    DeviceSpec,
    GainOverride,
    MetricTarget,
    VpdControlConfig,
    decide,
    effective_output,
)
from custom_components.sf.features.ai.controller import (
    ambient_levers,
    devices_from_roles,
    plan_panel,
    plan_summary,
)
from custom_components.sf.features.ai.model import MetricModel
from custom_components.sf.features.ai.passes import Learner
from custom_components.sf.features.ai.targets import Follow, Target, follow, is_day
from custom_components.sf.features.ai.vpd import rh_for_vpd, vpd_kpa

from .fakes import FakeView, dp1

BLOWER = DeviceSpec("blower", "", 0, ambient=True, floor=25.0)
DEHUM = DeviceSpec("dehum", "humidity", -1, effort="enum", states=(("low", 50.0), ("high", 100.0)))
HUMIDIFIER = DeviceSpec("hum", "humidity", 1, effort="gear", levels=4)
HEATER = DeviceSpec("heater", "temperature", 1, effort="gear", levels=10)


def model(metric, gains, drift=0.0, confidence=1.0, vent=None):
    return MetricModel(metric, drift, gains, 1000, 0.5, confidence, vent=vent or {})


def humidity(value, setpoint, gains, **kw):
    drift, conf, vent = kw.pop("drift", 0.0), kw.pop("confidence", 1.0), kw.pop("vent", None)
    return MetricTarget("humidity", value, setpoint, model("humidity", gains, drift, conf, vent),
                        deadband=2.0, horizon_min=10.0, **kw)


def temperature(value, setpoint, gains, **kw):
    drift, conf, vent = kw.pop("drift", 0.0), kw.pop("confidence", 1.0), kw.pop("vent", None)
    return MetricTarget("temperature", value, setpoint,
                        model("temperature", gains, drift, conf, vent),
                        deadband=0.5, horizon_min=10.0, **kw)


def got(d):
    return [(c.key, c.metric, c.why) for c in d.commands]


# ── sharing one job ────────────────────────────────────────────────────────


def test_one_device_is_enough_when_it_can_do_it():
    d = decide(targets=[humidity(65, 60, {"blower": -0.02, "dehum": -0.01})], devices=[BLOWER, DEHUM])
    assert got(d) == [("blower", "humidity", "main")]


def test_the_next_device_joins_when_the_strongest_is_at_its_limit():
    # 20 % in 10 min = 2 %/min; the blower gives at most 1.5, the dehumidifier the last 0.5
    t = humidity(80, 60, {"blower": -0.015, "dehum": -0.01})
    d = decide(targets=[t], devices=[DEHUM, BLOWER])
    assert got(d) == [("blower", "humidity", "main"), ("dehum", "humidity", "assist")]
    assert [c.display for c in d.commands] == ["100%", "low"]
    assert all(c.need == -1 for c in d.commands)
    assert not any("limit" in n for n in d.notes)


def test_everything_at_its_limit_is_said():
    d = decide(targets=[humidity(95, 60, {"blower": -0.01, "dehum": -0.005})], devices=[BLOWER, DEHUM])
    assert [c.display for c in d.commands] == ["100%", "high"]
    assert any("every usable device is at its limit; 20.0 short" in n for n in d.notes)


def test_only_devices_that_push_the_right_way_team_up():
    d = decide(targets=[humidity(80, 60, {"blower": -0.01, "dehum": 0.02, "hum": 0.05})],
               devices=[BLOWER, DEHUM, HUMIDIFIER])
    assert got(d) == [("blower", "humidity", "main")]
    assert any("dehum gain" in n and "unusable" in n for n in d.notes)


def test_a_locked_gain_lets_a_mislearned_device_join():
    d = decide(targets=[humidity(80, 60, {"blower": -0.015, "dehum": 0.02})], devices=[BLOWER, DEHUM],
               overrides={("dehum", "humidity"): GainOverride(-0.01, locked=True)})
    assert [c.key for c in d.commands] == ["blower", "dehum"]


def test_a_low_confidence_metric_gets_no_team():
    t = humidity(80, 60, {"blower": -0.015, "dehum": -0.01}, confidence=0.1)
    assert decide(targets=[t], devices=[BLOWER, DEHUM]).commands == ()


@pytest.mark.parametrize(("dev", "pct", "real"), [
    (HUMIDIFIER, 30.0, 25.0), (HUMIDIFIER, 5.0, 0.0), (DEHUM, 60.0, 50.0), (DEHUM, 10.0, 0.0),
    (DeviceSpec("o", "humidity", 1, effort="switch"), 12.0, 100.0), (BLOWER, 38.4, 38.4)])
def test_effective_output_is_the_native_step(dev, pct, real):
    assert effective_output(dev, pct) == pytest.approx(real)


# ── how hard: nothing on target, more with the distance ────────────────────


def tent(rh, devices, drift=9.3):
    """A tent like a real one: the model learned a strong upward drift behind an ever-running blower."""
    t = MetricTarget("humidity", rh, 54.0, model("humidity", {"blower": -0.0334, "dehum": -0.0686},
                     drift, vent={"blower": 0.0085}), deadband=2.0, horizon_min=15.0, ambient_value=38.6)
    return {c.key: c.output_pct for c in decide(targets=[t], devices=devices).commands}


def test_a_drying_device_is_off_at_the_target_and_below_it():
    for rh in (40, 48, 51, 52, 53, 53.9, 54):
        assert tent(rh, [BLOWER, DEHUM]) == {}


def test_the_effort_grows_with_the_distance_and_never_shrinks():
    alone = [tent(rh / 4, [BLOWER]).get("blower", 0.0) for rh in range(54 * 4, 75 * 4)]
    assert alone == sorted(alone) and alone[0] == 0.0 and alone[-1] == 100.0
    assert 25.0 <= tent(55, [BLOWER])["blower"] < tent(56, [BLOWER])["blower"] < tent(58, [BLOWER])["blower"]


def test_far_off_the_next_device_joins():
    assert "dehum" not in tent(55.5, [BLOWER, DEHUM])
    assert set(tent(60, [BLOWER, DEHUM])) == {"blower", "dehum"}


def test_a_raising_device_ramps_the_same_way():
    def heat(value):
        t = temperature(value, 25, {"heater": 0.02}, drift=-1.0)
        return sum(c.output_pct for c in decide(targets=[t], devices=[HEATER]).commands)
    got_ = [heat(v / 20) for v in range(26 * 20, 22 * 20, -1)]
    assert got_ == sorted(got_) and heat(25) == heat(25.4) == 0.0 and heat(24.8) > 0.0


def test_a_metric_coming_back_by_itself_is_left_alone():
    assert tent(55, [BLOWER, DEHUM], drift=-1.0) == {}


# ── one plan for both metrics ──────────────────────────────────────────────


def test_a_heater_joins_when_the_blower_cools_the_tent_below_its_target():
    hum = humidity(75, 60, {"blower": -0.015})
    cool = temperature(24.8, 25, {"blower": -0.02, "heater": 0.05})
    d = decide(targets=[hum, cool], devices=[BLOWER, HEATER])
    assert got(d) == [("blower", "humidity", "main"), ("heater", "temperature", "hold")]
    assert d.commands[1].need == 1
    for value in (25, 25.3):                 # on target or above it: no heat yet
        t = temperature(value, 25, {"blower": -0.02, "heater": 0.05})
        assert [c.key for c in decide(targets=[hum, t], devices=[BLOWER, HEATER]).commands] == ["blower"]


def test_a_metric_that_stays_in_band_gets_no_device():
    d = decide(targets=[humidity(75, 60, {"blower": -0.015}), temperature(25, 25, {"blower": -0.0001,
               "heater": 0.03})], devices=[BLOWER, HEATER])
    assert [c.key for c in d.commands] == ["blower"]


def test_what_a_device_does_on_the_side_counts():
    # the blower that dries the tent also cools it far enough: nothing else for temperature
    hum = humidity(75, 60, {"blower": -0.015})
    temp = temperature(26, 25, {"blower": -0.001, "ac": -0.05})
    d = decide(targets=[hum, temp], devices=[BLOWER, DeviceSpec("ac", "temperature", -1)])
    assert [c.key for c in d.commands] == ["blower"]


def test_the_lights_are_part_of_the_job():
    t = temperature(24, 26, {"heater": 0.01, "light_1": 0.002})
    dark = decide(targets=[t], devices=[HEATER], outputs={"light_1": 0.0, "heater": 0.0})
    lit = decide(targets=[t], devices=[HEATER], outputs={"light_1": 80.0, "heater": 0.0})
    assert dark.commands[0].output_pct == pytest.approx(20.0)
    assert lit.commands == ()            # 4 % is left: less than the heater's smallest level


def test_a_running_lever_is_not_a_disturbance():
    t = humidity(75, 60, {"blower": -0.03})
    a = decide(targets=[t], devices=[BLOWER], outputs={"blower": 100.0})
    b = decide(targets=[t], devices=[BLOWER], outputs={"blower": 0.0})
    assert a.commands == b.commands


def test_still_never_dispatches_in_shadow():
    t = humidity(80, 60, {"blower": -0.015, "dehum": -0.01})
    assert decide(targets=[t], devices=[BLOWER, DEHUM], allow_control=True).dispatch is False


# ── temperature target ─────────────────────────────────────────────────────


PLAN = {"active": True, "progress": {"stageId": 2}, "stages": [
    {"stageId": 1, "temp_day": 20, "temp_night": 18, "temp_dz": 1},
    {"stageId": 2, "temp_day": 25, "temp_night": 21, "temp_dz": 1.5,
     "humi_day": 57, "humi_night": 50, "humi_dz": 3}]}
ENV = {"env_day_start": "06:00", "env_day_end": "18:00", "env_temp_day": "77", "env_temp_night": "68",
       "env_temp_deadband": "2", "env_humi_day": "60", "env_humi_night": "55", "env_humi_deadband": "4"}


def at(fields, hour, fahrenheit=True):
    return follow(fields.get, fahrenheit=fahrenheit, now_min=hour * 60)


def test_targets_are_the_running_plan_stage_by_day_and_night():
    f = {**ENV, "plan": json.dumps(PLAN)}
    assert at(f, 12).temperature == Target(25.0, 1.5, "plan")
    assert at(f, 23).temperature == Target(21.0, 1.5, "plan")
    assert at(f, 12).humidity == Target(57.0, 3.0, "plan")
    assert at(f, 23).humidity == Target(50.0, 3.0, "plan")


def test_targets_without_a_plan_are_the_environment_settings_in_their_own_unit():
    for plan in (None, "", "{bad", json.dumps({**PLAN, "active": False}), json.dumps({"active": True})):
        got = at({**ENV, "plan": plan}, 12)
        assert got.temperature.value == pytest.approx(25.0) and got.temperature.source == "environment"
        assert got.temperature.dead == pytest.approx(2 / 1.8)
        assert got.humidity == Target(60.0, 4.0, "environment")
    assert at({**ENV, "env_temp_day": "24", "env_temp_deadband": "1"}, 12, False).temperature == Target(
        24.0, 1.0, "environment")


def test_a_stage_without_a_value_falls_back_and_nothing_set_follows_nothing():
    plan = {"active": True, "stages": [{"stageId": 1, "temp_day": None}]}
    assert at({**ENV, "plan": json.dumps(plan)}, 12).temperature.source == "environment"
    assert at({}, 12) == Follow()


def test_leaf_offset_is_the_calibration_tabs_day_or_night_value():
    f = {**ENV, "leaf_offset": "1.8", "leaf_offset_night": "-3.6"}
    assert at(f, 12).leaf_offset_c == pytest.approx(-1.0)       # leaf warmer than the air
    assert at(f, 23).leaf_offset_c == pytest.approx(2.0)        # and cooler at night
    assert at(f, 12, False).leaf_offset_c == pytest.approx(-1.8)


def test_the_controllers_own_day_flag_wins_over_the_clock():
    f = {**ENV, "is_day_env_target": "OFF"}
    assert at(f, 12).temperature.value == pytest.approx(20.0)


@pytest.mark.parametrize(("start", "end", "hour", "day"), [
    ("06:00", "18:00", 5, False), ("06:00", "18:00", 6, True), ("06:00", "18:00", 18, False),
    ("18:00", "06:00", 23, True), ("18:00", "06:00", 3, True), ("18:00", "06:00", 12, False),
    (None, "06:00", 12, True), ("x", "y", 1, True)])
def test_day_window(start, end, hour, day):
    assert is_day(start, end, hour * 60) is day


def panel(temp, rh, temp_target=None, humidity=None, leaf=None, **cfg):
    return plan_panel(
        models={"temperature": {"gains": {"heater": 0.02}, "confidence": 1.0},
                "humidity": {"gains": {"dehumidifier": -0.05}, "confidence": 1.0}},
        temp_display=temp, rh_pct=rh, temp_unit="°C",
        devices=devices_from_roles({"heater": "heater", "dehumidifier": "dehumidifier"})
        + ambient_levers([]),
        config=VpdControlConfig(mode="temp_priority", target_vpd_kpa=1.45, **cfg),
        follow=Follow(Target(*temp_target, "plan") if temp_target else None,
                      Target(*humidity, "environment") if humidity else None, leaf))


def test_blank_target_follows_the_plan_and_asks_for_heat():
    p = panel(22.0, 45.0, (25.0, 1.0))
    s = plan_summary(p, VpdControlConfig(mode="temp_priority"))
    assert s["setpoint"]["temp_c"] == 25.0 and s["setpoint"]["source"] == "plan"
    assert ("heater", "temperature") in [(c["key"], c["metric"]) for c in s["commands"]]
    assert {"need", "why", "display"} <= set(s["commands"][0])


def test_inside_the_plan_band_temperature_is_left_alone_and_vpd_is_solved_for_now():
    p = panel(24.4, 45.0, (25.0, 1.0))
    assert all(c.metric != "temperature" for c in p.decision.commands)
    assert p.setpoint.rh_pct == pytest.approx(rh_for_vpd(24.4, 1.45, 0.0))


def test_a_typed_target_wins_and_no_target_holds_the_present_temperature():
    assert panel(22.0, 45.0, (25.0, 1.0), temp_target_c=23.0).setpoint.air_temp_c == 23.0
    p = panel(22.0, 45.0)
    assert p.setpoint.air_temp_c == 22.0 and p.temp_source == "current"


def test_humidity_range_follows_the_panel_and_not_the_old_card_bounds():
    p = panel(25.0, 70.0, (25.0, 1.0), (62.0, 3.0), rh_min=50.0, rh_max=60.0)
    assert p.setpoint.rh_pct == 59.0 and p.setpoint.clamped          # 1.45 kPa would need 54 %
    assert (p.limits["rh_min"], p.limits["rh_max"], p.limits["rh_source"]) == (59.0, 65.0, "environment")
    old = panel(25.0, 70.0, (25.0, 1.0), None, rh_min=56.0, rh_max=60.0)
    assert old.setpoint.rh_pct == 56.0 and old.limits["rh_source"] == "manual"


def test_a_blank_leaf_offset_follows_calibration_and_a_typed_one_wins():
    warm, typed, none = panel(25.0, 60.0, leaf=-1.0), panel(25.0, 60.0, leaf=-1.0, leaf_offset_c=0.0), panel(25.0, 60.0)
    assert warm.measured_vpd_kpa == pytest.approx(vpd_kpa(25.0, 60.0, -1.0))
    assert warm.measured_vpd_kpa > typed.measured_vpd_kpa == none.measured_vpd_kpa
    assert [x.limits["leaf_source"] for x in (warm, typed, none)] == ["calibration", "manual", "none"]


async def test_the_learner_hands_the_plan_target_and_present_outputs_over():
    class Hass:
        async def async_add_executor_job(self, fn, *args):
            return fn(*args)

    view = FakeView({"dp1": dp1()}, card_options={"dp1": {"ai_vpd_mode": "temp_priority"}})
    view.targets["dp1"] = Follow(Target(27.0, 1.0, "plan"), Target(57.0, 3.0, "plan"), -1.0)
    bodies = []
    learner = Learner(Hass(), view, None, [], lambda mac, body: bodies.append(json.loads(body)))
    classified = learner.classify("dp1", None)
    res = {"models": {}}
    learner._shadow_control("dp1", classified, res)
    assert res["control"]["setpoint"]["source"] == "plan"
    assert res["control"]["setpoint"]["temp_c"] == 27.0
    assert res["control"]["limits"] == {"rh_min": 54.0, "rh_max": 60.0, "rh_source": "plan",
                                        "temp_dead": 1.0, "leaf_offset": -1.0,
                                        "leaf_source": "calibration"}
