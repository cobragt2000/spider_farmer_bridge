"""Behaviour of the bundled "Spider Farmer - Smart Irrigation" automation blueprint.

Each test builds an automation from the blueprint file in this repo and drives it
with plain states and a frozen clock. `homeassistant.turn_on/turn_off` are mocked,
so every pump and recirculation command is recorded with the minute/second it was
sent; notifications are observed through the blueprint's "Extra actions" slot.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from homeassistant.components import automation
from homeassistant.core import CoreState
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import async_fire_time_changed, async_mock_service
except ImportError:  # older cores: community plugin
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        async_fire_time_changed,
        async_mock_service,
    )

BLUEPRINT = Path(__file__).resolve().parents[1] / "custom_components" / "sf" / "blueprints" / "smart_irrigation.yaml"
BP_PATH = "spider_farmer/smart_irrigation.yaml"
AUTOMATION = "automation.irr"
PROBE = "sensor.sf_dp1_soil1_moisture"
PUMP = "switch.sf_ac5_outlet_2"
RECIRC = "switch.sf_ac5_outlet_1"
EXTRA = [{"event": "irr_note", "event_data": {"e": "{{ irr_event }}", "t": "{{ irr_title }}", "m": "{{ irr_message }}"}}]
BASE = {"moisture_sensor": PROBE, "pump": PUMP, "pot_name": "ZK1", "notify_on": ["start", "done", "problem"],
        "enable_persistent": False}


@pytest.fixture
def expected_lingering_timers() -> bool:
    """The blueprint's 5-minute catch-up trigger keeps a time listener until HA stops."""
    return True


def _dur(minutes: float = 0, seconds: float = 0) -> dict:
    return {"hours": 0, "minutes": minutes, "seconds": seconds}


async def _install_blueprint(hass) -> None:
    dst = hass.config.path("blueprints", "automation", "spider_farmer", "smart_irrigation.yaml")

    def _copy():
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy(BLUEPRINT, dst)

    await hass.async_add_executor_job(_copy)


async def _spin(hass, n: int = 60) -> None:
    for _ in range(n):
        await asyncio.sleep(0)


class Rig:
    """The automation under test, its pump log and its notifications."""

    def __init__(self, hass, freezer):
        self.hass, self.freezer = hass, freezer
        self.t0 = dt_util.utcnow()
        self.log: list[tuple[float, str, str]] = []      # (seconds since start, on/off, entity)
        self.notes: list[tuple[float, str, str, str]] = []

    @property
    def s(self) -> float:
        return round((dt_util.utcnow() - self.t0).total_seconds(), 1)

    async def tick(self, seconds: float, step: float = 1) -> None:
        """Advance the frozen clock `seconds`, firing time-changed every `step` s.
        The probe keeps reporting (as a real one does), so it never goes stale."""
        left = seconds
        while left > 0:
            dt_ = min(step, left)
            self.freezer.tick(timedelta(seconds=dt_))
            st = self.hass.states.get(PROBE)
            if st is not None:
                self.hass.states.async_set(PROBE, st.state, force_update=True)
            async_fire_time_changed(self.hass, dt_util.utcnow())
            await _spin(self.hass)
            left -= dt_

    async def set(self, eid: str, state: str) -> None:
        self.hass.states.async_set(eid, state)
        await _spin(self.hass)

    def pulses(self, entity: str = PUMP) -> list[tuple[float, float]]:
        """[(start s, length s)] of every on→off pair sent to `entity`."""
        out, on = [], None
        for t, what, e in self.log:
            if e != entity:
                continue
            if what == "on":
                on = t
            elif what == "off" and on is not None:
                out.append((on, round(t - on, 1)))
                on = None
        return out

    def events(self) -> list[str]:
        return [n[1] for n in self.notes]


