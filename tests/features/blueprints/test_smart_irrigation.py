"""Behaviour of the bundled "Spider Farmer - Smart Irrigation" automation blueprint.

Each test builds an automation from the blueprint file in this repo and drives it with plain
states and a frozen clock. The pumps are input_booleans (the blueprint accepts them), so every
switch-on / switch-off is visible as a state change. Notifications are observed through the
blueprint's "Extra actions" slot (an event carrying irr_event / irr_title / irr_message).

Covered here: the stuck-pump guard, the light-schedule window for long photoperiods and 24/0,
the mode-aware (Time Slot / PPFD) schedule, the last probe check before the first pulse, and the
switch-off that is repeated until the pump says it is off (refused after a start, lost with the link).
The pump of those last tests is an outlet of a small simulated strip.
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import shutil
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from homeassistant.components import automation
from homeassistant.components.automation.helpers import async_get_blueprints
from homeassistant.core import CoreState, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from homeassistant.util.yaml import load_yaml

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed
except ImportError:  # older cores: community plugin
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        MockConfigEntry,
        async_fire_time_changed,
    )

from custom_components.sf.features.blueprints import install as bi
from custom_components.sf.features.blueprints.shipped import (
    SHIPPED_IRRIGATION,
    SHIPPED_IRRIGATION_SHA256,
    SHIPPED_SHA256,
)

ROOT = Path(__file__).resolve().parents[3]
BLUEPRINT = ROOT / "custom_components" / "sf" / "blueprints" / "smart_irrigation.yaml"
BP_PATH = "spider_farmer/smart_irrigation.yaml"
AUTOMATION = "automation.irr"
PROBE = "sensor.soil"
PUMP = "input_boolean.pump"
RECIRC = "input_boolean.recirc"
L_START, L_STOP = "text.l1_schedule_start", "text.l1_schedule_stop"
P_START, P_STOP = "text.l1_ppfd_start", "text.l1_ppfd_stop"
L_MODE = "select.l1_mode"



@pytest.fixture
def expected_lingering_timers() -> bool:
    """The blueprint's time_pattern triggers (5-min check, 1-min stuck-pump guard) keep a
    timer scheduled until the automation is removed; that is expected here."""
    return True


EXTRA = [{"event": "irr_note", "event_data": {"e": "{{ irr_event }}", "t": "{{ irr_title }}",
                                             "m": "{{ irr_message }}"}}]


def _d(minutes: float = 0, seconds: float = 0) -> dict:
    return {"hours": 0, "minutes": minutes, "seconds": seconds}


# Short times so each test runs in a few simulated minutes.
BASE = {
    "moisture_sensor": PROBE,
    "pump": PUMP,
    "start_below": 35,
    "target": 50,
    "confirm_for": _d(2),
    "spike_tolerance": _d(1),
    "pulse_seconds": 30,
    "soak_time": _d(2),
    "max_pulses": 3,
    "cooldown": _d(30),
    "notify_on": ["start", "done", "problem"],
    "enable_persistent": False,
    "extra_actions": EXTRA,
}


class Rec:
    """Pump switch-ons / switch-offs and notifications, with the simulated minute."""

    def __init__(self, hass) -> None:
        self.t0 = dt_util.utcnow()
        self.pump: list[tuple[float, str]] = []
        self.notes: list[tuple[float, str, str, str]] = []
        hass.bus.async_listen("state_changed", self._state)
        hass.bus.async_listen("irr_note", self._note)

    def _m(self) -> float:
        return round((dt_util.utcnow() - self.t0).total_seconds() / 60, 2)

    @callback
    def _state(self, ev) -> None:
        if ev.data["entity_id"] == PUMP and ev.data.get("new_state") is not None:
            old = ev.data.get("old_state")
            if old is None or old.state != ev.data["new_state"].state:
                self.pump.append((self._m(), ev.data["new_state"].state))

    @callback
    def _note(self, ev) -> None:
        self.notes.append((self._m(), ev.data["e"], ev.data["t"], ev.data["m"]))

    def ons(self) -> list[float]:
        return [m for m, s in self.pump if s == "on"]

    def events(self) -> list[str]:
        return [n[1] for n in self.notes]


async def _install_blueprint(hass) -> None:
    dst = hass.config.path("blueprints", "automation", "spider_farmer", "smart_irrigation.yaml")

    def _copy():
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy(BLUEPRINT, dst)

    await hass.async_add_executor_job(_copy)


async def _spin(hass, n: int = 60) -> None:
    for _ in range(n):
        await asyncio.sleep(0)


async def _tick(hass, freezer, seconds: float) -> None:
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(hass, dt_util.utcnow())
    await _spin(hass)


async def _run(hass, freezer, minutes: float, step: float = 10) -> None:
    for _ in range(int(minutes * 60 / step)):
        await _tick(hass, freezer, step)


async def _set(hass, entity_id: str, state: str, attrs: dict | None = None) -> None:
    hass.states.async_set(entity_id, state, attrs, force_update=True)
    await _spin(hass)


async def _setup(hass, freezer, inputs: dict, states: dict | None = None,
                 at: str = "2026-12-03 12:00:00", strip: dict | None = None) -> Rec:
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to(datetime.fromisoformat(at).replace(tzinfo=dt_util.UTC))
    await _install_blueprint(hass)
    assert await async_setup_component(hass, "homeassistant", {})
    assert await async_setup_component(hass, "input_boolean", {"input_boolean": {
        "pump": {"name": "Pump"}, "recirc": {"name": "Recirc"}}})
    for eid, st in {PROBE: "60", **(states or {})}.items():
        hass.states.async_set(eid, st)
    rec = Rec(hass)
    if strip is not None:                                    # the pump is an outlet of a Strip
        rec.strip = Strip(hass, **strip)
        inputs = {"pump": STRIP, **inputs}
    cfg = {"id": "irr", "alias": "irr",
           "use_blueprint": {"path": BP_PATH, "input": {**BASE, **inputs}}}
    assert await async_setup_component(hass, automation.DOMAIN, {automation.DOMAIN: cfg})
    await hass.async_block_till_done()
    return rec


async def _dry(hass, freezer, rec: Rec, minutes: float, value: str = "30") -> None:
    """The probe drops below the start level and keeps reporting it every 10 s."""
    for _ in range(int(minutes * 6)):
        await _set(hass, PROBE, value)
        await _tick(hass, freezer, 10)


def _errors(caplog) -> list[str]:
    return [r.getMessage()[:300] for r in caplog.records if r.levelname == "ERROR"]


# ---------------------------------------------------------------------------
# Loads
# ---------------------------------------------------------------------------


async def test_blueprint_validates_and_loads(hass, freezer, caplog):
    await _install_blueprint(hass)
    bp = await async_get_blueprints(hass).async_get_blueprint(BP_PATH)  # raises if invalid
    assert bp.name == "Spider Farmer - Smart Irrigation"
    await _setup(hass, freezer, {})
    assert hass.states.get(AUTOMATION).state == "on"
    assert _errors(caplog) == []


async def test_waters_with_default_window(hass, freezer, caplog):
    """Baseline: dry for the confirmation time -> pulses (window = any time)."""
    rec = await _setup(hass, freezer, {})
    await _dry(hass, freezer, rec, 4)
    assert rec.ons() and 2 <= rec.ons()[0] <= 2.5
    assert "start" in rec.events()
    assert _errors(caplog) == []


# ---------------------------------------------------------------------------
# 1 — stuck-pump guard
# ---------------------------------------------------------------------------


async def test_pump_left_on_by_a_cancelled_run_is_switched_off(hass, freezer, caplog):
    """A run stopped mid-pulse (automation reloaded / edited / switched off and on) used to
    leave the pump ON until the next Home Assistant restart. The guard switches it off."""
    rec = await _setup(hass, freezer, {"pulse_seconds": 60})
    await _dry(hass, freezer, rec, 2.2)
    assert hass.states.get(PUMP).state == "on"            # first pulse running
    await hass.services.async_call(automation.DOMAIN, "turn_off", {"entity_id": AUTOMATION},
                                   blocking=True)         # cancels the run mid-pulse
    await hass.services.async_call(automation.DOMAIN, "turn_on", {"entity_id": AUTOMATION},
                                   blocking=True)
    await _spin(hass)
    assert hass.states.get(PUMP).state == "on"            # what used to stay on for good
    await _set(hass, PROBE, "60")                          # wet now: no new watering takes over
    await _run(hass, freezer, 4)
    assert hass.states.get(PUMP).state == "off"
    off_at = [m for m, s in rec.pump if s == "off"][-1]
    assert off_at - rec.ons()[0] <= 3.2                    # pulse 1 min + margin 1 min + 1 min check
    assert any(n[1] == "problem" and "switched off" in n[2] for n in rec.notes)
    assert _errors(caplog) == []


async def test_guard_never_cuts_its_own_pulse(hass, freezer):
    """A long fixed run is not cut by the guard: it only acts after the whole run time."""
    rec = await _setup(hass, freezer, {"water_mode": "fixed", "run_time": _d(5),
                                       "settle_time": _d(30)})
    await _dry(hass, freezer, rec, 2.2)
    await _run(hass, freezer, 10)
    ons = rec.ons()
    offs = [m for m, s in rec.pump if s == "off"]
    assert len(ons) == 1 and len(offs) == 1
    assert 4.9 <= offs[0] - ons[0] <= 5.1                   # the full 5 min
    assert not any("switched off" in n[2] for n in rec.notes)


async def test_guard_can_be_switched_off(hass, freezer):
    await _setup(hass, freezer, {"stuck_pump_margin": _d(0)})
    await hass.services.async_call("input_boolean", "turn_on", {"entity_id": PUMP}, blocking=True)
    await _run(hass, freezer, 10, step=30)
    assert hass.states.get(PUMP).state == "on"


async def test_pump_switched_on_by_hand_and_forgotten(hass, freezer):
    rec = await _setup(hass, freezer, {"stuck_pump_margin": _d(2)})
    await hass.services.async_call("input_boolean", "turn_on", {"entity_id": PUMP}, blocking=True)
    await _run(hass, freezer, 2, step=30)
    assert hass.states.get(PUMP).state == "on"              # within pulse + margin
    await _run(hass, freezer, 2, step=30)
    assert hass.states.get(PUMP).state == "off"
    assert rec.events() == ["problem"]


def _runs(hass) -> int:
    return hass.states.get(AUTOMATION).attributes["current"]


@pytest.mark.parametrize(("inputs", "minutes"), [
    pytest.param({"confirm_for": _d(15)}, 1, id="confirming"),
    pytest.param({"window_mode": "fixed", "fixed_start": "06:00:00", "fixed_end": "07:00:00"}, 3,
                 id="waiting for the window"),
    pytest.param({"soak_time": _d(10)}, 3, id="soaking"),
    pytest.param({"max_pulses": 1, "soak_time": _d(0.5)}, 4, id="cooling down"),
    pytest.param({"water_mode": "fixed", "run_time": _d(0.5)}, 4, id="settling"),
])
async def test_guard_also_works_while_the_automation_is_busy(hass, freezer, inputs, minutes):
    """Switched on by hand and forgotten. The guard was off duty while the automation was busy with
    anything: for the whole cool-down, or all night while it waited for the window to open."""
    rec = await _setup(hass, freezer, inputs)
    await _dry(hass, freezer, rec, minutes)
    assert _runs(hass) == 1 and hass.states.get(PUMP).state == "off"
    await hass.services.async_call("input_boolean", "turn_on", {"entity_id": PUMP}, blocking=True)
    await _dry(hass, freezer, rec, 1.2)
    assert hass.states.get(PUMP).state == "on"               # not before pulse + margin
    await _dry(hass, freezer, rec, 1.6)
    assert hass.states.get(PUMP).state == "off"
    assert rec.notes[-1][1] == "problem" and "switched off" in rec.notes[-1][3]
    assert _runs(hass) == 1                                  # the automation goes on where it was


async def test_one_watering_at_a_time(hass, freezer):
    """Two triggers in the same second, a probe that jumps around the start level all the time, and
    "Run actions" by hand in the middle: still one watering, with its own pulses."""
    rec = await _setup(hass, freezer, {"soak_time": _d(4)}, at="2026-12-03 12:04:50")
    hass.states.async_set(PROBE, "30")                       # dry and the 5-minute check, together
    await _tick(hass, freezer, 10)
    assert _runs(hass) == 1
    for n in range(13 * 6):
        await _set(hass, PROBE, "36" if n % 3 == 1 else "30")
        if n % 9 == 4:
            await hass.services.async_call("automation", "trigger", {"entity_id": AUTOMATION}, blocking=True)
        await _tick(hass, freezer, 10)
        assert _runs(hass) <= 1
    first = rec.ons()[0]
    assert [round(m - first, 1) for m in rec.ons()] == [0, 4.5, 9]
    assert rec.events().count("start") == 1


# ---------------------------------------------------------------------------
# 1b — a switch-off that gets lost is repeated
# ---------------------------------------------------------------------------

STRIP = "switch.strip_outlet_2"


class Strip:
    """A pump on a strip whose link comes and goes. ``on`` is the pump itself: without a link it goes
    on as it was. Home Assistant shows the last state it knew until the strip reports (``say``)."""

    def __init__(self, hass, *, on: bool = False, remembered: str | None = None) -> None:
        self.hass, self.on, self.known = hass, on, remembered or "off"
        self.starting = remembered is not None           # not connected since the start: refused
        self.linked = not self.starting
        self.lost_at_on = False                          # the next switch-on is the last thing it gets
        self.t0, self.log, self.refused = dt_util.utcnow(), [], 0
        hass.services.async_register("switch", "turn_on", self._cmd)
        hass.services.async_register("switch", "turn_off", self._cmd)
        entry = MockConfigEntry(domain="test")
        entry.add_to_hass(hass)
        device = dr.async_get(hass).async_get_or_create(
            config_entry_id=entry.entry_id, identifiers={("test", "strip")})
        er.async_get(hass).async_get_or_create(
            "switch", "test", "o2", suggested_object_id=STRIP.split(".")[1], device_id=device.id)
        self.show(self.known)

    def show(self, state: str) -> None:
        self.hass.states.async_set(STRIP, state)

    def say(self) -> None:
        self.known = "on" if self.on else "off"
        self.show(self.known)

    def gone(self) -> None:
        self.linked = False
        self.show("unavailable")

    def back(self) -> None:
        self.linked, self.starting = True, False
        self.show(self.known)

    async def _cmd(self, call) -> None:
        if self.starting:
            self.refused += 1
            raise HomeAssistantError("The device is not connected to the bridge")
        if not self.linked:
            return                                       # lost
        self.on = call.service == "turn_on"
        self.log.append((round((dt_util.utcnow() - self.t0).total_seconds()), self.on))
        if self.on and self.lost_at_on:
            self.linked = self.lost_at_on = False        # Home Assistant has not noticed: still "off"
        else:
            self.say()


async def _start(hass, freezer, inputs: dict, strip: dict, probe: str) -> Strip:
    """Home Assistant starts with the automation loaded and the strip not connected yet."""
    hass.set_state(CoreState.not_running)
    rec = await _setup(hass, freezer, inputs, {PROBE: probe}, at="2026-12-03 12:03:30", strip=strip)
    await hass.async_start()
    await _spin(hass)
    return rec.strip


@pytest.mark.parametrize("probe", ["30", "45"])
@pytest.mark.parametrize("guard", [1, 0])
async def test_pump_on_at_start_is_off_once_the_strip_connects(hass, freezer, probe, guard):
    """The switch-off at start is refused while the strip is not connected. It used to be sent once:
    the pump went on until the guard, for a whole confirmation if a watering came first, or for
    good with the guard off."""
    strip = await _start(hass, freezer, {"confirm_for": _d(15), "stuck_pump_margin": _d(guard)},
                         {"on": True, "remembered": "on"}, probe)
    assert strip.refused == 1 and strip.on
    await _run(hass, freezer, 0.2, step=1)
    assert strip.refused > 1 and strip.on                    # still trying
    strip.back()
    await _run(hass, freezer, 0.1, step=1)
    assert not strip.on and len(strip.log) == 1


@pytest.mark.parametrize("silent", [0.2, 1.8])
async def test_off_remembered_at_start_is_not_believed(hass, freezer, silent):
    """After a power cut Home Assistant remembers "off" and the pump is on. A watering used to start
    on that "off" (the 5-minute check) and kept the guard waiting for its whole confirmation."""
    strip = await _start(hass, freezer, {"confirm_for": _d(15)}, {"on": True, "remembered": "off"}, "30")
    await _run(hass, freezer, silent, step=1)
    strip.back()
    await _run(hass, freezer, 0.1, step=1)
    strip.say()
    await _run(hass, freezer, 0.1, step=1)
    assert not strip.on


async def test_nothing_is_sent_at_start_to_a_pump_that_is_off(hass, freezer):
    strip = await _start(hass, freezer, {}, {"remembered": "off"}, "60")
    strip.back()
    await _run(hass, freezer, 3)
    assert strip.log == []
    assert hass.states.get(AUTOMATION).attributes["current"] == 0


async def test_start_leaves_the_recirculation_of_another_strip_alone(hass, freezer):
    """This pot's strip is out of reach after the start; another pot runs the shared recirculation."""
    strip = await _start(hass, freezer, {"recirc_pump": RECIRC}, {"remembered": "off"}, "60")
    strip.gone()
    await _run(hass, freezer, 3)
    await hass.services.async_call("input_boolean", "turn_on", {"entity_id": RECIRC}, blocking=True)
    await _run(hass, freezer, 5)
    assert hass.states.get(RECIRC).state == "on"


