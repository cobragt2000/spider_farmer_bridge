"""Adaptive climate in a test Home Assistant (ports of original tests/test_ai_ha.py + the HA glue).

The feature runs against a small stand-in runtime: the real entity registry and state machine,
a fake hub adapter (cached values, online flags, published payloads). One test sets up the whole
integration to check the HA layer's wiring.
"""
from __future__ import annotations

import json
import os
import socket
import sqlite3
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

import pytest
from homeassistant.core import HomeAssistant, State
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from custom_components.sf.features.ai import feature as F
from custom_components.sf.features.ai import passes as P
from custom_components.sf.features.ai.classify import Ref
from custom_components.sf.features.ai.source import HubView
from custom_components.sf.features.ai.store import AiStore
from custom_components.sf.runtime import SfRuntime
from tests.ha.kit import CB, CB_LC, device, setup_entry, unload

from . import thermal_sim as TS
from .sim import fill, tent

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed
except ImportError:  # older cores: community plugin
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        MockConfigEntry,
        async_fire_time_changed,
    )

MAC = "aabbccddeeff"
FIELDS = {("sensor", "temperature"): "24.5", ("sensor", "humidity"): "55",
          ("sensor", "blower_speed"): "40", ("binary_sensor", "heater_active"): "off",
          ("sensor", "heater_level"): "2"}


class FakeAdapter:
    def __init__(self) -> None:
        self.values: dict[tuple[str, str], str] = {}
        self.online: dict[str, bool] = {}
        self.available = True
        self.published: list[tuple[str, str, dict[str, Any]]] = []

    def cached(self, mac: str, fld: str) -> str | None:
        return self.values.get((mac, fld))

    def device_online(self, mac: str) -> bool:
        return self.online.get(mac, True)

    def publish(self, mac: str, fld: str, value: str) -> None:
        self.published.append((mac, fld, json.loads(value)))


@pytest.fixture
def config_dir(hass: HomeAssistant, tmp_path) -> str:
    hass.config.config_dir = str(tmp_path)
    os.makedirs(os.path.join(tmp_path, ".storage"), exist_ok=True)
    return str(tmp_path)


def _runtime(hass: HomeAssistant, options: dict[str, Any], slots: dict[str, str] | None = None,
             fields: dict[tuple[str, str], str] | None = None) -> SimpleNamespace:
    entry = MockConfigEntry(domain="sf", data={}, options=options, unique_id="sf")
    entry.add_to_hass(hass)
    adapter = FakeAdapter()
    reg = er.async_get(hass)
    for mac, slot in (slots or {MAC: "dp1"}).items():
        for (domain, fld), val in (fields or FIELDS).items():
            reg.async_get_or_create(domain, "sf", f"ggs_{mac}_{fld}", config_entry=entry,
                                    suggested_object_id=f"sf_{slot}_{fld}")
            adapter.values[(mac, fld)] = val
    return SimpleNamespace(
        hass=hass, entry=entry, adapter=adapter,
        slots=SimpleNamespace(cache=dict(slots or {MAC: "dp1"})),
        options=SimpleNamespace(current=lambda: dict(entry.options)),
        setup_config=dict(options), ai_settings=SfRuntime.ai_settings,
        ai_panels=SfRuntime.ai_panels)


# ── inputs come from the registry and the hub state ─────────────────────────


async def test_renamed_and_disabled_entities(hass, config_dir):
    rt = _runtime(hass, {"ai_learn": True})
    reg = er.async_get(hass)
    temp = reg.async_get_entity_id("sensor", "sf", f"ggs_{MAC}_temperature")
    reg.async_update_entity(temp, new_entity_id="sensor.my_tent_temperature")
    blower = reg.async_get_entity_id("sensor", "sf", f"ggs_{MAC}_blower_speed")
    reg.async_update_entity(blower, disabled_by=er.RegistryEntryDisabler.USER)
    learner = P.Learner(hass, HubView(hass, rt), None, [], lambda *_: None)
    c = learner.classify("dp1", None)
    assert set(c["metrics"]) == {"temperature", "humidity"}          # rename does not matter
    assert set(c["devices"]) == {"heater"}                           # disabled = not there
    assert learner.view.entity_id(c["metrics"]["temperature"]) == "sensor.my_tent_temperature"
    rt.adapter.online[MAC] = False
    assert learner.view.state(c["metrics"]["temperature"]) is None   # offline = unknown


