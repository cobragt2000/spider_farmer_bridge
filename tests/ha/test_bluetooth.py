"""Bluetooth as the second connection of known devices, and its switch in the options."""
from __future__ import annotations

import asyncio
import contextlib
import json
import sys
from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant import components
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType

from custom_components.sf import config_flow
from custom_components.sf.core.bluetooth import advert, codec
from custom_components.sf.ha import bluetooth

from .kit import CB, CB_FRAME, CB_LC, connect, device, frame, setup_entry, unload

SEEN = bluetooth.Seen("0A:1B:2C:3D:4E:03", "SF-GGS-CB", advert.Advert(1004, CB_LC, True, True), -71)


class Client:
    """bleak's client: records what is written and can notify."""

    def __init__(self) -> None:
        self.reader = codec.Decoder(1004)
        self.got: list[dict[str, Any]] = []
        self.gone = False

    async def start_notify(self, uuid: str, callback: Any) -> None:
        assert uuid == codec.NOTIFY_UUID
        self.callback = callback

    async def write_gatt_char(self, uuid: str, data: bytes, response: bool) -> None:
        assert uuid == codec.WRITE_UUID and response
        self.got += [json.loads(m) for m in self.reader.feed(data)]

    async def disconnect(self) -> None:
        self.gone = True

    def say(self, method: str, data: Any) -> None:
        message = {"method": method, "pid": CB, "uid": "u1", "code": 200, "msg": "ok", "data": data}
        for f in codec.encode(1004, json.dumps(message).encode()):
            self.callback(None, bytearray(f))


@pytest.fixture
def radio(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    """An adapter that hears the display; ``fail`` makes connections fail."""
    state = SimpleNamespace(clients=[], heard={CB_LC: SEEN}, fail=False, tries=0)

    async def _connect(_hass: Any, seen: Any, on_disconnect: Any) -> Client:
        state.tries += 1
        if state.fail:
            raise ConnectionError("no")
        client = Client()
        client.drop = on_disconnect
        state.clients.append(client)
        return client

    monkeypatch.setattr(bluetooth, "in_reach", lambda _hass: state.heard)
    monkeypatch.setattr(bluetooth, "connect", _connect)
    monkeypatch.setattr(bluetooth, "LOOK_EVERY", 3600)       # the tests look themselves
    monkeypatch.setattr(bluetooth, "START_WAIT", 0)
    return state


class Time:
    def __init__(self, hub: Any) -> None:
        self.at = hub._clock()
        hub._clock = lambda: self.at


async def _look(hass: HomeAssistant, entry: Any) -> None:
    entry.runtime_data.bluetooth.look()
    for _ in range(5):
        await hass.async_block_till_done(wait_background_tasks=False)


async def test_a_device_without_wifi_is_served_over_bluetooth(hass: HomeAssistant,
                                                              radio: SimpleNamespace) -> None:
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    link = await device(hass, entry, CB)
    rt = entry.runtime_data
    clock = Time(rt.hub)
    temp = "sensor.sf_dp1_temperature"
    await _look(hass, entry)
    assert radio.tries == 0 and not rt.bluetooth.connected       # on Wi-Fi: hands off

    rt.hub.link_closed(link)
    await _look(hass, entry)
    clock.at += bluetooth.WAIT - 1
    await _look(hass, entry)
    assert radio.tries == 0                                      # it may only be restarting
    clock.at += 2
    await _look(hass, entry)
    assert rt.bluetooth.connected == {CB_LC} and radio.tries == 1
    radio.clients[0].say("getDevSta", {**CB_FRAME, "sensor": {"temp": 10.0}})
    await hass.async_block_till_done()
    assert float(hass.states.get(temp).state) in (10.0, 50.0)    # in the unit of the test core
    await _look(hass, entry)
    assert radio.tries == 1                                      # one connection, kept
    entry.runtime_data.discovery.apply_alarm_settings(CB_LC, {})
    await hass.async_block_till_done()
    alarms = "sensor.sf_dp1_alarm_settings"
    assert hass.states.get(alarms).attributes["bluetooth_online"] is True     # for the cards
    assert hass.states.get(alarms).attributes["bluetooth_rssi"] == -71

    back = connect(entry, CB)
    await hass.async_block_till_done()
    assert hass.states.get(alarms).attributes["bluetooth_online"] is False
    assert "bluetooth_rssi" not in hass.states.get(alarms).attributes
    await _look(hass, entry)
    assert radio.clients[0].gone and not rt.bluetooth.connected
    assert rt.hub.sessions[CB_LC].link is back
    frame(entry, back, "getDevSta", {**CB_FRAME, "sensor": {"temp": 20.0}})
    await hass.async_block_till_done()
    assert float(hass.states.get(temp).state) in (20.0, 68.0)
    await unload(hass, entry)


async def test_a_known_device_works_without_wifi_after_a_restart(hass: HomeAssistant,
                                                                 radio: SimpleNamespace) -> None:
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    await device(hass, entry, CB)
    await unload(hass, entry)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=False)
    rt = entry.runtime_data
    clock = Time(rt.hub)
    await _look(hass, entry)
    clock.at += bluetooth.WAIT + 1
    await _look(hass, entry)
    assert rt.bluetooth.connected == {CB_LC} and not rt.bluetooth.on_wifi(CB_LC)
    radio.clients[0].say("getDevSta", {**CB_FRAME, "sensor": {"temp": 10.0}})
    await hass.async_block_till_done()
    assert float(hass.states.get("sensor.sf_dp1_temperature").state) in (10.0, 50.0)
    await unload(hass, entry)