@pytest.mark.parametrize("minutes", [0.5, 5, 40, 150])
async def test_link_lost_mid_pulse(hass, freezer, minutes):
    """The switch-off at the end of the pulse is lost. It used to be repeated once, 2 s later, and
    then the pump ran for the whole soak time. Said once if it takes over an hour."""
    rec = await _setup(hass, freezer, {"soak_time": _d(15)}, strip={})
    strip = rec.strip
    await _dry(hass, freezer, rec, 2.2)
    assert strip.on                                          # first pulse running
    strip.gone()
    await _run(hass, freezer, minutes)
    assert strip.on                                          # nobody can reach it
    strip.back()
    await _run(hass, freezer, 0.2, step=1)
    assert not strip.on
    assert rec.events().count("problem") == (minutes > 60)
    pulses = len(strip.log)
    await _dry(hass, freezer, rec, 16)
    assert len(strip.log) > pulses                           # and the pot does get its water


@pytest.mark.parametrize("noticed", [False, True])
async def test_link_lost_right_at_the_switch_on(hass, freezer, noticed):
    """The pump starts but its "on" never arrives, so Home Assistant goes on showing the "off" from
    before. That was believed, and the pump ran for the whole soak time."""
    rec = await _setup(hass, freezer, {"soak_time": _d(15)}, strip={})
    strip = rec.strip
    strip.lost_at_on = True
    await _dry(hass, freezer, rec, 2.8)
    assert strip.on and hass.states.get(STRIP).state == "off"
    if noticed:
        strip.gone()
        await _run(hass, freezer, 5)
    strip.back()                                             # still shows "off"
    await _run(hass, freezer, 0.1, step=1)
    strip.say()
    await _run(hass, freezer, 0.1, step=1)
    assert not strip.on


