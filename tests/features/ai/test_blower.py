"""Ambient-coupled blower lever: its metric and sign come from the learned vent gains +
the live intake reading (not a fixed role), it is one actuator assigned to the most urgent
metric, it honours the 25% hardware floor, and every command reads in its device's own units."""

from custom_components.sf.features.ai.control import (
    DeviceSpec,
    MetricTarget,
    VpdControlConfig,
    _apply_floor,
    decide,
    native_output,
)
from custom_components.sf.features.ai.controller import (
    ambient_levers,
    devices_from_roles,
    model_from_summary,
    plan_panel,
    plan_summary,
)
from custom_components.sf.features.ai.model import MetricModel

BLOWER = DeviceSpec(key="blower", metric="", direction=0, ambient=True, effort="speed", floor=25.0)


def _tmodel(gains=None, vent=None, confidence=1.0, drift=0.0):
    return MetricModel("temperature", drift, gains or {}, 1000, 0.5, confidence, vent=vent or {})


def _hmodel(gains=None, vent=None, confidence=1.0, drift=0.0):
    return MetricModel("humidity", drift, gains or {}, 1000, 0.5, confidence, vent=vent or {})


def _cfg(**kw):
    base = {"mode": "temp_priority", "target_vpd_kpa": 1.3}
    base.update(kw)
    return VpdControlConfig(**base)


def test_blower_direction_follows_the_lung_room_gradient():
    # learned: no plain gain, only a ventilation coupling to the intake gradient
    model = _tmodel(gains={"blower": 0.0}, vent={"blower": 0.0005})
    # cool lung room (20 < tent 30): running the blower LOWERS tent temp -> usable to cool
    cool = MetricTarget("temperature", 30.0, 28.0, model, deadband=0.5, horizon_min=15.0,
                        ambient_value=20.0)
    d = decide(targets=[cool], devices=[BLOWER])
    assert [c.key for c in d.commands] == ["blower"]
    assert d.commands[0].metric == "temperature"
    assert d.commands[0].output_pct >= 25.0                 # honours the hardware floor
    # hot lung room (40 > tent 30): the blower would RAISE temp, so it cannot be used to cool
    hot = MetricTarget("temperature", 30.0, 28.0, model, deadband=0.5, horizon_min=15.0,
                       ambient_value=40.0)
    assert decide(targets=[hot], devices=[BLOWER]).commands == ()


def test_blower_is_one_output_for_the_most_urgent_metric():
    tmodel = _tmodel(gains={"blower": 0.0}, vent={"blower": 0.0005})
    hmodel = _hmodel(gains={"blower": 0.0}, vent={"blower": 0.001})
    # temperature mildly out (2 deadbands), humidity badly out (5 deadbands)
    temp = MetricTarget("temperature", 30.0, 29.0, tmodel, deadband=0.5, horizon_min=15.0,
                        lo=29.5, hi=30.5, ambient_value=20.0)
    hum = MetricTarget("humidity", 70.0, 60.0, hmodel, deadband=2.0, horizon_min=15.0,
                       ambient_value=40.0)
    d = decide(targets=[temp, hum], devices=[BLOWER])
    # a single blower output, given to humidity (the more out-of-band metric)
    assert [(c.key, c.metric) for c in d.commands] == [("blower", "humidity")]
    assert sum(c.key == "blower" for c in d.commands) == 1
    # its coupled pull on temperature is reported, not silently applied
    assert any("pre-trigger" in n and "temperature" in n for n in d.notes)


def test_blower_output_is_off_or_above_the_floor_never_between():
    assert _apply_floor(0.0, 25.0) == 0.0
    assert _apply_floor(5.0, 25.0) == 0.0        # below half the floor -> off
    assert _apply_floor(20.0, 25.0) == 25.0      # snapped up to the floor
    assert _apply_floor(40.0, 25.0) == 40.0      # already above the floor
    assert _apply_floor(10.0, 0.0) == 10.0       # no floor -> untouched


def test_native_output_speaks_each_device_language():
    gear4 = DeviceSpec("h", "humidity", 1, effort="gear", levels=4)
    gear10 = DeviceSpec("t", "temperature", 1, effort="gear", levels=10)
    enum = DeviceSpec("d", "humidity", -1, effort="enum", states=(("low", 50.0), ("high", 100.0)))
    speed = DeviceSpec("b", "", 0, ambient=True, effort="speed")
    switch = DeviceSpec("o", "humidity", 1, effort="switch")
    assert native_output(gear4, 50.0) == "level 2/4"
    assert native_output(gear10, 90.0) == "level 9/10"
    assert native_output(enum, 100.0) == "high"
    assert native_output(enum, 60.0) == "low"
    assert native_output(enum, 10.0) == "off"            # near zero -> off, not a native state
    assert native_output(speed, 40.0) == "40%"
    assert native_output(speed, 0.0) == "off"
    assert native_output(switch, 80.0) == "on"
    assert native_output(switch, 0.0) == "off"


def test_model_from_summary_rebuilds_the_vent_coupling():
    m = model_from_summary("temperature", {"drift": 0.0, "gains": {"blower": 0.01},
                                           "vent": {"blower": 0.002}, "n": 5, "r2": 0.4,
                                           "confidence": 0.9})
    assert m.vent == {"blower": 0.002}


def test_plan_panel_renders_a_gear_level_and_summarises_it():
    specs = {"hum": {"effort": "gear", "max": 4}}
    models = {"humidity": {"drift": 0.0, "gains": {"hum": 0.02}, "n": 1000, "r2": 0.5,
                           "confidence": 1.0}}
    devs = devices_from_roles({"hum": "humidifier"}, specs=specs)
    plan = plan_panel(models=models, temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=_cfg())
    cmd = plan.decision.commands[0]
    assert cmd.key == "hum"
    assert cmd.display.startswith("level") and cmd.display.endswith("/4")
    s = plan_summary(plan, _cfg())
    assert s["commands"][0]["display"] == cmd.display


def test_plan_panel_drives_the_blower_from_gains_plus_ambient():
    models = {"temperature": {"drift": 0.0, "gains": {"blower": 0.0},
                              "vent": {"blower": 0.0005}, "n": 1000, "r2": 0.5,
                              "confidence": 1.0}}
    devs = ambient_levers(["blower"], specs={"blower": {"effort": "speed"}})
    plan = plan_panel(models=models, temp_display=30.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=_cfg(temp_target_c=28.0), ambient={"temperature": 20.0})
    cmds = plan.decision.commands
    assert [c.key for c in cmds] == ["blower"]
    assert cmds[0].metric == "temperature"
    assert cmds[0].output_pct >= 25.0
