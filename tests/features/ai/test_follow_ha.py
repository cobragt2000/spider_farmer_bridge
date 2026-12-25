"""The panel's own settings all the way: hub values -> HubView -> learner -> the AI sensor's attributes."""

import json

import pytest

pytest.importorskip("homeassistant")

from custom_components.sf.core.api import TempUnit
from custom_components.sf.features.ai import passes as P
from custom_components.sf.features.ai.source import HubView
from custom_components.sf.features.ai.targets import Follow
from custom_components.sf.ha.platforms.sensor import SfAiSensor

from .test_feature_ha import MAC, _runtime, config_dir  # noqa: F401

SETTINGS = {"is_day_env_target": "ON", "env_temp_day": "77", "env_temp_night": "68",
            "env_temp_deadband": "2", "env_humi_day": "57", "env_humi_night": "50",
            "env_humi_deadband": "3", "leaf_offset": "1.8", "leaf_offset_night": "0.0"}


@pytest.mark.parametrize(("unit", "temp"), [(TempUnit.FAHRENHEIT, "77"), (TempUnit.CELSIUS, "25")])
async def test_settings_reach_the_sensor_in_either_unit(hass, config_dir, unit, temp):  # noqa: F811
    rt = _runtime(hass, {"ai_learn": True, "card_options": {MAC: {
        "dev_ai_vpd_mode": "temp_priority", "dev_ai_vpd_rh_min": "50", "dev_ai_vpd_rh_max": "60"}}})
    rt.unit = unit
    rt.adapter.values.update({(MAC, k): v for k, v in {**SETTINGS, "env_temp_day": temp}.items()})
    bodies: list[str] = []
    learner = P.Learner(hass, HubView(hass, rt), None, [], lambda _mac, body: bodies.append(body))
    learner._last_res["dp1"] = {"confidence": 5.0, "models": {}}
    await learner.control_live()
    sensor = SfAiSensor.__new__(SfAiSensor)
    sensor._attr_extra_state_attributes = {}
    sensor._handle("ai_confidence", bodies[-1])
    control = sensor._attr_extra_state_attributes["control"]
    assert control["setpoint"]["temp_c"] == pytest.approx(25.0)
    assert control["setpoint"]["source"] == "environment"
    limits = control["limits"]
    assert (limits["rh_min"], limits["rh_max"], limits["rh_source"]) == (54.0, 60.0, "environment")
    k = 1.8 if unit is TempUnit.FAHRENHEIT else 1.0
    assert limits["temp_dead"] == pytest.approx(2 / k, abs=0.01)
    assert limits["leaf_offset"] == pytest.approx(-1.8 / k)
    assert json.loads(bodies[-1])["control"]["limits"]["leaf_source"] == "calibration"


async def test_an_unknown_panel_follows_nothing(hass, config_dir):  # noqa: F811
    rt = _runtime(hass, {"ai_learn": True})
    rt.unit = TempUnit.FAHRENHEIT
    view = HubView(hass, rt)
    assert view.follow("dp9") == Follow() == view.follow("dp1")