async def test_after_a_start_wifi_gets_its_time(hass: HomeAssistant, radio: SimpleNamespace,
                                                monkeypatch: pytest.MonkeyPatch) -> None:
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    await device(hass, entry, CB)
    await unload(hass, entry)
    monkeypatch.setattr(bluetooth, "START_WAIT", 240)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=False)
    clock = Time(entry.runtime_data.hub)
    await _look(hass, entry)
    clock.at += 230
    await _look(hass, entry)
    assert radio.tries == 0
    clock.at += 15
    await _look(hass, entry)
    assert radio.tries == 1
    await unload(hass, entry)


@pytest.mark.parametrize("back", [True, False])
async def test_a_hanging_connection_does_not_hold_up_the_others(
        hass: HomeAssistant, radio: SimpleNamespace, monkeypatch: pytest.MonkeyPatch,
        back: bool) -> None:
    """A connection hangs for good, cancelled or not; its device may be back on Wi-Fi."""
    other = bluetooth.Seen("0A:1B:2C:3D:4E:09", "SF-GGS-CB", advert.Advert(1004, "0a1b2c3d4e07", True))
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    rt = entry.runtime_data
    first = await device(hass, entry, CB)
    second = await device(hass, entry, "0A1B2C3D4E07")
    clock = Time(rt.hub)
    radio.heard = {CB_LC: SEEN, other.advert.mac: other}
    good, free, asked, late = bluetooth.connect, asyncio.Event(), [], Client()

    async def _connect(_hass: Any, seen: Any, gone: Any) -> Any:
        asked.append(seen.advert.mac)
        if len(asked) > 1:
            return await good(_hass, seen, gone)
        while not free.is_set():
            with contextlib.suppress(asyncio.CancelledError):
                await free.wait()
        return late

    monkeypatch.setattr(bluetooth, "connect", _connect)
    monkeypatch.setattr(bluetooth, "CONNECT_TIMEOUT", 0.05)
    rt.hub.link_closed(first)
    rt.hub.link_closed(second)
    await _look(hass, entry)
    clock.at += bluetooth.WAIT + 1
    await _look(hass, entry)
    assert len(asked) == 1 and len(rt.bluetooth._links) == 2     # one after the other
    hung = asked[0]
    if back:
        connect(entry, hung.upper())
    await _look(hass, entry)
    await asyncio.sleep(0.1)
    await _look(hass, entry)
    waiting = ({CB_LC, other.advert.mac} - {hung}).pop()
    assert asked == [hung, waiting] and rt.bluetooth.connected == {waiting}
    assert rt.bluetooth.on_wifi(hung) is back and set(rt.bluetooth._links) == {waiting}
    assert not late.gone
    free.set()                                                   # it connects after all: not kept
    for _ in range(10):
        await asyncio.sleep(0)
    assert late.gone and rt.bluetooth.connected == {waiting}
    await unload(hass, entry)


async def test_a_device_back_on_wifi_while_it_waits_is_left_alone(
        hass: HomeAssistant, radio: SimpleNamespace) -> None:
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    rt = entry.runtime_data
    link = await device(hass, entry, CB)
    clock = Time(rt.hub)
    rt.hub.link_closed(link)
    await _look(hass, entry)
    clock.at += bluetooth.WAIT + 1
    async with rt.bluetooth._connecting:                         # another device is connected
        await _look(hass, entry)
        back = connect(entry, CB)
    await _look(hass, entry)
    assert radio.tries == 0 and rt.hub.sessions[CB_LC].link is back
    await unload(hass, entry)


