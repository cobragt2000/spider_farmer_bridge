"""A plan light edit that changes nothing must not be sent.

While a grow plan runs, light config edits are written as the whole plan and the controller re-applies
it on every write (lights restart at their 11 % dimming minimum, a dark light flashes on). The mode
select reads "PPFD - Plan" during a plan, so an automation enforcing "Time Slot" re-sent it every
minute: 12 night-time flashes in ten days on a real DP1 in flower. An unchanged edit is now Unchanged.
"""
from __future__ import annotations

from custom_components.sf.core import commands as cm
from custom_components.sf.core import store as st

from . import fixtures as fx


def _apply(res: cm.BuildResult, cs: st.ConfigStore) -> None:
    assert isinstance(res, cm.Write), res
    for key, value in res.folds:
        cs.load(key, value, "getConfigFile")


def test_repeating_a_plan_light_edit_sends_nothing_the_second_time() -> None:
    cs = fx.loaded_store()
    first = cm.build_command("light", "mode", "Time Slot", fx.context(cs, plan_active=True))
    _apply(first, cs)                                        # the device now holds it
    again = cm.build_command("light", "mode", "Time Slot", fx.context(cs, plan_active=True))
    assert isinstance(again, cm.Unchanged), again


def test_repeating_a_schedule_edit_sends_nothing_the_second_time() -> None:
    cs = fx.loaded_store()
    _apply(cm.build_command("light", "schedule_start", "07:30", fx.context(cs, plan_active=True)), cs)
    again = cm.build_command("light", "schedule_start", "07:30", fx.context(cs, plan_active=True))
    assert isinstance(again, cm.Unchanged), again


def test_a_real_change_is_still_written_into_the_running_stage() -> None:
    cs = fx.loaded_store()
    _apply(cm.build_command("light", "schedule_start", "07:30", fx.context(cs, plan_active=True)), cs)
    res = cm.build_command("light", "schedule_start", "08:00", fx.context(cs, plan_active=True))
    assert isinstance(res, cm.Write) and res.params["keyPath"] == ["plan"]


def test_a_light_out_of_the_plan_that_was_switched_off_comes_on_again() -> None:
    """Brightness 50 % takes the light out of the plan. After a plain OFF the running stage still says
    "Manual, on, 50 %", so the same 50 % again was "unchanged" and the light stayed dark."""
    cs = fx.loaded_store()
    half = '{"state": "ON", "brightness": 50}'
    ctx = fx.context(cs, plan_active=True)
    first = cm.build_command("light", None, half, ctx)
    assert isinstance(first, cm.Write) and first.params["keyPath"] == ["plan"]
    _apply(first, cs)
    cs.load("device/light", {**cs.copy_of("device/light"), "modeType": 0, "mOnOff": 1, "mLevel": 50}, "getConfigFile")
    assert isinstance(cm.build_command("light", None, half, ctx), cm.Unchanged)     # nothing to do
    off = cm.build_command("light", None, "OFF", ctx)
    assert isinstance(off, cm.Write) and off.params["light"]["mOnOff"] == 0
    _apply(off, cs)
    on = cm.build_command("light", None, half, ctx)
    assert isinstance(on, cm.Write) and on.params["keyPath"] == ["device", "light"]
    assert (on.params["light"]["mOnOff"], on.params["light"]["mLevel"]) == (1, 50)
    _apply(on, cs)
    assert isinstance(cm.build_command("light", None, half, ctx), cm.Unchanged)
    # Switched off on the controller itself: the live frames made us doubt the block.
    cs.load("device/light", cs.copy_of("device/light"), "getConfigFile", cs.generation)
    cs.doubt("device/light")
    assert cm.build_command("light", None, half, ctx) == cm.Needs(("device/light",))
    cs.load("device/light", {**cs.copy_of("device/light"), "mOnOff": 0}, "getConfigField")
    assert isinstance(cm.build_command("light", None, half, ctx), cm.Write)


def test_manual_is_not_unchanged_while_the_light_runs_its_own_schedule() -> None:
    """Out of the plan (the stage says Manual) and put on Time Slot at the controller: Manual was
    "unchanged" and the light went on following its schedule."""
    cs = fx.loaded_store()
    ctx = fx.context(cs, plan_active=True)
    first = cm.build_command("light", "mode", "Manual", ctx)
    assert isinstance(first, cm.Write) and first.params["keyPath"] == ["plan"]
    _apply(first, cs)
    cs.load("device/light", {**cs.copy_of("device/light"), "modeType": 1}, "getConfigFile")
    again = cm.build_command("light", "mode", "Manual", ctx)
    assert isinstance(again, cm.Write) and again.params["keyPath"] == ["device", "light"]
    assert again.params["light"]["modeType"] == 0
    _apply(again, cs)
    assert isinstance(cm.build_command("light", "mode", "Manual", ctx), cm.Unchanged)


def test_without_a_plan_nothing_changes() -> None:
    res = cm.build_command("light", "mode", "Time Slot", fx.context(plan_active=False))
    assert isinstance(res, cm.Write)