async def test_guard_does_not_claim_what_it_does_not_know(hass, freezer):
    """A pump that does not obey: the notification said "It has been switched off" anyway."""
    rec = await _setup(hass, freezer, {}, strip={"on": True, "remembered": "on"})
    await _run(hass, freezer, 3)
    assert rec.strip.on and "does not say that it is off" in rec.notes[-1][3]
    rec.strip.back()
    await _run(hass, freezer, 1.5)
    assert not rec.strip.on and "has been switched off" in rec.notes[-1][3]


async def test_dry_pot_does_not_block_the_guard(hass, freezer):
    """A pump left ON with the pot dry: the 5-minute check used to start a watering whose
    confirmation kept the guard out. Now the guard comes first and the watering after it."""
    rec = await _setup(hass, freezer, {"confirm_for": _d(15)}, {PROBE: "60"},
                       at="2026-12-03 12:04:30")
    await hass.services.async_call("input_boolean", "turn_on", {"entity_id": PUMP}, blocking=True)
    await _dry(hass, freezer, rec, 3.5)
    assert hass.states.get(PUMP).state == "off"
    await _dry(hass, freezer, rec, 21)
    assert len(rec.ons()) >= 2                               # and the pot does get its water


# ---------------------------------------------------------------------------
# 2 — light-schedule window: long photoperiods and 24/0
# ---------------------------------------------------------------------------

