"""Per-panel VPD plan assembly (pure): roles -> devices, model rebuild, resolve + decide."""

import pytest

from custom_components.sf.features.ai.control import VpdControlConfig
from custom_components.sf.features.ai.controller import (
    devices_from_roles,
    model_from_summary,
    plan_panel,
    plan_summary,
)


def _models(humidity_gain=0.02, temp_gain=None, confidence=1.0):
    m = {"humidity": {"drift": 0.0, "gains": {"hum": humidity_gain}, "n": 1000, "r2": 0.5,
                      "confidence": confidence}}
    if temp_gain is not None:
        m["temperature"] = {"drift": 0.0, "gains": {"heater": temp_gain}, "n": 1000, "r2": 0.5,
                            "confidence": confidence}
    return m


def _cfg(**kw):
    base = {"mode": "temp_priority", "target_vpd_kpa": 1.3}
    base.update(kw)
    return VpdControlConfig(**base)


def test_devices_from_roles():
    devs = devices_from_roles({
        "hum": "humidifier", "deh": "dehumidifier", "ht": "heater", "ac": "cooler",
        "lamp": "light", "x": "whatever",
    })
    got = {d.key: (d.metric, d.direction) for d in devs}
    assert got == {
        "hum": ("humidity", 1),
        "deh": ("humidity", -1),
        "ht": ("temperature", 1),
        "ac": ("temperature", -1),
    }  # light + unknown skipped


def test_model_from_summary():
    m = model_from_summary("humidity", {"drift": 0.1, "gains": {"hum": 0.02}, "n": 7, "r2": 0.4,
                                        "confidence": 0.8})
    assert m.metric == "humidity"
    assert m.drift == pytest.approx(0.1)
    assert m.gains == {"hum": 0.02}
    assert m.n == 7
    assert m.confidence == pytest.approx(0.8)


def test_disabled_when_mode_off():
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devices_from_roles({"hum": "humidifier"}), config=_cfg(mode="off"))
    assert plan.enabled is False
    assert plan.decision is None


def test_missing_readings():
    plan = plan_panel(models=_models(), temp_display=None, rh_pct=50.0, temp_unit="C",
                      devices=devices_from_roles({"hum": "humidifier"}), config=_cfg())
    assert plan.enabled is True
    assert plan.decision is None
    assert any("missing" in n for n in plan.notes)


def test_temp_priority_resolves_and_commands_humidifier():
    devs = devices_from_roles({"hum": "humidifier"})
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=_cfg())
    assert plan.setpoint is not None
    assert plan.setpoint.rh_pct == pytest.approx(61.3, abs=0.3)
    assert plan.measured_vpd_kpa == pytest.approx(1.68, abs=0.02)  # svp(26)*(1-0.5)
    assert [c.key for c in plan.decision.commands] == ["hum"]
    assert plan.decision.dispatch is False  # shadow


def test_fahrenheit_reading_converted():
    devs = devices_from_roles({"hum": "humidifier"})
    c_plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                        devices=devs, config=_cfg())
    f_plan = plan_panel(models=_models(), temp_display=78.8, rh_pct=50.0, temp_unit="\u00b0F",
                        devices=devs, config=_cfg())
    assert f_plan.setpoint.rh_pct == pytest.approx(c_plan.setpoint.rh_pct, abs=1e-3)


def test_clamp_note_when_target_unreachable():
    devs = devices_from_roles({"hum": "humidifier"})
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=_cfg(rh_max=55.0))
    assert plan.setpoint.clamped is True
    assert any("not reachable" in n for n in plan.notes)


@pytest.mark.parametrize(("show", "at", "short"), [
    ("\u00b0F", "70.3\u00b0F", 1.8), ("\u00b0C", "21.3\u00b0C", 1.0), (None, "21.3\u00b0C", 1.0)])
def test_notes_follow_the_unit_of_home_assistant(show, at, short):
    """The plan is made in \u00b0C; its notes said "20.5C" and "1.0 short" to a \u00b0F user as well."""
    devs = devices_from_roles({"hum": "humidifier", "heater": "heater"})
    # The humidity is solved at the edge of the dead zone (21.8 - 0.5);
    # the heater gives 0.0002 x 100 x 15 min = 0.3 of the 1.3 degrees that are missing
    plan = plan_panel(models=_models(temp_gain=0.0002), temp_display=20.5, rh_pct=50.0, temp_unit="\u00b0C",
                      devices=devs, config=_cfg(rh_max=45.0, temp_target_c=21.8), show_unit=show)
    notes = [*plan.notes, *plan.decision.notes]
    assert any(f"not reachable at {at}; " in n for n in notes), notes
    unit = at[-2:]
    assert any(f"{short:.1f}{unit} short after 15 min" in n for n in notes), notes


def test_temperature_loop_commands_heater():
    devs = devices_from_roles({"hum": "humidifier", "heater": "heater"})
    plan = plan_panel(models=_models(temp_gain=0.05), temp_display=26.0, rh_pct=61.0,
                      temp_unit="C", devices=devs, config=_cfg(temp_target_c=28.0))
    keys = {c.key: c.metric for c in plan.decision.commands}
    assert keys.get("heater") == "temperature"


def test_dispatch_true_when_live_and_allowed():
    devs = devices_from_roles({"hum": "humidifier"})
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=_cfg(shadow=False, allow=True))
    assert plan.decision.dispatch is True


def test_plan_summary_shape():
    cfg = _cfg()
    devs = devices_from_roles({"hum": "humidifier"})
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=devs, config=cfg)
    s = plan_summary(plan, cfg)
    assert s["mode"] == "temp_priority"
    assert s["enabled"] is True
    assert s["shadow"] is True
    assert s["target_vpd"] == pytest.approx(1.3)
    assert s["measured_vpd"] == pytest.approx(1.68, abs=0.02)
    assert s["setpoint"]["rh"] == pytest.approx(61.3, abs=0.3)
    assert s["setpoint"]["clamped"] is False
    assert s["dispatch"] is False
    assert [c["key"] for c in s["commands"]] == ["hum"]
    import json
    json.dumps(s)  # must be JSON-serialisable for the sensor payload


def test_plan_summary_disabled():
    cfg = _cfg(mode="off")
    plan = plan_panel(models=_models(), temp_display=26.0, rh_pct=50.0, temp_unit="C",
                      devices=[], config=cfg)
    s = plan_summary(plan, cfg)
    assert s["mode"] == "off"
    assert s["enabled"] is False
    assert "setpoint" not in s
