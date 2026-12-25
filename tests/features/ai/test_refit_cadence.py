"""Per-learn-level refit cadence: the "I want it now" level refits every ~5 min, every other
level stays hourly; learn_all gates each panel on its own cadence (force bypasses), and the
published refit_s reflects the active cadence."""

import json
import time

from custom_components.sf.features.ai.passes import FAST_REFIT_S, REFIT_S, Learner
from custom_components.sf.features.ai.store import AiStore

from .fakes import FakeView, dp1


class _Hass:
    async def async_add_executor_job(self, fn, *args):
        return fn(*args)


def _learner(opts):
    view = FakeView({"dp1": dp1()}, card_options={"dp1": opts})
    store = AiStore(":memory:")
    learner = Learner(_Hass(), view, store, [], lambda mac, body: None)
    return learner, store


async def _seed(learner):
    for _ in range(6):
        await learner.capture()


def test_panel_refit_s_now_is_fast():
    learner, store = _learner({"dev_ai_learn_level": "now"})
    try:
        assert learner._panel_refit_s("dp1") == FAST_REFIT_S
    finally:
        store.close()


def test_panel_refit_s_default_and_slow_are_hourly():
    for opts in ({}, {"dev_ai_learn_level": "slow"}, {"dev_ai_learn_level": "medium"}):
        learner, store = _learner(opts)
        try:
            assert learner._panel_refit_s("dp1") == REFIT_S
        finally:
            store.close()


async def test_learn_all_skips_a_panel_not_yet_due():
    learner, store = _learner({})                       # hourly
    published: list[int] = []
    learner._publish_raw = lambda mac, body: published.append(1)
    try:
        await _seed(learner)
        learner._refit_mono["dp1"] = time.monotonic()   # just refit -> not due for an hour
        await learner.learn_all()
        assert published == []
    finally:
        store.close()


async def test_learn_all_refits_a_now_panel_at_the_fast_cadence():
    learner, store = _learner({"dev_ai_learn_level": "now"})
    published: list[int] = []
    learner._publish_raw = lambda mac, body: published.append(1)
    try:
        await _seed(learner)
        learner._refit_mono["dp1"] = time.monotonic() - FAST_REFIT_S - 1   # due (>5 min ago)
        await learner.learn_all()
        assert published
    finally:
        store.close()


async def test_learn_all_force_bypasses_the_gate():
    learner, store = _learner({})                       # hourly, just refit
    published: list[int] = []
    learner._publish_raw = lambda mac, body: published.append(1)
    try:
        await _seed(learner)
        learner._refit_mono["dp1"] = time.monotonic()
        await learner.learn_all(force=True)
        assert published                                # a forced pass refits regardless
    finally:
        store.close()


async def test_published_refit_s_reflects_the_level():
    for opts, expected in (({"dev_ai_learn_level": "now"}, FAST_REFIT_S), ({}, REFIT_S)):
        learner, store = _learner(opts)
        published: list[dict] = []
        learner._publish_raw = lambda mac, body, _p=published: _p.append(json.loads(body))
        try:
            await _seed(learner)
            await learner.learn_panel("dp1", "macdp1")
            assert published[-1]["refit_s"] == expected
        finally:
            store.close()