LIGHT = {"window_mode": "light_schedule", "light_start_text": L_START, "light_stop_text": L_STOP,
         "light_start_offset": -1, "light_stop_before": 0.5}


async def test_20_4_waters_late_in_the_light_period(hass, freezer):
    """Lights 06:00 -> 02:00 (20/4). At 01:00 the lights have been on 19 h: inside the window
    (it closes at 01:30). Before the fix the window closed 18 h after lights-on (00:00)."""
    rec = await _setup(hass, freezer, LIGHT, {L_START: "06:00", L_STOP: "02:00"},
                       at="2026-12-03 01:00:00")
    await _dry(hass, freezer, rec, 3)
    assert rec.ons() and rec.ons()[0] <= 2.5


async def test_20_4_window_closed_in_the_last_half_hour_and_in_the_dark(hass, freezer):
    rec = await _setup(hass, freezer, LIGHT, {L_START: "06:00", L_STOP: "02:00"},
                       at="2026-12-03 01:40:00")
    await _dry(hass, freezer, rec, 60)                      # 01:40 -> 02:40: closed
    assert rec.ons() == []
    await _dry(hass, freezer, rec, 150)                     # opens 05:00 (1 h before lights-on)
    assert rec.ons() and 199 <= rec.ons()[0] <= 201        # 01:40 + 200 min = 05:00