async def _setup(hass, freezer, inputs: dict, states: dict | None = None, *, start: datetime | None = None) -> Rig:
    if start is not None:
        freezer.move_to(dt_util.as_utc(start))
    await _install_blueprint(hass)
    for eid, st in {PROBE: "45", PUMP: "off", RECIRC: "off", **(states or {})}.items():
        hass.states.async_set(eid, st)
    rig = Rig(hass, freezer)
    on_calls = async_mock_service(hass, "homeassistant", "turn_on")
    off_calls = async_mock_service(hass, "homeassistant", "turn_off")
    del on_calls, off_calls

    def _record(event):
        d = event.data
        if d.get("domain") != "homeassistant" or d.get("service") not in ("turn_on", "turn_off"):
            return
        ids = (d.get("service_data") or {}).get("entity_id") or (d.get("target") or {}).get("entity_id") or []
        for e in [ids] if isinstance(ids, str) else ids:
            rig.log.append((rig.s, d["service"][5:], e))
            hass.states.async_set(e, d["service"][5:])         # the switch follows the command

    hass.bus.async_listen("call_service", _record)
    hass.bus.async_listen("irr_note", lambda e: rig.notes.append((rig.s, e.data["e"], e.data["t"], e.data["m"])))
    cfg = {"id": "irr", "alias": "irr", "use_blueprint": {"path": BP_PATH, "input": {**BASE, "extra_actions": EXTRA, **inputs}}}
    assert await async_setup_component(hass, automation.DOMAIN, {automation.DOMAIN: cfg})
    await hass.async_block_till_done()
    return rig


def _local(h: int, m: int = 0) -> datetime:
    tz = dt_util.get_default_time_zone()
    return datetime(2026, 11, 30, h, m, tzinfo=tz)


class _Errors(logging.Handler):
    """Collects ERROR records (the blueprint must never log an error)."""

    def __init__(self):
        super().__init__(logging.ERROR)
        self.msgs: list[str] = []

    def emit(self, record):
        self.msgs.append(record.getMessage()[:300])


@pytest.fixture
def errors():
    h = _Errors()
    logging.getLogger().addHandler(h)
    yield h.msgs
    logging.getLogger().removeHandler(h)


# ---------------------------------------------------------------------------
# Loads / validates
# ---------------------------------------------------------------------------


async def test_blueprint_validates_and_loads_with_only_probe_and_pump(hass, freezer, errors):
    from homeassistant.components.automation.helpers import async_get_blueprints

    await _install_blueprint(hass)
    bp = await async_get_blueprints(hass).async_get_blueprint(BP_PATH)  # raises if invalid
    assert bp.name == "Spider Farmer - Smart Irrigation"
    hass.states.async_set(PROBE, "45")
    cfg = {"id": "irr", "alias": "irr", "use_blueprint": {"path": BP_PATH, "input": {"moisture_sensor": PROBE, "pump": PUMP}}}
    assert await async_setup_component(hass, automation.DOMAIN, {automation.DOMAIN: cfg})
    await hass.async_block_till_done()
    assert hass.states.get(AUTOMATION).state == "on"
    assert errors == []


# ---------------------------------------------------------------------------
# Confirmation
# ---------------------------------------------------------------------------


async def test_waters_only_after_the_confirmation_and_stops_at_the_target(hass, freezer, errors):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(15), "soak_time": _dur(15)})
    await rig.set(PROBE, "33")                 # dry at 0 s
    await rig.tick(14 * 60, step=30)
    assert rig.pulses() == []                  # still confirming
    await rig.tick(2 * 60, step=5)
    assert rig.pulses() == [(900, 15)]         # first pulse right after 15 min
    await rig.tick(16 * 60, step=5)
    assert len(rig.pulses()) == 2              # 2nd pulse after a 15-min soak
    await rig.set(PROBE, "40")                 # the probe starts to react: not at the target yet
    await rig.tick(16 * 60, step=5)
    assert len(rig.pulses()) == 3
    await rig.set(PROBE, "53")                 # reaches the target during the 3rd soak
    await rig.tick(20 * 60, step=30)
    assert [p[1] for p in rig.pulses()] == [15, 15, 15]
    assert rig.pulses()[1][0] - rig.pulses()[0][0] == pytest.approx(915, abs=5)   # pulse + soak
    assert rig.events() == ["start", "done"]
    assert "33.0 → 53.0" in rig.notes[-1][3]
    assert hass.states.get(AUTOMATION).attributes.get("current", 0) == 0
    assert errors == []


