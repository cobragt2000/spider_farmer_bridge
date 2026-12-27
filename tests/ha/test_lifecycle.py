"""Entry lifecycle: reloads without leaks, bind failure -> retry, live options."""
from __future__ import annotations

import asyncio
import socket

from homeassistant.components.sensor import async_update_suggested_units
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, State

try:
    from pytest_homeassistant.common import mock_restore_cache
except ImportError:
    from pytest_homeassistant_custom_component.common import mock_restore_cache  # type: ignore[no-redef]

from custom_components.sf.const import CONF_STRIP_SENSORS

from .kit import CB, CB_LC, STRIP, STRIP_FRAME, STRIP_LC, device, make_entry, setup_entry, unload


def _sf_tasks() -> set[str]:
    return {t.get_name() for t in asyncio.all_tasks() if not t.done()
            and t.get_name().startswith(("sf-",))}


async def test_reload_three_times_leaks_nothing(hass: HomeAssistant) -> None:
    """ items 3 and 4: listeners and tasks of a reloaded entry are gone."""
    entry = make_entry(options={CONF_STRIP_SENSORS: {STRIP_LC: {
        "source": "external", "temp": "sensor.ext_t", "humi": "sensor.ext_h"}}})
    hass.states.async_set("sensor.ext_t", "21.0", {"unit_of_measurement": "°C"})
    hass.states.async_set("sensor.ext_h", "55")
    await setup_entry(hass, entry)
    await device(hass, entry, STRIP, STRIP_FRAME)
    old_runtimes = []
    counts = []
    for _ in range(3):
        old_runtimes.append(entry.runtime_data)
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        await device(hass, entry, STRIP, STRIP_FRAME)
        counts.append(dict(hass.bus.async_listeners()))
    # after the first reload a preserve snapshot exists (+2 registry listeners); then stable
    assert counts[0] == counts[1] == counts[2]
    for rt in old_runtimes:
        assert rt.stopped
        assert rt.adapter.listener_count() == 0
        assert not rt.mirror._cancels
        assert rt.hub.sessions == {}
        assert len(rt.hub._tasks) == 0
    # the external sensor feeds exactly one mirror
    calls: list[str] = []
    rt = entry.runtime_data
    orig = rt.mirror.publish
    rt.mirror.publish = lambda *a: (calls.append("x"), orig(*a))  # type: ignore[method-assign]
    hass.states.async_set("sensor.ext_t", "22.0", {"unit_of_measurement": "°C"})
    await hass.async_block_till_done()
    assert hass.states.get("sensor.sf_ac5_temperature").state == "22.00"
    assert calls == ["x"]
    await unload(hass, entry)
    assert not _sf_tasks()


async def test_bind_failure_is_retried(hass: HomeAssistant) -> None:
    """A taken port raises ConfigEntryNotReady (the original code returned False)."""
    with socket.socket() as blocker:
        blocker.bind(("0.0.0.0", 0))
        blocker.listen()
        port = blocker.getsockname()[1]
        entry = make_entry(listen_port=port)
        entry.add_to_hass(hass)
        await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.SETUP_RETRY
        assert entry.runtime_data.stopped
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    await unload(hass, entry)


async def test_listen_port_change_reloads(hass: HomeAssistant) -> None:
    """Changing the port in the options rebinds (the original code ignored it)."""
    entry = await setup_entry(hass)
    first = entry.runtime_data
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    hass.config_entries.async_update_entry(entry, options={**entry.options, "listen_port": port})
    await hass.async_block_till_done()
    assert entry.runtime_data is not first
    assert entry.runtime_data.transport.sockets[0][1] == port
    await unload(hass, entry)


async def test_runtime_option_writes_do_not_reapply(hass: HomeAssistant) -> None:
    """Slot assignment etc. write the options without re-running the live appliers."""
    entry = await setup_entry(hass)
    rt = entry.runtime_data
    applied: list[str] = []
    rt.mirror.apply = lambda *_: applied.append("mirror")  # type: ignore[method-assign]
    rt.control.apply_smart = lambda *_: applied.append("smart")  # type: ignore[method-assign]
    await device(hass, entry, CB)
    assert entry.options["device_slots"] == {"0a1b2c3d4e01": "dp1"}
    assert applied == []
    await unload(hass, entry)


async def test_allow_control_applies_live(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    rt = entry.runtime_data
    assert not rt.allow_control
    hass.config_entries.async_update_entry(entry, options={**entry.options, "allow_control": True})
    await hass.async_block_till_done()
    assert entry.runtime_data is rt and rt.allow_control
    await unload(hass, entry)


async def test_everything_follows_a_changed_unit_system(hass: HomeAssistant) -> None:
    """The cards follow Home Assistant's unit at once. The integration kept the old one until a restart, so
    a target of 25 °C typed after the change was sent to the device as 25 °F."""
    entry = await setup_entry(hass)
    await device(hass, entry)
    before = entry.runtime_data
    offset = "number.sf_dp1_leaf_offset"
    await hass.services.async_call("number", "set_value", {"entity_id": offset, "value": -2.0}, blocking=True)
    await hass.config.async_update(time_zone="Europe/Berlin")            # another setting: no reload
    await hass.async_block_till_done()
    assert entry.runtime_data is before
    for system, unit, value in (("us_customary", "°F", "-3.6"), ("metric", "°C", "-2.0")):
        await hass.config.async_update(unit_system=system)
        async_update_suggested_units(hass)           # "Update the unit of all sensors" in the settings
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
        await device(hass, entry)
        assert entry.runtime_data.unit.value == unit
        state = hass.states.get(offset)
        assert (state.state, state.attributes["unit_of_measurement"]) == (value, unit)
        temps = [s for s in hass.states.async_all(("number", "sensor"))
                 if s.attributes.get("unit_of_measurement") in ("°C", "°F")]
        assert temps and [s.entity_id for s in temps if s.attributes["unit_of_measurement"] != unit] == []
    await unload(hass, entry)


async def test_every_number_comes_back_after_a_restart(hass: HomeAssistant, caplog) -> None:
    """Also those without a unit: fan oscillation failed to load with a saved state."""
    entry = await setup_entry(hass)
    await device(hass, entry)
    numbers = {s.entity_id for s in hass.states.async_all("number")}
    assert "unit_of_measurement" not in hass.states.get("number.sf_dp1_fan_oscillation").attributes
    assert await hass.config_entries.async_unload(entry.entry_id)
    mock_restore_cache(hass, [State(e, "2", {"sf_device": CB_LC}) for e in numbers])
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert "Error adding entity" not in caplog.text
    assert {s.entity_id for s in hass.states.async_all("number")} == numbers
    assert hass.states.get("number.sf_dp1_fan_oscillation").state == "2"
    await unload(hass, entry)
