"""Entry lifecycle: reloads without leaks, bind failure -> retry, live options."""
from __future__ import annotations

import asyncio
import socket

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant

from custom_components.sf.const import CONF_STRIP_SENSORS

from .kit import CB, STRIP, STRIP_FRAME, STRIP_LC, device, make_entry, setup_entry, unload


def _sf_tasks() -> set[str]:
    return {t.get_name() for t in asyncio.all_tasks() if not t.done()
            and t.get_name().startswith(("sf-",))}


async def test_reload_three_times_leaks_nothing(hass: HomeAssistant) -> None:
    """analyse/2 §5 items 3 and 4: listeners and tasks of a reloaded entry are gone."""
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
    """A taken port raises ConfigEntryNotReady (the baseline returned False, §5 item 4)."""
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
    """Changing the port in the options rebinds (the baseline ignored it, §5 item 4)."""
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
    """Slot assignment etc. write the options without re-running the live appliers (§5 item 5)."""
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