async def test_a_short_spike_does_not_reset_the_count_a_long_one_does(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(15), "spike_tolerance": _dur(2)})
    await rig.set(PROBE, "33")
    await rig.tick(5 * 60, step=30)
    await rig.set(PROBE, "36")                 # spike above for 1 min
    await rig.tick(60, step=10)
    await rig.set(PROBE, "33")
    await rig.tick(10 * 60, step=10)
    assert len(rig.pulses()) == 1              # still watered at 15 min


async def test_back_above_for_longer_than_the_tolerance_cancels(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(15), "spike_tolerance": _dur(2)})
    await rig.set(PROBE, "33")
    await rig.tick(5 * 60, step=30)
    await rig.set(PROBE, "36")                 # back above for 3 min (> 2 min)
    await rig.tick(3 * 60, step=10)
    await rig.tick(20 * 60, step=30)
    assert rig.pulses() == []


# ---------------------------------------------------------------------------
# Pulses
# ---------------------------------------------------------------------------


async def test_longer_first_pulses(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "long_first_pulses": 2, "long_factor": 2,
                                        "pulse_seconds": 15, "soak_time": _dur(5), "max_pulses": 4})
    await rig.set(PROBE, "33")
    await rig.tick(25 * 60, step=5)
    assert [p[1] for p in rig.pulses()] == [30, 30, 15, 15]


async def test_pulse_cap_stops_notifies_and_cools_down(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "soak_time": _dur(5), "max_pulses": 3,
                                        "cooldown": {"hours": 2, "minutes": 0, "seconds": 0}})
    await rig.set(PROBE, "33")
    await rig.tick(20 * 60, step=10)
    assert len(rig.pulses()) == 3
    assert rig.events() == ["start", "problem"]
    assert "pulse cap" in rig.notes[-1][3]
    await rig.tick(60 * 60, step=60)            # inside the cool-down: nothing more
    assert len(rig.pulses()) == 3
    await rig.tick(70 * 60, step=60)            # after it: tries again
    assert len(rig.pulses()) > 3


async def test_no_response_stop(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "soak_time": _dur(5), "max_pulses": 9,
                                        "no_response_pulses": 4})
    await rig.set(PROBE, "33")
    await rig.tick(40 * 60, step=10)
    assert len(rig.pulses()) == 4
    assert rig.events() == ["start", "problem"]
    assert "barely moved" in rig.notes[-1][3]


async def test_bad_probe_never_waters(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1)})
    await rig.set(PROBE, "1.5")                 # out of range (unplugged probe reads ~0)
    await rig.tick(30 * 60, step=30)
    assert rig.pulses() == []
    assert rig.events() and set(rig.events()) == {"problem"}


async def test_home_assistant_start_turns_every_pump_off(hass, freezer):
    hass.set_state(CoreState.not_running)
    rig = await _setup(hass, freezer, {"recirc_pump": RECIRC}, {PUMP: "on", RECIRC: "on"})
    await hass.async_start()
    await _spin(hass)
    await rig.tick(5)
    offs = {e for _, w, e in rig.log if w == "off"}
    assert {PUMP, RECIRC} <= offs


# ---------------------------------------------------------------------------
# Recirculation
# ---------------------------------------------------------------------------


