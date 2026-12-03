"""Per-panel adaptive-climate opt-in (contract:config:ai_panels).

An empty / unset allow-list captures and learns every qualifying controller, exactly like the
baseline; a non-empty list restricts capture, learning and the learnable-panel default to those
slots. The gate is ``Learner._selected`` applied in capture(), learn_all() and learnable_panels().
"""
from __future__ import annotations

import types

from custom_components.sf.features.ai.passes import Learner
from custom_components.sf.features.ai.store import AiStore
from custom_components.sf.runtime import SfRuntime

from .fakes import FakeView, dp1


class _Hass:
    async def async_add_executor_job(self, fn, *args):
        return fn(*args)


def _two_panel_view() -> types.SimpleNamespace:
    return types.SimpleNamespace(refresh=lambda: None,
                                 slots=lambda: {"macdp1": "dp1", "macdp2": "dp2"})


async def test_learn_all_empty_list_learns_every_controller(monkeypatch):
    learned: list[str] = []

    async def fake_panel(slot, mac, days, zone=None):
        learned.append(slot)

    learner = Learner(None, _two_panel_view(), None, [], lambda *_: None)
    monkeypatch.setattr(learner, "learn_panel", fake_panel)
    await learner.learn_all()
    assert learned == ["dp1", "dp2"]                      # baseline: all


async def test_learn_all_allow_list_restricts_to_chosen_slots(monkeypatch):
    learned: list[str] = []

    async def fake_panel(slot, mac, days, zone=None):
        learned.append(slot)

    learner = Learner(None, _two_panel_view(), None, [], lambda *_: None, ["dp1"])
    monkeypatch.setattr(learner, "learn_panel", fake_panel)
    await learner.learn_all()
    assert learned == ["dp1"]                             # dp2 opted out


def test_learnable_panels_respects_the_opt_in():
    view = FakeView({"dp1": dp1(), "dp2": dp1()})
    assert Learner(None, view, None, [], lambda *_: None
                   ).learnable_panels(["dp1", "dp2"]) == ["dp1", "dp2"]
    assert Learner(None, view, None, [], lambda *_: None, ["dp1"]
                   ).learnable_panels(["dp1", "dp2"]) == ["dp1"]


async def test_capture_only_stores_opted_in_panels():
    view = FakeView({"dp1": dp1(), "dp2": dp1()})
    store = AiStore(":memory:")
    try:
        learner = Learner(_Hass(), view, store, [], lambda *_: None, ["dp1"])
        await learner.capture()
        assert store.stats("dp1")["samples"] > 0
        assert store.stats("dp2")["samples"] == 0         # dp2 never captured
    finally:
        store.close()


def test_ai_panels_setting():
    assert SfRuntime.ai_panels({"ai_learn": True}) == []                       # unset = all
    assert SfRuntime.ai_panels({"ai_learn": True, "ai_panels": ["dp1", "dp2"]}) == ["dp1", "dp2"]
    assert SfRuntime.ai_panels({"ai_panels": ["dp1"]}) == []                   # AI off = no list
