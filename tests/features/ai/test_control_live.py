"""Real-time observe-only shadow plan: control_live recomputes each VPD-enabled panel's plan
from the latest model + CURRENT live readings and republishes between refits, without re-fitting
the model; it writes only when the live plan actually changed; it lists the VPD error."""

import json

from custom_components.sf.features.ai.passes import Learner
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


def _make(co):
    view = FakeView({"dp1": dp1()}, card_options=co)
    store = AiStore(":memory:")
    published: list[dict] = []
    learner = Learner(_Hass(), view, store, [],
                      lambda mac, body: published.append(json.loads(body)))
    return learner, view, store, published


async def test_control_live_follows_live_readings_without_a_refit():
    learner, view, store, published = _make({"dp1": dict(VPD_ON)})
    try:
        await _seed(learner)
        await learner.learn_panel("dp1", "macdp1")
        assert "control" in published[-1]
        base_models = published[-1]["models"]
        base_vpd = published[-1]["control"]["measured_vpd"]
        n0 = len(published)

        # a new live humidity reading arrives between refits
        view.panels["dp1"][("sensor", "humidity")] = "72"
        await learner.control_live()

        assert len(published) == n0 + 1, "live refresh did not republish"
        ctrl = published[-1]["control"]
        assert ctrl["measured_vpd"] != base_vpd            # tracks the new reading
        assert published[-1]["models"] == base_models      # the model was NOT refit
        # VPD error is listed (no dedicated sensor), consistent with measured - target
        assert ctrl["vpd_error"] == round(ctrl["measured_vpd"] - 1.2, 3)
    finally:
        store.close()


async def test_control_live_is_silent_when_nothing_moved():
    learner, view, store, published = _make({"dp1": dict(VPD_ON)})
    try:
        await _seed(learner)
        await learner.learn_panel("dp1", "macdp1")
        n0 = len(published)
        await learner.control_live()                       # identical readings
        assert len(published) == n0, "a static live tick churned the sensor"
    finally:
        store.close()


async def test_control_live_skips_when_vpd_off():
    learner, view, store, published = _make({"dp1": {}})   # VPD disabled
    try:
        await _seed(learner)
        await learner.learn_panel("dp1", "macdp1")
        n0 = len(published)
        view.panels["dp1"][("sensor", "humidity")] = "72"
        await learner.control_live()
        assert len(published) == n0                        # no control, nothing to refresh
    finally:
        store.close()


async def test_control_live_noop_before_the_first_refit():
    learner, view, store, published = _make({"dp1": dict(VPD_ON)})
    try:
        await _seed(learner)
        await learner.control_live()                       # no learn pass yet -> no cached model
        assert published == []
    finally:
        store.close()