async def test_card_options_and_display_unit_come_from_options_and_registry(hass, config_dir):
    rt = _runtime(hass, {"ai_learn": True, "card_options": {MAC: {"dev_ai_learn_level": "fast"}}})
    view = HubView(hass, rt)
    assert view.card_options("dp1") == {"dev_ai_learn_level": "fast"}
    ref = Ref("dp1", "temperature", "sensor")
    assert view.display_unit(ref) == hass.config.units.temperature_unit
    reg = er.async_get(hass)
    eid = view.entity_id(ref)
    reg.async_update_entity_options(eid, "sensor", {"unit_of_measurement": "°F"})
    assert view.display_unit(ref) == "°F"


# ── store on: capture, learn, publish, services, unload ─────────────────────


async def test_store_path_end_to_end(hass, config_dir, caplog):
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True, "ai_retention_days": 30})
    hass.states.async_set("sensor.intake", "50", {"unit_of_measurement": "°F"})
    feature = await F.async_create(hass, rt)
    try:
        assert await hass.async_add_executor_job(
            os.path.exists, os.path.join(config_dir, "sf", "ai_store.db"))
        store = feature.store
        rt.adapter.values[(MAC, "blower_speed")] = "40"
        await feature.learner.capture()
        rt.adapter.values[(MAC, "blower_speed")] = "60"
        await feature.learner.capture()
        got = await hass.async_add_executor_job(store.samples, "dp1",
                                                ["temperature", "humidity"])
        assert [s.outputs["blower"] for s in got] == [40.0, 60.0]
        assert got[0].metrics["temperature"] == 24.5               # hub value, already °C
        await feature.learner.learn_all(force=True)
        mac, fld, body = rt.adapter.published[-1]
        assert (mac, fld) == (MAC, "ai_confidence")
        assert body["store_enabled"] is True and body["store_rows"] == 2
        assert set(body) >= {"confidence", "models", "samples", "steps", "last_fit", "days",
                             "store_recent", "store_recent_s", "store_bytes", "profiles"}
        # this build: the heat model (2 captures: not enough data yet), refit period, parts
        assert body["thermal"] == {"status": "pending", "reason": "no_data", "unit": "°C",
                                   "confidence": 0.0}
        assert body["refit_s"] == 3600.0 and set(body["confidence_parts"]) == {
            "temperature", "humidity"}
        assert body["models"]["temperature"]["gain_status"] == {"blower": "inactive",
                                                                "heater": "inactive"}
        # services
        await feature.async_save_profile("grow 1", None)
        profs = await hass.async_add_executor_job(store.list_profiles)
        assert profs[0]["panel"] == "dp1" and profs[0]["meta"]["devices"] == ["blower", "heater"]
        await feature.async_reseed(None)
        await hass.async_block_till_done(wait_background_tasks=True)
        assert (await hass.async_add_executor_job(store.stats, "dp1"))["rows"] == 0
        await feature.async_load_profile("grow 1", None, None, False)
        assert (await hass.async_add_executor_job(store.stats, "dp1"))["samples"] == 2
        await feature.async_delete_profile("grow 1", None)
        assert await hass.async_add_executor_job(store.list_profiles) == []
    finally:
        await feature.async_unload()
    assert feature.store.closed and feature._unsubs == []


async def test_retention_purge_runs_shortly_after_setup_and_vacuums(hass, config_dir, freezer):
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True, "ai_retention_days": 1})
    db_dir = os.path.join(config_dir, "sf")
    os.makedirs(db_dir, exist_ok=True)
    old = dt_util.utcnow().timestamp() - 5 * 86400
    seed = F.AiStore(os.path.join(db_dir, "ai_store.db"))
    for i in range(3000):
        seed.append("dp1", old + i, {"temperature": 20.0, "humidity": 50.0, "blower": 1.0})
    seed.close()
    feature = await F.async_create(hass, rt)
    try:
        with patch.object(F.AiStore, "vacuum", autospec=True,
                          side_effect=F.AiStore.vacuum) as vac:
            freezer.tick(F.FIRST_PURGE_S + 1)
            async_fire_time_changed(hass, dt_util.utcnow())
            await hass.async_block_till_done(wait_background_tasks=True)
        left = await hass.async_add_executor_job(feature.store.stats)
        assert left["first"] is None or left["first"] > old + 3000   # only the live captures
        assert vac.call_count == 1
    finally:
        await feature.async_unload()