async def test_recirculation_before_the_first_pulse_and_quiet_before_each(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(15), "soak_time": _dur(15), "max_pulses": 2,
                                        "recirc_pump": RECIRC, "recirc_before_first": _dur(6),
                                        "recirc_before_each": _dur(2), "recirc_pause": 10})
    await rig.set(PROBE, "33")
    await rig.tick(40 * 60, step=5)
    rec = [(t, w) for t, w, e in rig.log if e == RECIRC]
    pul = rig.pulses()
    assert rec[0] == (pytest.approx(9 * 60, abs=6), "on")          # 6 min before the end of the confirmation
    for start, _ in pul:                                            # off 10 s before every pulse
        before = [(t, w) for t, w in rec if t <= start]
        assert before[-1][1] == "off" and start - before[-1][0] == pytest.approx(10, abs=2)
    second_on = [t for t, w in rec if w == "on"][1]
    assert second_on == pytest.approx(pul[1][0] - 10 - 120, abs=6)  # in the last 2 min of the soak


# ---------------------------------------------------------------------------
# Watering window
# ---------------------------------------------------------------------------


async def test_relative_to_the_lights_waits_for_the_window(hass, freezer):
    """Lights 07:30→19:30, start 1 h before lights-on: a pot dry at 05:00 is
    watered at 06:30, and the recirculation starts 6 min before."""
    rig = await _setup(hass, freezer, {"confirm_for": _dur(15), "window_mode": "light_schedule",
                                        "light_start_text": "text.l_start", "light_stop_text": "text.l_stop",
                                        "light_start_offset": -1, "light_stop_before": 0.5, "max_pulses": 1,
                                        "recirc_pump": RECIRC},
                       {"text.l_start": "07:30", "text.l_stop": "19:30"}, start=_local(5, 0))
    await rig.set(PROBE, "33")
    await rig.tick(80 * 60, step=30)            # 06:20
    assert rig.pulses() == []
    await rig.tick(15 * 60, step=10)            # 06:35
    assert len(rig.pulses()) == 1
    first = rig.pulses()[0][0]
    assert first == pytest.approx(90 * 60 + 10, abs=40)         # 06:30 (+10 s quiet tank)
    rec_on = [t for t, w, e in rig.log if e == RECIRC and w == "on"]
    assert rec_on and rec_on[0] == pytest.approx(84 * 60, abs=40)  # 06:24


@pytest.mark.parametrize(("h", "m", "open_"), [(2, 0, True), (4, 15, False), (5, 0, False), (14, 40, True)])
async def test_light_schedule_across_midnight(hass, freezer, h, m, open_):
    """A 13/13 super-cycle day: lights 15:30 → 04:30. 02:00 is inside the window,
    04:15 is past "30 min before lights-off", 05:00 is dark, 14:40 is within
    1 h before the next lights-on."""
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "window_mode": "light_schedule",
                                        "light_start_text": "text.l_start", "light_stop_text": "text.l_stop",
                                        "light_start_offset": -1, "light_stop_before": 0.5, "max_pulses": 1},
                       {"text.l_start": "15:30", "text.l_stop": "04:30"}, start=_local(h, m))
    await rig.set(PROBE, "33")
    await rig.tick(3 * 60, step=10)
    assert (len(rig.pulses()) == 1) is open_


async def test_fixed_window(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "window_mode": "fixed", "fixed_start": "08:00:00",
                                        "fixed_end": "20:00:00", "max_pulses": 1}, start=_local(7, 0))
    await rig.set(PROBE, "33")
    await rig.tick(50 * 60, step=30)
    assert rig.pulses() == []
    await rig.tick(15 * 60, step=10)
    assert len(rig.pulses()) == 1


async def test_watered_by_hand_while_waiting_for_the_window(hass, freezer):
    rig = await _setup(hass, freezer, {"confirm_for": _dur(1), "window_mode": "fixed", "fixed_start": "08:00:00",
                                        "fixed_end": "20:00:00", "max_pulses": 1}, start=_local(7, 0))
    await rig.set(PROBE, "33")
    await rig.tick(20 * 60, step=30)
    await rig.set(PROBE, "50")                  # watered by hand
    await rig.tick(60 * 60, step=30)
    assert rig.pulses() == []