async def test_failed_connections_are_retried_with_pauses(hass: HomeAssistant,
                                                          radio: SimpleNamespace) -> None:
    entry = await setup_entry(hass, options={"bluetooth_backup": True})
    entry.runtime_data.hub.link_closed(await device(hass, entry, CB))
    clock = Time(entry.runtime_data.hub)
    radio.fail = True
    await _look(hass, entry)
    clock.at += bluetooth.WAIT + 1
    for n, pause in enumerate((*bluetooth.RETRY, bluetooth.RETRY[-1]), 1):
        await _look(hass, entry)
        assert radio.tries == n
        clock.at += pause - 1
        await _look(hass, entry)
        assert radio.tries == n
        clock.at += 2
    radio.heard = {}
    await _look(hass, entry)
    assert radio.tries == n                                      # out of reach: no attempt
    await unload(hass, entry)


async def test_switch_applies_live_and_unload_disconnects(hass: HomeAssistant,
                                                          radio: SimpleNamespace) -> None:
    entry = await setup_entry(hass)
    rt = entry.runtime_data
    assert rt.bluetooth._loop is None                            # off by default
    rt.hub.link_closed(await device(hass, entry, CB))
    clock = Time(rt.hub)
    options = dict(entry.options)
    hass.config_entries.async_update_entry(entry, options={**options, "bluetooth_backup": True})
    await _look(hass, entry)
    assert rt is entry.runtime_data and rt.bluetooth._loop is not None
    clock.at += bluetooth.WAIT + 1
    await _look(hass, entry)
    assert rt.bluetooth.connected
    hass.config_entries.async_update_entry(entry, options={**options, "bluetooth_backup": False})
    await _look(hass, entry)
    assert radio.clients[0].gone and not rt.bluetooth.connected and CB_LC not in rt.hub.sessions
    hass.config_entries.async_update_entry(entry, options={**options, "bluetooth_backup": True})
    await _look(hass, entry)
    clock.at += bluetooth.WAIT + 1
    await _look(hass, entry)
    assert len(radio.clients) == 2
    await unload(hass, entry)
    assert radio.clients[1].gone


async def test_needs_bluetooth_in_home_assistant(hass: HomeAssistant,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    assert not bluetooth.available(hass) and bluetooth.in_reach(hass) == {}
    entry = await setup_entry(hass)
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    form = await hass.config_entries.options.async_configure(flow["flow_id"],
                                                             {"next_step_id": "settings"})
    data = {k.schema: (k.default() if callable(k.default) else k.default)
            for k in form["data_schema"].schema}
    assert data["bluetooth_backup"] is False
    order = list(data)                                       # with the other connection settings
    assert order.index("upstream_port") + 1 == order.index("bluetooth_backup")
    data["bluetooth_backup"] = True
    refused = await hass.config_entries.options.async_configure(form["flow_id"], data)
    assert refused["errors"] == {"bluetooth_backup": "no_bluetooth"}
    monkeypatch.setattr(config_flow, "bluetooth_available", lambda _hass: True)
    done = await hass.config_entries.options.async_configure(form["flow_id"], data)
    assert done["type"] == FlowResultType.CREATE_ENTRY and entry.options["bluetooth_backup"] is True
    await unload(hass, entry)


async def test_reach_comes_from_home_assistants_bluetooth(hass: HomeAssistant,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    # Its libraries are not installed for the tests: a stand-in with the functions used.
    scanners = [1]
    data = {0xFFFF: bytes.fromhex("ec030b0a1b2c3d4e0100000000010000")}
    fake = SimpleNamespace(
        async_scanner_count=lambda _h, connectable: scanners[0],
        async_discovered_service_info=lambda _h, connectable: [
            SimpleNamespace(name="Lamp", address="00:00:00:00:00:01", manufacturer_data={}),
            SimpleNamespace(name=SEEN.name, address=SEEN.address, manufacturer_data=data,
                            rssi=SEEN.rssi)])
    monkeypatch.setitem(sys.modules, "homeassistant.components.bluetooth", fake)
    monkeypatch.setattr(components, "bluetooth", fake, raising=False)
    hass.config.components.add("bluetooth")
    assert bluetooth.in_reach(hass) == {CB_LC: SEEN}
    scanners[0] = 0
    assert bluetooth.in_reach(hass) == {}