async def test_same_start_and_stop_is_lights_on_all_day(hass, freezer):
    """06:00 -> 06:00 (24/0): the window is always open. Before the fix it never opened."""
    rec = await _setup(hass, freezer, LIGHT, {L_START: "06:00", L_STOP: "06:00"},
                       at="2026-12-03 05:50:00")
    await _dry(hass, freezer, rec, 3)
    assert rec.ons() and rec.ons()[0] <= 2.5


async def test_12_12_across_midnight_unchanged(hass, freezer):
    """Lights 18:00 -> 06:00: 16:30 is outside (opens 17:00); 03:00 is inside."""
    rec = await _setup(hass, freezer, LIGHT, {L_START: "18:00", L_STOP: "06:00"},
                       at="2026-12-03 16:30:00")
    await _dry(hass, freezer, rec, 35)
    assert rec.ons() and 29 <= rec.ons()[0] <= 31          # 17:00


async def test_12_12_last_watering_before_lights_off(hass, freezer):
    rec = await _setup(hass, freezer, LIGHT, {L_START: "18:00", L_STOP: "06:00"},
                       at="2026-12-03 05:35:00")
    await _dry(hass, freezer, rec, 20)                      # closes at 05:30
    assert rec.ons() == []


# ---------------------------------------------------------------------------
# Light mode entity: follows Time Slot / PPFD
# ---------------------------------------------------------------------------