async def test_store_that_cannot_open_falls_back_to_the_recorder(hass, config_dir, caplog):
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True})
    with patch.object(F, "AiStore", side_effect=sqlite3.OperationalError("disk")):
        feature = await F.async_create(hass, rt)
    assert feature.store is None and "could not open durable store" in caplog.text
    await feature.async_save_profile("x", None)
    assert "durable AI store is off" in caplog.text
    await feature.async_unload()


async def test_old_model_files_removed_at_setup(hass, config_dir):
    path = Path(config_dir, ".storage", "sf_ai_model_dp1")
    await hass.async_add_executor_job(path.write_text, "{}")
    feature = await F.async_create(hass, _runtime(hass, {"ai_learn": True}))
    assert not await hass.async_add_executor_job(path.exists)
    await feature.async_unload()


async def test_fahrenheit_display_on_the_store_path(hass, config_dir):
    """Learned in °C, shown in the unit the tent sensor is displayed in."""
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True})
    store = AiStore(":memory:")
    fill(store, tent(1500, 31))
    reg = er.async_get(hass)
    eid = reg.async_get_entity_id("sensor", "sf", f"ggs_{MAC}_temperature")
    reg.async_update_entity_options(eid, "sensor", {"unit_of_measurement": "°F"})
    learner_c = P.Learner(hass, HubView(hass, rt), store, [], lambda *_: None)
    res_f = await learner_c.learn_panel("dp1", MAC)
    reg.async_update_entity_options(eid, "sensor", {"unit_of_measurement": "°C"})
    learner_c._published.clear()
    res_c = await learner_c.learn_panel("dp1", MAC)
    tf, tc = res_f["models"]["temperature"], res_c["models"]["temperature"]
    assert tf["drift"] == round(tc["drift"] * 1.8, 5)
    assert res_f["models"]["humidity"] == res_c["models"]["humidity"]
    store.close()


# ── store off: recorder path ─────────────────────────────────────────────────


def _rec_rows(series):
    return [{"state": v, "last_changed": dt_util.utc_from_timestamp(t).isoformat()}
            for t, v in series]


async def test_recorder_path_reads_only_new_history_after_first_pass(hass, config_dir):
    rt = _runtime(hass, {"ai_learn": True}, fields={("sensor", "temperature"): "24",
                                                    ("sensor", "blower_speed"): "30"})
    reg = er.async_get(hass)
    temp = reg.async_get_entity_id("sensor", "sf", f"ggs_{MAC}_temperature")
    reg.async_update_entity(temp, new_entity_id="sensor.renamed_temperature")
    now = time.time()
    db = {"sensor.renamed_temperature": [(now - 10 * 86400 + i * 60, f"{24 + (i % 5) * 0.1:.1f}")
                                         for i in range(14400)],
          "sensor.sf_dp1_blower_speed": [(now - 10 * 86400 + i * 600, str(30 + (i % 3) * 20))
                                         for i in range(1440)]}
    calls = []

    def fake_states(_hass, start, end, eids, **kw):
        calls.append((start.timestamp(), end.timestamp(), kw.get("include_start_time_state"),
                      sorted(eids)))
        out = {}
        for eid in eids:
            rows = [r for r in db.get(eid, []) if start.timestamp() < r[0] < end.timestamp()]
            if kw.get("include_start_time_state", True):
                before = [r for r in db.get(eid, []) if r[0] < start.timestamp()]
                if before:
                    rows = [(start.timestamp(), before[-1][1]), *rows]
            if rows:
                out[eid] = _rec_rows(rows)
        return out

    rec = SimpleNamespace(async_add_executor_job=hass.async_add_executor_job)
    learner = P.Learner(hass, HubView(hass, rt), None, [], lambda *_: None)
    with patch.object(P.history, "get_significant_states", fake_states), \
         patch.object(P, "get_instance", return_value=rec):
        first = await learner.learn_panel("dp1", MAC, days=10)
        second = await learner.learn_panel("dp1", MAC, days=10)
    assert len(calls) == 2
    assert calls[0][3] == ["sensor.renamed_temperature", "sensor.sf_dp1_blower_speed"]
    assert calls[0][1] - calls[0][0] > 9 * 86400
    assert calls[1][1] - calls[1][0] < 3600 and calls[1][2] is False
    assert first["store_enabled"] is False and first["samples"] > 7000
    assert second["models"]["temperature"]["gains"] == first["models"]["temperature"]["gains"]


