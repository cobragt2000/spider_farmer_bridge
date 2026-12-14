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


def test_without_a_plan_nothing_changes() -> None:
    res = cm.build_command("light", "mode", "Time Slot", fx.context(plan_active=False))
    assert isinstance(res, cm.Write)
