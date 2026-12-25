"""Regression: the shadow controller must treat the snapshot temperature as wire °C.

encode_snapshot reads the device's cached value (wire °C) regardless of the HA display
unit. Passing the display unit (°F) made plan_panel convert a °C reading as if °F, giving
a bogus low measured VPD and a wrong setpoint temperature for Fahrenheit users.
"""
from __future__ import annotations

import json

from custom_components.sf.features.ai import passes as P
from custom_components.sf.features.ai import vpd

from .fakes import FakeView


def _dp1_env(temp_c: float, rh: float):
    # dp1 panel with temp/humidity sensors + a blower & heater (so it classifies/learns)
    return {("sensor", "temperature"): str(temp_c), ("sensor", "humidity"): str(rh),
            ("sensor", "blower_speed"): "40",
            ("binary_sensor", "heater_active"): "off", ("sensor", "heater_level"): "3"}


class _Hass:
    async def async_add_executor_job(self, fn, *args):
        return fn(*args)


async def test_measured_vpd_uses_celsius_for_a_fahrenheit_user():
    # HA display unit is °F, but the cached/snapshot temperature is wire °C (25 == 77°F).
    co = {"dp1": {"dev_ai_vpd_mode": "temp_priority", "dev_ai_vpd_target": "1.45",
                  "dev_ai_vpd_rh_min": "45", "dev_ai_vpd_rh_max": "55"}}
    view = FakeView({"dp1": _dp1_env(25.0, 62.0)}, card_options=co, unit="°F")
    from custom_components.sf.features.ai.store import AiStore
    store = AiStore(":memory:")
    published: list[dict] = []
    learner = P.Learner(_Hass(), view, store, [],
                        lambda mac, body: published.append(json.loads(body)))
    try:
        for _ in range(4):
            await learner.capture()
        res = await learner.learn_panel("dp1", "macdp1")
        ctrl = res["control"]
        expected = vpd.vpd_kpa(25.0, 62.0, 0.0)              # ~1.204 kPa
        assert abs(ctrl["measured_vpd"] - expected) < 0.01, \
            f"measured {ctrl['measured_vpd']} != air VPD {expected:.3f} (°C/°F mixup)"
        # setpoint temperature must be ~25°C (= 77°F), not the double-converted -3.9°C
        assert abs(ctrl["setpoint"]["temp_c"] - 25.0) < 0.5, ctrl["setpoint"]
    finally:
        store.close()