# ── the HA layer's wiring ────────────────────────────────────────────────────


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


async def test_integration_loads_and_unloads_the_feature(hass, config_dir, enable_custom_integrations,
                                                         socket_enabled):
    entry = MockConfigEntry(domain="sf", title="Spider Farmer Bridge", unique_id="sf",
                            data={"listen_port": _free_port(), "allow_control": False},
                            options={"ai_learn": True, "ai_store": True})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    feature = entry.runtime_data.features.ai
    assert isinstance(feature, F.AdaptiveClimate) and feature.store is not None
    await hass.services.async_call("sf", "ai_learn", {"days": 3}, blocking=True)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert feature.learner.days == 3.0
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert feature.store.closed


async def test_profile_actions_without_panel_use_the_learnable_panel(hass, config_dir):
    """The card sends no panel: the first LEARNABLE slot is used, not an SE light (port)."""
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True},
                  slots={"aaaaaaaaaaa1": "se1", MAC: "dp1"})
    feature = await F.async_create(hass, rt)
    try:
        for i in range(50):
            await hass.async_add_executor_job(feature.store.append, "dp1", time.time() - 3000 + i,
                                              {"temperature": 24.0, "blower": 50.0})
        await feature.async_save_profile("grow1", None)
        profs = await hass.async_add_executor_job(feature.store.list_profiles)
        assert profs[0]["panel"] == "dp1" and profs[0]["samples"] == 50
        await hass.async_add_executor_job(feature.store.reset, None)
        await feature.async_load_profile("grow1", None, None, False)
        assert (await hass.async_add_executor_job(feature.store.stats, "dp1"))["samples"] == 50
        assert (await hass.async_add_executor_job(feature.store.stats, "se1"))["samples"] == 0
    finally:
        await feature.async_unload()


async def test_capture_stores_celsius_for_a_fahrenheit_intake(hass, config_dir):
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True,
                         "card_options": {MAC: {"ai_ambient_temp": "sensor.intake"}}})
    hass.states.async_set("sensor.intake", "50", {"unit_of_measurement": "°F"})
    feature = await F.async_create(hass, rt)
    try:
        await feature.learner.capture()
        got = await hass.async_add_executor_job(feature.store.samples, "dp1", ["temperature"])
        assert abs(got[0].outputs["ambient_temperature"] - 10.0) < 1e-9
        assert got[0].metrics["temperature"] == 24.5
    finally:
        await feature.async_unload()


