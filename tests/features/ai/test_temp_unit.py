"""Temperature lever is unit-consistent: the heater/cooler/blower recommended output is the
same for the same physical conditions whether the user's display unit is Celsius or Fahrenheit.

The published temperature model is in the display unit; the shadow controller reasons in Celsius,
so a Fahrenheit model is scaled back to per-Celsius (models_in_celsius) before decide inverts it.
"""
import pytest

from custom_components.sf.features.ai.control import VpdControlConfig
from custom_components.sf.features.ai.controller import (
    devices_from_roles,
    models_in_celsius,
    plan_panel,
)


def _models(heater_gain, drift=0.0):
    return {"temperature": {"drift": drift, "gains": {"ht": heater_gain}, "n": 1000, "r2": 0.5,
                            "confidence": 1.0}}


def test_models_in_celsius_scales_only_temperature_for_fahrenheit():
    m = {"temperature": {"drift": 0.9, "gains": {"ht": 0.09}, "vent": {"blower": 0.002}},
         "humidity": {"drift": 1.0, "gains": {"h": 0.02}}}
    out = models_in_celsius(m, "°F")
    assert out["temperature"]["gains"]["ht"] == pytest.approx(0.05)     # 0.09 °F -> 0.05 °C
    assert out["temperature"]["drift"] == pytest.approx(0.5)            # 0.9 °F  -> 0.5 °C
    assert out["temperature"]["vent"] == {"blower": 0.002}             # dTemp/dTemp: invariant
    assert out["humidity"] == m["humidity"]                            # percent: untouched
    # a Celsius user's model is passed through unchanged
    assert models_in_celsius(m, "°C")["temperature"]["gains"]["ht"] == pytest.approx(0.09)
    # the published dict is not mutated
    assert m["temperature"]["gains"]["ht"] == 0.09


def test_temp_lever_output_matches_across_celsius_and_fahrenheit():
    cfg = VpdControlConfig(mode="temp_priority", target_vpd_kpa=1.3, temp_target_c=26.0)
    devs = devices_from_roles({"ht": "heater"})
    # the snapshot reading and the temp target are always wire °C (20 °C now, hold 26 °C)
    # Celsius user: published gain is already per-°C (0.05 °C/min per %)
    pc = plan_panel(models=models_in_celsius(_models(0.05), "°C"),
                    temp_display=20.0, rh_pct=50.0, temp_unit="°C", devices=devs, config=cfg)
    # Fahrenheit user: SAME physical heater, published gain is per-°F (0.05 * 9/5 = 0.09)
    pf = plan_panel(models=models_in_celsius(_models(0.09), "°F"),
                    temp_display=20.0, rh_pct=50.0, temp_unit="°C", devices=devs, config=cfg)
    oc = next(c.output_pct for c in pc.decision.commands if c.key == "ht")
    of = next(c.output_pct for c in pf.decision.commands if c.key == "ht")
    assert oc == pytest.approx(of)                 # same conditions -> same recommended output
    # (6 °C error over 15 min) / 0.05 = 8 %; a mis-scaled °F model would give ~4.44 %
    assert oc == pytest.approx(8.0, abs=0.05)


def test_fahrenheit_model_would_be_mis_scaled_without_the_conversion():
    # guard: feeding the raw display-unit (°F) gain straight in (no models_in_celsius) mis-scales
    cfg = VpdControlConfig(mode="temp_priority", target_vpd_kpa=1.3, temp_target_c=26.0)
    devs = devices_from_roles({"ht": "heater"})
    wrong = plan_panel(models=_models(0.09),      # °F gain used as if per-°C -> wrong
                       temp_display=20.0, rh_pct=50.0, temp_unit="°C", devices=devs, config=cfg)
    ow = next(c.output_pct for c in wrong.decision.commands if c.key == "ht")
    assert ow == pytest.approx(4.44, abs=0.05)    # the 9/5 mis-scaling the fix removes