MODE = {**LIGHT, "light_mode_entity": L_MODE, "light_ppfd_start_text": P_START,
        "light_ppfd_stop_text": P_STOP}
TIMES = {L_START: "18:00", L_STOP: "06:00", P_START: "06:00", P_STOP: "18:00"}


async def test_ppfd_mode_uses_the_ppfd_schedule(hass, freezer):
    rec = await _setup(hass, freezer, MODE, {**TIMES, L_MODE: "PPFD"}, at="2026-12-03 12:00:00")
    await _dry(hass, freezer, rec, 3)
    assert rec.ons()                                        # 12:00 is inside 06:00 -> 18:00


async def test_time_slot_mode_uses_the_schedule(hass, freezer):
    rec = await _setup(hass, freezer, MODE, {**TIMES, L_MODE: "Time Slot"},
                       at="2026-12-03 12:00:00")
    await _dry(hass, freezer, rec, 3)
    assert rec.ons() == []                                  # 12:00 is outside 18:00 -> 06:00


# ---------------------------------------------------------------------------
# Last check right before the first pulse
# ---------------------------------------------------------------------------


async def test_probe_lost_during_the_confirmation_is_not_watered_on(hass, freezer, caplog):
    rec = await _setup(hass, freezer, {})
    await _dry(hass, freezer, rec, 1)
    await _set(hass, PROBE, "unavailable")
    await _run(hass, freezer, 3)
    assert rec.ons() == []
    assert "problem" in rec.events()
    assert _errors(caplog) == []