async def test_day_night_split_with_a_grow_light_on_a_role_tagged_outlet(hass, config_dir):
    """Port of the original code test: a role "light" outlet drives the day/night split."""
    fields = {**FIELDS, ("switch", "outlet_3"): "on", ("select", "outlet_3_mode"): "Manual"}
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True, "card_options": {
        MAC: {"ai_outlet_roles": json.dumps({"dp1:outlet_3": "light"})}}}, fields=fields)
    store = AiStore(":memory:")
    t0 = time.time() - 2 * 86400
    for i in range(2 * 24 * 12):
        lit = 100.0 if (i // 12) % 24 < 16 else 0.0
        store.append("dp1", t0 + i * 300, {"temperature": 24.0 + (i % 7) * 0.1,
                                           "blower": 40.0 + (i % 3) * 10, "outlet_3": lit})
    learner = P.Learner(hass, HubView(hass, rt), store, [], lambda *_: None)
    res = await learner.learn_panel("dp1", MAC)
    assert res["day"]["samples"] + res["night"]["samples"] == res["samples"]
    assert res["day"]["samples"] > res["night"]["samples"] > 0
    assert res["device_meta"]["outlet_3"] == {"kind": "outlet", "mode": "Manual", "dir": None,
                                              "role": "light"}
    store.close()


# ── heat model, honest confidence, cadence ("Adaptive climate: ...") ──


async def test_ai_sensor_carries_the_new_attributes_and_keeps_the_old_ones(
        hass, config_dir, enable_custom_integrations, socket_enabled):
    entry = await setup_entry(hass, options={"ai_learn": True})
    await device(hass, entry, CB)
    eid = "sensor.sf_dp1_ai_confidence"
    assert hass.states.get(eid) is not None
    thermal = {"status": "ok", "unit": "°C", "loss_w_per_k": 15.1, "heater_rise": 3.2,
               "inputs": {}, "heaters": [], "forecast": {"60": 20.4}, "confidence": 66.0}
    body = {"confidence": 31.5, "models": {"temperature": {"drift": 0.0, "gains": {"a": 0.1},
                                                           "gain_se": {"a": 0.01}}},
            "samples": 9, "days": 10, "store_enabled": False, "steps": {}, "last_fit": 1.0,
            "thermal": thermal, "refit_s": 3600.0,
            "confidence_parts": {"temperature": {"score": 0.66, "source": "thermal"}}}
    entry.runtime_data.adapter.publish(CB_LC, "ai_confidence", json.dumps(body))
    await hass.async_block_till_done()
    st = hass.states.get(eid)
    assert st.state == "31.5"
    a = st.attributes
    for key in ("models", "samples", "day", "night", "history_days", "store_enabled", "store_rows",
                "store_recent", "store_recent_s", "store_days", "store_bytes", "store_first",
                "store_last", "device_meta", "steps", "zone", "last_fit", "profiles"):
        assert key in a, key                                  # the card's existing keys
    assert a["thermal"] == thermal and a["refit_s"] == 3600.0
    assert a["confidence_parts"]["temperature"]["source"] == "thermal"
    assert a["models"]["temperature"]["gain_se"] == {"a": 0.01}
    ent = next(e for e in hass.data["sensor"].entities if e.entity_id == eid)
    assert {"thermal", "confidence_parts", "refit_s"} <= ent._unrecorded_attributes
    ent._restore(State(eid, "12.0", {"thermal": thermal, "refit_s": 3600.0}))
    assert ent.native_value == 12.0 and ent.extra_state_attributes["thermal"] == thermal
    await unload(hass, entry)


async def test_learning_pass_ticks_fast_and_capture_keeps_its_cadence(hass, config_dir, freezer):
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True})
    feature = await F.async_create(hass, rt)
    passes, captures = [], []

    async def fake_learn(days=None, force=False):
        passes.append(force)

    async def fake_capture():
        captures.append(1)

    feature.learner.learn_all = fake_learn       # type: ignore[method-assign]
    feature.learner.capture = fake_capture       # type: ignore[method-assign]
    try:
        for step in (25, 300, 300):
            freezer.tick(step)
            async_fire_time_changed(hass, dt_util.utcnow())
            await hass.async_block_till_done(wait_background_tasks=True)
            if step == 25:
                assert len(passes) == 1                     # first pass 20 s after setup
        # the feature tick now fires every ~5 min (FAST_REFIT_S); the per-panel hourly-vs-fast
        # cadence is gated inside learn_all (faked out here), so each due tick is one pass
        assert len(passes) == 3
        assert len(captures) == 3                           # the 5-s capture timer fired each step
        assert F.LIVE_S == P.FAST_REFIT_S == 300.0
        assert P.REFIT_S == 3600.0
    finally:
        await feature.async_unload()


