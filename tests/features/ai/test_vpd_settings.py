"""Parsing a panel's card_options into VPD-control config + gain overrides (pure)."""

import pytest

from custom_components.sf.features.ai.control import GainOverride, VpdControlConfig
from custom_components.sf.features.ai.vpd_settings import gain_overrides, vpd_config


def test_defaults_when_empty():
    c = vpd_config({})
    assert c == VpdControlConfig()
    assert c.mode == "off"
    assert not c.enabled
    assert c.shadow is True
    assert c.allow is False
    assert vpd_config(None) == VpdControlConfig()


def test_prod_key_and_mode_enables():
    c = vpd_config({"ai_vpd_mode": "temp_priority"})
    assert c.mode == "temp_priority"
    assert c.enabled


def test_dev_prefix_fallback():
    assert vpd_config({"dev_ai_vpd_mode": "joint"}).mode == "joint"


def test_prod_empty_wins_over_dev():
    # card_opt: "ai_<name>" present (even empty) wins over "dev_ai_<name>".
    assert vpd_config({"ai_vpd_mode": "", "dev_ai_vpd_mode": "joint"}).mode == "off"


def test_invalid_mode_falls_back_to_off():
    assert vpd_config({"ai_vpd_mode": "banana"}).mode == "off"


def test_numeric_fields_parsed():
    c = vpd_config({
        "ai_vpd_target": "1.3",
        "ai_vpd_leaf_offset": 2.0,
        "ai_vpd_rh_min": 40,
        "ai_vpd_rh_max": 85,
        "ai_vpd_temp_target": "26",
    })
    assert c.target_vpd_kpa == pytest.approx(1.3)
    assert c.leaf_offset_c == pytest.approx(2.0)
    assert c.rh_min == 40.0
    assert c.rh_max == 85.0
    assert c.temp_target_c == pytest.approx(26.0)


def test_confidence_clamped_and_temp_target_optional():
    assert vpd_config({"ai_vpd_confidence": 5}).confidence_threshold == 1.0
    assert vpd_config({"ai_vpd_confidence": -1}).confidence_threshold == 0.0
    assert vpd_config({}).temp_target_c is None


def test_swapped_rh_bounds_tolerated_and_clamped():
    c = vpd_config({"ai_vpd_rh_min": 90, "ai_vpd_rh_max": 30})
    assert (c.rh_min, c.rh_max) == (30.0, 90.0)
    c2 = vpd_config({"ai_vpd_rh_min": -5, "ai_vpd_rh_max": 150})
    assert (c2.rh_min, c2.rh_max) == (0.0, 100.0)


def test_bool_fields():
    assert vpd_config({"ai_vpd_shadow": "false"}).shadow is False
    assert vpd_config({"ai_vpd_allow": "on"}).allow is True
    assert vpd_config({"ai_vpd_allow": True}).allow is True
    assert vpd_config({"ai_vpd_shadow": 0}).shadow is False


def test_gain_overrides_dict_form():
    g = gain_overrides({"ai_vpd_gains": {
        "hum:humidity": {"value": 0.02, "locked": True},
        "heater:temperature": {"value": 0.05},
    }})
    assert g[("hum", "humidity")] == GainOverride(0.02, True)
    assert g[("heater", "temperature")] == GainOverride(0.05, False)


def test_gain_overrides_json_string_form():
    g = gain_overrides({"dev_ai_vpd_gains": '{"dehum:humidity": {"value": -0.03, "locked": false}}'})
    assert g[("dehum", "humidity")] == GainOverride(-0.03, False)


def test_gain_overrides_skips_malformed():
    g = gain_overrides({"ai_vpd_gains": {
        "nocolon": {"value": 1.0},          # no device:metric split
        "hum:humidity": {"locked": True},    # missing value
        "x:y": {"value": "nan-ish"},         # unparseable value
        "ok:humidity": {"value": 0.01},
    }})
    assert list(g) == [("ok", "humidity")]


def test_gain_overrides_empty_and_bad_json():
    assert gain_overrides({}) == {}
    assert gain_overrides({"ai_vpd_gains": "not json"}) == {}
    assert gain_overrides({"ai_vpd_gains": 42}) == {}
