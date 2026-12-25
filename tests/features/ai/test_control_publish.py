"""Regression: a VPD control change must republish the ai_confidence sensor.

The control block is otherwise volatile (so tick telemetry doesn't churn the sensor),
but enabling/disabling it or changing what it would dispatch has to force a republish —
otherwise the card's Live state never appears after the user turns VPD on. See
dedupe_body / control_signature in passes.py.
"""
from __future__ import annotations

import json

from custom_components.sf.features.ai.passes import (
    Learner,
    control_signature,
    dedupe_body,
)
from custom_components.sf.features.ai.store import AiStore

from .fakes import FakeView, dp1

VPD_ON = {"dev_ai_vpd_mode": "temp_priority", "dev_ai_vpd_target": "1.2",
          "dev_ai_vpd_temp_target": "24"}


class _Hass:
    async def async_add_executor_job(self, fn, *args):
        return fn(*args)


async def _seed(learner):
    for _ in range(6):
        await learner.capture()


async def test_enabling_vpd_midrun_republishes_control():
    co = {"dp1": {}}  # vpd off
    view = FakeView({"dp1": dp1()}, card_options=co, unit="°F")
    store = AiStore(":memory:")
    published: list[dict] = []
    try:
        learner = Learner(_Hass(), view, store, [],
                          lambda mac, body: published.append(json.loads(body)))
        await _seed(learner)

        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 2       # the first pass: models at once, then with the heat model
        assert "control" not in published[-1]

        co["dp1"] = dict(VPD_ON)                       # user enables VPD
        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 3, "enabling VPD did not republish the sensor"
        assert published[-1]["control"]["enabled"] is True
    finally:
        store.close()


async def test_stable_control_does_not_churn():
    co = {"dp1": dict(VPD_ON)}
    view = FakeView({"dp1": dp1()}, card_options=co, unit="°F")
    store = AiStore(":memory:")
    published: list[dict] = []
    try:
        learner = Learner(_Hass(), view, store, [],
                          lambda mac, body: published.append(json.loads(body)))
        await _seed(learner)

        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 2 and "control" in published[-1]

        # a changed live reading (measured_vpd moves) must NOT republish within the
        # counter-refresh window while the decision signature is unchanged
        view.panels["dp1"][("sensor", "humidity")] = "58"
        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 2, "live telemetry churned the sensor"
    finally:
        store.close()


async def test_disabling_vpd_republishes():
    co = {"dp1": dict(VPD_ON)}
    view = FakeView({"dp1": dp1()}, card_options=co, unit="°F")
    store = AiStore(":memory:")
    published: list[dict] = []
    try:
        learner = Learner(_Hass(), view, store, [],
                          lambda mac, body: published.append(json.loads(body)))
        await _seed(learner)

        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 2 and "control" in published[-1]

        co["dp1"] = {}                                 # user turns VPD off
        await learner.learn_panel("dp1", "macdp1", learner.days, None)
        assert len(published) == 3, "disabling VPD did not republish"
        assert "control" not in published[-1]
    finally:
        store.close()


def test_control_signature_ignores_live_fields():
    base = {"mode": "temp_priority", "enabled": True, "shadow": True, "allow": False,
            "target_vpd": 1.2, "leaf_offset": 0.0, "dispatch": False, "commands": [],
            "measured_vpd": 0.9, "setpoint": {"rh": 60, "temp_c": 24.0},
            "notes": ["anything"]}
    live_moved = {**base, "measured_vpd": 1.1,
                  "setpoint": {"rh": 55, "temp_c": 25.3}, "notes": ["other"]}
    assert control_signature(base) == control_signature(live_moved)

    enabled_off = {**base, "enabled": False, "mode": "off"}
    assert control_signature(base) != control_signature(enabled_off)


def test_dedupe_body_reacts_to_control_only_change():
    res_off = {"confidence": 0.1, "models": {}}
    res_on = {"confidence": 0.1, "models": {},
              "control": {"mode": "temp_priority", "enabled": True, "shadow": True,
                          "allow": False, "target_vpd": 1.2, "leaf_offset": 0.0,
                          "dispatch": False, "commands": [], "measured_vpd": 0.9}}
    assert dedupe_body(res_off) != dedupe_body(res_on)
    # a live-only move keeps the body identical (no churn)
    res_on2 = {**res_on, "control": {**res_on["control"], "measured_vpd": 1.4}}
    assert dedupe_body(res_on) == dedupe_body(res_on2)