async def test_zone_power_sensor_is_a_watt_input(hass, config_dir):
    zone = {"id": "z", "name": "Tent", "sensor_panel": "dp1", "device_panels": [],
            "external": [{"entity_id": "switch.mister", "role": "other"},
                         {"entity_id": "sensor.heater_power", "role": "other"}]}
    rt = _runtime(hass, {"ai_learn": True, "ai_store": True, "ai_zones": [zone]})
    hass.states.async_set("switch.mister", "off")
    hass.states.async_set("sensor.heater_power", "92.8", {"unit_of_measurement": "W"})
    feature = await F.async_create(hass, rt)
    try:
        c = feature.learner.classify("dp1", zone)
        assert c["devices"]["ext_1"]["effort"] == "switch"
        assert c["devices"]["ext_2"]["effort"] == "power"
        assert c["meta"]["ext_2"] == {"external": True, "role": "other",
                                      "entity_id": "sensor.heater_power", "unit": "W"}
        await feature.learner.capture()
        for watts in ("93.9", "90.1", "0.4", "0.6", "93.0"):      # jitter < 5 W is no new row
            hass.states.async_set("sensor.heater_power", watts, {"unit_of_measurement": "W"})
            await feature.learner.capture()
        got = await hass.async_add_executor_job(feature.store.samples, "dp1", ["temperature"])
        assert [s.outputs["ext_2"] for s in got] == [92.8, 0.4, 93.0]
    finally:
        await feature.async_unload()


async def test_recorder_path_reads_the_ambient_history_and_publishes_the_heat_model(
        hass, config_dir):
    sim = TS.simulate(4, 3)
    shift = time.time() - sim["t1"]
    fields = {("sensor", "temperature"): "20", ("sensor", "light_1_brightness"): "25"}
    zone = {"id": "z", "name": "Tent", "sensor_panel": "dp1", "device_panels": [],
            "external": [{"entity_id": "switch.mister", "role": "other"},
                         {"entity_id": "switch.fan", "role": "other"},
                         {"entity_id": "sensor.heater_power", "role": "other"}]}
    rt = _runtime(hass, {"ai_learn": True, "ai_zones": [zone],
                         "card_options": {MAC: {"ai_ambient_temp": "sensor.cellar"}}},
                  fields=fields)
    for e, v in (("switch.mister", "off"), ("switch.fan", "off"), ("sensor.heater_power", "0"),
                 ("sensor.cellar", "17")):
        hass.states.async_set(e, v, {"unit_of_measurement": "°C"} if e == "sensor.cellar" else {})
    s = sim["series"]
    onoff = lambda ser: [(t, "on" if v else "off") for t, v in ser]  # noqa: E731
    db = {"sensor.sf_dp1_temperature": s["temp"], "sensor.sf_dp1_light_1_brightness": s["light_1"],
          "switch.mister": onoff(s["mister"]), "switch.fan": onoff(s["fan"]),
          "sensor.heater_power": s["heater_w"], "sensor.cellar": s["ambient"]}
    db = {k: [(t + shift, str(v) if not isinstance(v, str) else v) for t, v in rows]
          for k, rows in db.items()}
    seen: list[list[str]] = []

    def fake_states(_hass, start, end, eids, **kw):
        seen.append(sorted(eids))
        return {e: _rec_rows([r for r in db.get(e, []) if start.timestamp() < r[0] < end.timestamp()])
                for e in eids if e in db}

    rec = SimpleNamespace(async_add_executor_job=hass.async_add_executor_job)
    published: list = []
    learner = P.Learner(hass, HubView(hass, rt), None, [zone],
                        lambda mac, body: published.append(json.loads(body)))
    with patch.object(P.history, "get_significant_states", fake_states), \
         patch.object(P, "get_instance", return_value=rec):
        res = await learner.learn_panel("dp1", MAC, days=10, zone=zone)
    assert "sensor.cellar" in seen[0]
    th = res["thermal"]
    assert th["status"] == "ok" and th["ambient"] == "sensor.cellar"
    assert th["heaters"] == ["ext_3"] and "ext_1+ext_2" in th["inputs"]
    assert th["loss_w_per_k"] == pytest.approx(TS.ua_steady(), rel=0.12)
    assert res["refit_s"] == 3600.0 and published[-1]["thermal"]["unit"] == "°C"
    parts = res["confidence_parts"]
    assert parts["temperature"]["source"] == "thermal"
    assert res["confidence"] == pytest.approx(
        100 * sum(p["score"] for p in parts.values()) / len(parts), abs=0.1)
