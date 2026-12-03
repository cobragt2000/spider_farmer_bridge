"""apply_plan_light must encode a self-consistent light block for every mode the card can send.

Regression for the plan-light corruption: the overview labels a plan light "PPFD - Plan", and if
that reached the plan builder it left modeType at 12 (PPFD) while disabling BOTH periods, so the
controller stored a PPFD light with no active period and the SF app showed an empty "no adaptor" box.
"""
from __future__ import annotations

from custom_components.sf.core.devices.plan import apply_plan_light

BASE = {
    "modeType": 12, "darkTemp": 28, "offTemp": 30,
    "timePeriod": [{"enabled": 0, "weekmask": 127}],                       # reduced, as a real stage has
    "ppfdPeriod": [{"enabled": 1, "weekmask": 127, "startTime": 72000, "endTime": 28800,
                    "brightness": 1100, "fadeTime": 1800}],
    "mOnOff": 0, "mLevel": 11, "ppfdMinBrightness": 11, "ppfdMaxBrightness": 78,
}
PPFD_EDIT = {"ppfd_start": "06:00", "ppfd_stop": "18:00", "ppfd_target": "600",
             "ppfd_fade": "30", "ppfd_min": "11", "ppfd_max": "80"}


def _enabled(block: dict, key: str) -> int:
    return block[key][0].get("enabled")


def test_ppfd_plan_label_encodes_as_a_valid_ppfd_block() -> None:
    out = apply_plan_light(BASE, {"mode": "PPFD - Plan", **PPFD_EDIT})
    assert out["modeType"] == 12
    assert _enabled(out, "ppfdPeriod") == 1          # never 0 for a PPFD light (the corruption)
    assert _enabled(out, "timePeriod") == 0
    # It is identical to sending the plain "PPFD" mode.
    plain = apply_plan_light(BASE, {"mode": "PPFD", **PPFD_EDIT})
    assert out["modeType"] == plain["modeType"]
    assert out["ppfdPeriod"] == plain["ppfdPeriod"]


def test_planting_plan_label_also_encodes_as_ppfd() -> None:
    out = apply_plan_light(BASE, {"mode": "Planting Plan", **PPFD_EDIT})
    assert out["modeType"] == 12 and _enabled(out, "ppfdPeriod") == 1


def test_time_slot_enables_only_the_time_period() -> None:
    out = apply_plan_light(BASE, {"mode": "Time Slot", "ts_start": "20:00", "ts_stop": "08:00",
                                  "ts_bri": "34", "ts_fade": "20"})
    assert out["modeType"] == 1
    assert _enabled(out, "timePeriod") == 1
    assert _enabled(out, "ppfdPeriod") == 0


def test_running_light_mode_change_enables_the_matching_period() -> None:
    # The real save & apply path: setPlanLights sets the live light to "PPFD - Plan" ->
    # edit_running_light on the running stage. A Manual light (ppfdPeriod disabled) must become a
    # VALID PPFD block -- never modeType 12 with no enabled period (the SF app "no adaptor" box).
    from custom_components.sf.core.api import TempUnit
    from custom_components.sf.core.devices.plan import edit_running_light

    stored = {"enabled": 1, "stage": [{"stageId": 100, "light1": {
        "modeType": 0,
        "timePeriod": [{"enabled": 0, "weekmask": 127, "startTime": 0, "endTime": 0,
                        "brightness": 0, "fadeTime": 0}],
        "ppfdPeriod": [{"enabled": 0, "weekmask": 127, "startTime": 21600, "endTime": 64800,
                        "brightness": 600, "fadeTime": 1800}],
        "ppfdMinBrightness": 11, "ppfdMaxBrightness": 80, "mOnOff": 1, "mLevel": 50}}]}
    plan = edit_running_light(stored, "light", "mode", "PPFD - Plan",
                             stage_id=100, unit=TempUnit.CELSIUS)
    block = plan["stage"][0]["light1"]
    assert block["modeType"] == 12
    assert block["ppfdPeriod"][0]["enabled"] == 1
    assert block["timePeriod"][0]["enabled"] == 0


# ── #4: opt a light out of the running plan, keeping its PPFD settings ──────────

_PPFD_LIGHT = {
    "modeType": 12,
    "timePeriod": [{"enabled": 0, "weekmask": 127}],
    "ppfdPeriod": [{"enabled": 1, "weekmask": 127, "startTime": 21600, "endTime": 64800,
                    "brightness": 600, "fadeTime": 1800}],
    "ppfdMinBrightness": 11, "ppfdMaxBrightness": 80, "mOnOff": 1, "mLevel": 50,
}


def test_release_running_light_sets_manual_and_keeps_the_ppfd_settings() -> None:
    from custom_components.sf.core.devices.plan import release_running_light
    stored = {"enabled": 1, "stage": [{"stageId": 100, "light2": dict(_PPFD_LIGHT)}]}
    plan = release_running_light(stored, "light2", stage_id=100, level=42, on=True)
    block = plan["stage"][0]["light2"]
    assert block["modeType"] == 0                       # Manual
    assert block["mLevel"] == 42 and block["mOnOff"] == 1
    assert block["ppfdPeriod"][0]["enabled"] == 0       # disabled...
    assert block["ppfdPeriod"][0]["startTime"] == 21600  # ...but PPFD settings preserved (not destroyed)
    assert block["ppfdPeriod"][0]["brightness"] == 600
    assert plan["enabled"] == 1                          # the plan itself stays enabled
    # the other light / stage structure is untouched
    assert "light1" not in block


def test_release_running_light_is_a_noop_without_a_block_or_plan() -> None:
    from custom_components.sf.core.devices.plan import release_running_light
    assert release_running_light({"enabled": 1, "stage": [{"stageId": 100}]},
                                 "light2", stage_id=100) is None
    assert release_running_light({"enabled": 1, "stage": []}, "light", stage_id=100) is None