async def test_spike_at_the_end_of_the_confirmation_is_waited_out(hass, freezer):
    """Above the start level right when the confirmation ends: wait (up to the spike
    tolerance), water once it is back below."""
    rec = await _setup(hass, freezer, {})
    await _dry(hass, freezer, rec, 1.7)
    await _set(hass, PROBE, "40")
    await _run(hass, freezer, 0.5)                          # confirmation ends at 2 min: above
    assert rec.ons() == []
    await _dry(hass, freezer, rec, 1)                       # back below within 1 min
    assert rec.ons()


async def test_still_above_after_the_spike_tolerance_is_not_watered(hass, freezer):
    rec = await _setup(hass, freezer, {})
    await _dry(hass, freezer, rec, 1.7)
    await _set(hass, PROBE, "40")
    for _ in range(18):                                     # stays at 40 for 3 min
        await _set(hass, PROBE, "40")
        await _tick(hass, freezer, 10)
    assert rec.ons() == []


# ---------------------------------------------------------------------------
# Installer: the irrigation blueprint has its own list of shipped versions
# ---------------------------------------------------------------------------


def _ship_irrigation(tmp_path, text: str) -> tuple[list[str], Path]:
    integration = tmp_path / "custom_components" / "sf"
    (integration / "blueprints").mkdir(parents=True, exist_ok=True)
    (integration / "blueprints" / "smart_irrigation.yaml").write_text(text, encoding="utf-8")
    config = tmp_path / "config"
    config.mkdir(exist_ok=True)
    dst = config / "blueprints" / "automation" / "spider_farmer" / "smart_irrigation.yaml"
    return bi.install_bundled_blueprints(str(integration), str(config)), dst


def test_irrigation_copy_of_a_shipped_version_is_updated_without_record(tmp_path, monkeypatch):
    old = "# smart irrigation, an earlier release\n"
    monkeypatch.setitem(bi.KNOWN_BY_SOURCE, "smart_irrigation.yaml",
                        frozenset({hashlib.sha256(old.encode()).hexdigest()}))
    dst = tmp_path / "config" / "blueprints" / "automation" / "spider_farmer" / "smart_irrigation.yaml"
    dst.parent.mkdir(parents=True)
    dst.write_text(old, encoding="utf-8")
    notes, dst = _ship_irrigation(tmp_path, "# smart irrigation, next release\n")
    assert any("smart_irrigation.yaml" in n and n.startswith("updated") for n in notes)
    assert dst.read_text(encoding="utf-8") == "# smart irrigation, next release\n"


def test_irrigation_edited_copy_is_kept(tmp_path):
    dst = tmp_path / "config" / "blueprints" / "automation" / "spider_farmer" / "smart_irrigation.yaml"
    dst.parent.mkdir(parents=True)
    dst.write_text("# my own irrigation blueprint\n", encoding="utf-8")
    _ship_irrigation(tmp_path, "# smart irrigation, next release\n")
    assert dst.read_text(encoding="utf-8") == "# my own irrigation blueprint\n"


def test_shipped_lists_are_separate():
    """4.0.0's irrigation blueprint is known, and no hash is in both lists."""
    assert "bf106f68da850b8e19f874e9e19aa926b2a90ab88dc55cfdb0891b92166cd767" in SHIPPED_IRRIGATION_SHA256
    assert hashlib.sha256(BLUEPRINT.read_bytes()).hexdigest() in SHIPPED_IRRIGATION_SHA256   # every change adds its own
    assert not SHIPPED_IRRIGATION_SHA256 & SHIPPED_SHA256
    assert len(SHIPPED_IRRIGATION) == len(SHIPPED_IRRIGATION_SHA256)


def test_blueprint_has_no_source_url():
    # Local-only: the integration installs and updates this blueprint, so it carries no
    # source_url (which would make Home Assistant / Spook offer GitHub re-imports). See 4.0.3.
    assert "source_url" not in load_yaml(str(BLUEPRINT))["blueprint"]
