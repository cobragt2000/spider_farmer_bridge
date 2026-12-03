"""sf_alarm / sf_oplog without replay, and the setup-time migrations."""
from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from custom_components.sf.const import DOMAIN
from custom_components.sf.ha import migrations

from .kit import CB, CB_LC, device, frame, isolate, make_entry, setup_entry, unload


def _alarm(i: int, epoch: int) -> dict[str, Any]:
    return {"id": i, "epoch": epoch, "devType": 1, "alarmType": 1}


async def test_alarm_events_fire_only_for_new_entries(hass: HomeAssistant) -> None:
    events: list[Any] = []
    hass.bus.async_listen("sf_alarm", lambda e: events.append(e.data))
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    frame(entry, link, "getAlarmLog", {"list": [_alarm(1, 1000), _alarm(2, 2000)]})
    await hass.async_block_till_done()
    assert events == []                       # first batch after a (re)start: no replay
    st = hass.states.get("sensor.sf_dp1_alarms")
    assert st.attributes["count"] == 2 and st.state.startswith("1970-01-01T00:33:20")
    frame(entry, link, "getAlarmLog", {"list": [_alarm(2, 2000), _alarm(3, 3000)]})
    await hass.async_block_till_done()
    assert [e["id"] for e in events] == [3]
    assert set(events[0]) == {"mac", "id", "epoch", "time", "devType", "device", "alarmType",
                              "alarm"}
    assert events[0]["mac"] == CB_LC
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    link = await device(hass, entry, CB)
    frame(entry, link, "getAlarmLog", {"list": [_alarm(4, 4000)]})
    await hass.async_block_till_done()
    assert [e["id"] for e in events] == [3]   # first batch of the new run seeds again
    await unload(hass, entry)


async def test_oplog_drives_dehumidifier_and_fires(hass: HomeAssistant) -> None:
    events: list[Any] = []
    hass.bus.async_listen("sf_oplog", lambda e: events.append(e.data))
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    frame(entry, link, "getDevOpLog", {"list": [{"id": 1, "epoch": 10, "devType": 26,
                                                 "opType": 1}]})
    await hass.async_block_till_done()
    assert hass.states.get("switch.sf_dp1_dehumidifier").state == "on"
    frame(entry, link, "getDevOpLog", {"list": [{"id": 2, "epoch": 20, "devType": 26,
                                                 "opType": 2}]})
    await hass.async_block_till_done()
    st = hass.states.get("switch.sf_dp1_dehumidifier")
    assert st.state == "off" and st.attributes["offline"] is True
    assert [e["id"] for e in events] == [2]
    await unload(hass, entry)


async def test_migrations_are_idempotent_and_versioned(hass: HomeAssistant) -> None:
    entry = make_entry(options={"device_slots": {CB_LC: "cb1"}, "diagnostic_log": True,
                                "diagnostic_log_path": "sf_bridge/diagnostic.log",
                                "card_options": {CB_LC: {"hide_light2": "1"}},
                                "timelapse_camera": "camera.tent"})
    isolate(hass)
    entry.add_to_hass(hass)
    dev = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, f"ggs_{CB_LC}")},
        name="SF Control Box 4E01", model="Control Box")
    reg = er.async_get(hass)
    reg.async_get_or_create("sensor", DOMAIN, f"ggs_{CB_LC}_temperature",
                            suggested_object_id="sf_cb1_temperature", config_entry=entry,
                            device_id=dev.id)
    for domain, uid in (("sensor", f"ggs_{CB_LC}_cal_air_temp"), ("sensor", f"ggs_{CB_LC}_oplog"),
                        ("select", f"ggs_{CB_LC}_dehumidifier_gear"),
                        ("select", f"ggs_{CB_LC}_display_off"),
                        ("text", f"ggs_{CB_LC}_apply"),
                        ("sensor", f"ggs_{CB_LC}_soil_aa_cal_temperature")):
        reg.async_get_or_create(domain, DOMAIN, uid, config_entry=entry, device_id=dev.id)
    for _ in range(2):
        for _version, fn in migrations.MIGRATIONS:
            fn(hass, entry)
        await migrations.async_run(hass, entry, ai_enabled=False)
    opts = entry.options
    assert opts["device_slots"] == {CB_LC: "dp1"}
    assert opts["naming_scheme_dp_ac"] is True and opts["soil_cal_slot_reconcile_v1"] is True
    assert opts["diagnostic_log_per_boot"] is True and "diagnostic_log" not in opts
    assert opts["diagnostic_log_path"] == "sf/logs/diagnostic.log"
    assert opts["components"] == {CB_LC: {"light2": False}}
    assert list(opts["timelapse_instances"]) == ["tent"]
    assert reg.async_get("sensor.sf_dp1_temperature") is not None
    left = {e.unique_id for e in er.async_entries_for_config_entry(reg, entry.entry_id)}
    assert left == {f"ggs_{CB_LC}_temperature"}
    device_entry = dr.async_get(hass).async_get(dev.id)
    assert (device_entry.name, device_entry.model) == ("SF Display Panel 4E01", "Display Panel")
