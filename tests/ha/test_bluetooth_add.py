"""Options "add a device over Bluetooth": give a controller its Wi-Fi without the vendor's app."""
from __future__ import annotations

import asyncio
import json
import logging
from datetime import timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant.config_entries import SOURCE_IGNORE
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr
from homeassistant.util import dt as dt_util

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import async_fire_time_changed
except ImportError:  # older cores
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        async_fire_time_changed,
    )

from custom_components.sf.core.bluetooth import advert, codec, setup
from custom_components.sf import async_remove_config_entry_device
from custom_components.sf.const import DOMAIN
from custom_components.sf.ha import bluetooth
from custom_components.sf.ha.services import loaded_runtime

from .kit import CB, CB_FRAME, CB_LC, connect, device, setup_entry, unload

SECRET = "correct horse \u00e4"
SEEN = bluetooth.Seen("0A:1B:2C:3D:4E:03", "SF-GGS-CB", advert.Advert(1004, CB_LC, True))


class Panel:
    """A display on the other end: joins a network when the password is right."""

    def __init__(self, on_join: Any = None) -> None:
        self.reader = codec.Decoder(1004)
        self.asked: list[dict[str, Any]] = []
        self.joined = False
        self.mute: set[str] = set()
        self.refuse = False
        self.on_join = on_join
        self.gone = False

    async def start_notify(self, _uuid: str, callback: Any) -> None:
        self.callback = callback

    async def disconnect(self) -> None:
        self.gone = True

    def report(self, data: dict[str, Any]) -> None:
        message = {"method": "getDevSta", "pid": CB, "uid": "u1", "code": 200, "data": data}
        for f in codec.encode(1004, json.dumps(message).encode()):
            self.callback(None, bytearray(f))

    async def write_gatt_char(self, _uuid: str, data: bytes, response: bool) -> None:
        for raw in self.reader.feed(data):
            request = json.loads(raw)
            self.asked.append(request)
            method = request["method"]
            if method in self.mute:
                continue
            code = 200
            if method == "setWifi":
                code = 400 if self.refuse else 200
                if request["params"] == {"ssid": "Tent", "pass": SECRET} and not self.refuse:
                    self.joined = True
                    if self.on_join:
                        self.on_join()
            blocks = {"ver": "3.23", "wifi": {"isConnect": int(self.joined)},
                      "mqtt": {"isConnect": 0}}
            answer = {"method": method, "msgId": request["msgId"], "pid": CB, "uid": "u1",
                      "code": code, "msg": "ok", "data": {"sys": blocks}}
            for f in codec.encode(1004, json.dumps(answer).encode()):
                self.callback(None, bytearray(f))


@pytest.fixture
def panel(monkeypatch: pytest.MonkeyPatch) -> Panel:
    it = Panel()

    async def _connect(_hass: Any, _seen: Any, _gone: Any) -> Panel:
        if it.mute == {"*"}:
            raise ConnectionError("no")
        it.gone = False
        return it

    monkeypatch.setattr(bluetooth, "connect", _connect)
    monkeypatch.setattr(bluetooth, "available", lambda _h: True)
    monkeypatch.setattr(bluetooth, "in_reach", lambda _h: {CB_LC: SEEN})
    monkeypatch.setattr(bluetooth, "BRIDGE_TIMEOUT", 0.05)
    monkeypatch.setattr(setup, "ANSWER_TIMEOUT", 0.05)
    monkeypatch.setattr(setup.Conversation.ask, "__defaults__", (None, 0.05))
    monkeypatch.setattr(setup, "POLL_EVERY", 0.01)
    monkeypatch.setattr(setup, "JOIN_TIMEOUT", 0.2)
    return it


async def _open(hass: HomeAssistant, entry: Any) -> Any:
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    assert "bluetooth_add" in flow["menu_options"]
    return await hass.config_entries.options.async_configure(
        flow["flow_id"], {"next_step_id": "bluetooth_add"})


async def _submit(hass: HomeAssistant, form: Any, password: str = SECRET, **more: Any) -> Any:
    step = await hass.config_entries.options.async_configure(
        form["flow_id"], {"device": CB_LC, "ssid": "Tent", "password": password, **more})
    if step["type"] != FlowResultType.SHOW_PROGRESS:
        return step
    assert step["progress_action"] in ("bluetooth_joining", "bluetooth_connecting")
    await hass.async_block_till_done()
    return await hass.config_entries.options.async_configure(form["flow_id"])


async def test_device_gets_its_wifi_and_reaches_the_bridge(
        hass: HomeAssistant, panel: Panel, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    entry = await setup_entry(hass)
    panel.on_join = lambda: connect(entry, CB)
    form = await _open(hass, entry)
    assert form["step_id"] == "bluetooth_add" and not form["errors"]
    done = await _submit(hass, form)
    assert done["type"] == FlowResultType.ABORT and done["reason"] == "bluetooth_added"
    assert [r["method"] for r in panel.asked[:3]] == ["getSysSta", "setDevTimezone", "setWifi"]
    zone = panel.asked[1]["params"]
    assert zone["timezone"] == hass.config.time_zone and zone["gmtoff"] == 0 and zone["UTC"] > 0
    assert panel.asked[1]["uid"] == "u1" and panel.asked[1]["pid"] == CB
    assert panel.gone and not entry.runtime_data.bluetooth._reserved
    assert SECRET not in caplog.text and SECRET not in str(entry.options)
    await unload(hass, entry)


async def test_joined_but_not_on_the_bridge(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    done = await _submit(hass, await _open(hass, entry))
    assert done["reason"] == "bluetooth_joined"
    await unload(hass, entry)


async def test_problems_return_to_the_form(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    form = await _open(hass, entry)
    assert (await _submit(hass, form, ssid="x" * 33))["errors"] == {"ssid": "bad_ssid"}
    assert (await _submit(hass, form, password="short"))["errors"] == {"password": "bad_password"}
    assert not panel.asked
    assert (await _submit(hass, form, password="wrong-password"))["errors"] == {
        "base": "ble_not_joined"}
    assert panel.gone
    panel.refuse = True
    assert (await _submit(hass, form))["errors"] == {"base": "ble_rejected"}
    panel.refuse, panel.mute = False, {"getSysSta"}
    assert (await _submit(hass, form))["errors"] == {"base": "ble_no_answer"}
    panel.mute = {"*"}
    assert (await _submit(hass, form))["errors"] == {"base": "ble_no_connection"}
    # An answer to setWifi can get lost while the device changes networks.
    panel.mute = {"setWifi"}
    assert (await _submit(hass, form))["errors"] == {"base": "ble_not_joined"}
    panel.mute = set()
    assert (await _submit(hass, form))["reason"] == "bluetooth_joined"
    await unload(hass, entry)


async def test_connected_devices_are_not_offered(hass: HomeAssistant, panel: Panel,
                                                 monkeypatch: pytest.MonkeyPatch) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    assert (await _open(hass, entry))["reason"] == "bluetooth_none_found"
    entry.runtime_data.hub.link_closed(link)
    assert (await _open(hass, entry))["type"] == FlowResultType.FORM
    monkeypatch.setattr(bluetooth, "available", lambda _h: False)
    assert (await _open(hass, entry))["reason"] == "no_bluetooth"
    await unload(hass, entry)


async def test_backup_connection_makes_way(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    backup = entry.runtime_data.bluetooth
    ended: list[str] = []

    async def _held() -> None:
        try:
            await hass.loop.create_future()
        finally:
            ended.append("backup")

    task = hass.async_create_background_task(_held(), "held")
    backup._links[CB_LC] = task
    await hass.async_block_till_done()
    async with backup.reserve(CB_LC):
        assert ended == ["backup"] and CB_LC in backup._reserved
    assert not backup._reserved
    await unload(hass, entry)


@pytest.mark.parametrize(("states", "ok"), [
    ([(1, 900), (1, 903), (0, None), (1, 2)], True),         # let go of the old network, then joined
    ([(1, 900), (1, 903), (1, 1)], True),                    # quicker than we asked
    ([(1, 900), (1, 903), (1, 906)], False),                 # still on the old one
])
async def test_change_of_network(monkeypatch: pytest.MonkeyPatch, states: list[Any],
                                 ok: bool) -> None:
    monkeypatch.setattr(setup, "POLL_EVERY", 0.001)
    monkeypatch.setattr(setup, "JOIN_TIMEOUT", 0.05)
    left = list(states)

    async def ask(method: str, _params: Any = None) -> dict[str, Any]:
        if method != "getSysSta":
            return {"code": 200}
        wifi, since = left.pop(0) if len(left) > 1 else left[0]
        mqtt = {"isConnect": int(since is not None), "connectTime": since}
        return {"code": 200, "data": {"sys": {"wifi": {"isConnect": wifi}, "mqtt": mqtt}}}

    talk: Any = SimpleNamespace(ask=ask)
    if ok:
        await setup.join_wifi(talk, "Tent", SECRET, {})
    else:
        with pytest.raises(setup.SetupError, match="not_joined"):
            await setup.join_wifi(talk, "Tent", SECRET, {})


async def _until(true: Any) -> None:
    for _ in range(200):
        if true():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("did not happen")


def _offers(hass: HomeAssistant) -> list[Any]:
    return [f for f in hass.config_entries.flow.async_progress_by_handler(DOMAIN)]


async def _look(hass: HomeAssistant, entry: Any) -> list[Any]:
    entry.runtime_data.bluetooth.offer_new()
    await hass.async_block_till_done()
    return _offers(hass)


async def test_new_device_is_discovered_and_added(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    panel.on_join = lambda: connect(entry, CB)
    (offer,) = await _look(hass, entry)
    assert offer["step_id"] == "bluetooth_add"
    assert offer["context"]["title_placeholders"] == {"name": "SF Display Panel 4E01"}
    assert len(await _look(hass, entry)) == 1                   # offered once
    step = await hass.config_entries.flow.async_configure(
        offer["flow_id"], {"ssid": "Tent", "password": "short"})
    assert step["errors"] == {"password": "bad_password"}
    assert [str(k) for k in step["data_schema"].schema] == ["ssid", "password", "no_wifi"]
    step = await hass.config_entries.flow.async_configure(
        offer["flow_id"], {"ssid": "Tent", "password": SECRET})
    assert step["type"] == FlowResultType.SHOW_PROGRESS
    await hass.async_block_till_done()
    done = await hass.config_entries.flow.async_configure(offer["flow_id"])
    assert done["type"] == FlowResultType.ABORT and done["reason"] == "bluetooth_added"
    assert len(hass.config_entries.async_entries(DOMAIN)) == 1
    assert await _look(hass, entry) == []
    await unload(hass, entry)


async def test_new_device_without_any_wifi(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)                              # the backup switch is off
    backup = entry.runtime_data.bluetooth
    (offer,) = await _look(hass, entry)
    step = await hass.config_entries.flow.async_configure(offer["flow_id"], {"no_wifi": True})
    assert step["type"] == FlowResultType.SHOW_PROGRESS
    assert step["progress_action"] == "bluetooth_connecting"
    await _until(lambda: backup.connected)
    for _ in range(3):
        panel.report(CB_FRAME)
    await hass.async_block_till_done()
    await _until(lambda: not backup._reserved)
    done = await hass.config_entries.flow.async_configure(offer["flow_id"])
    assert done["type"] == FlowResultType.ABORT and done["reason"] == "bluetooth_only_added"
    assert backup.serves(CB_LC) and backup.only == {CB_LC} and not backup._reserved
    assert "setWifi" not in [r["method"] for r in panel.asked]
    assert backup.known(CB_LC) and hass.states.get("sensor.sf_dp1_temperature") is not None
    assert await _look(hass, entry) == []

    await unload(hass, entry)                                    # a restart: back at once
    assert entry.options["bluetooth_only"] == [CB_LC]
    assert await hass.config_entries.async_setup(entry.entry_id)
    backup = entry.runtime_data.bluetooth
    backup.look()
    await _until(lambda: backup.connected)

    form = await _open(hass, entry)                              # it can still get a Wi-Fi
    assert form["type"] == FlowResultType.FORM
    done = await _submit(hass, form)
    assert done["reason"] == "bluetooth_joined" and backup.only == set()
    await unload(hass, entry)


async def test_bluetooth_only_that_fails_is_not_kept(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    panel.mute = {"*"}
    step = await _submit(hass, await _open(hass, entry), no_wifi=True)
    assert step["errors"] == {"base": "ble_no_connection"}
    assert entry.runtime_data.bluetooth.only == set() and not entry.runtime_data.bluetooth._links
    assert (await _submit(hass, step, ssid="", no_wifi=False))["errors"] == {"ssid": "bad_ssid"}
    await unload(hass, entry)


async def test_deleting_a_bluetooth_only_device_ends_it(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass, options={"bluetooth_only": [CB_LC]})
    backup = entry.runtime_data.bluetooth
    backup.look()
    await _until(lambda: backup.connected)
    for _ in range(3):
        panel.report(CB_FRAME)
    await hass.async_block_till_done()
    known = entry.runtime_data.entities.dev_by_ident(f"ggs_{CB_LC}")
    assert await async_remove_config_entry_device(hass, entry, known)
    dr.async_get(hass).async_remove_device(known.id)
    await hass.async_block_till_done()
    await _until(lambda: not backup.connected)
    assert backup.only == set()
    backup.look()
    assert not backup._links
    await unload(hass, entry)


async def test_looks_every_minute_until_unloaded(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    assert _offers(hass) == []
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=61))
    await hass.async_block_till_done(wait_background_tasks=True)
    (offer,) = _offers(hass)
    hass.config_entries.flow.async_abort(offer["flow_id"])
    await unload(hass, entry)
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=200))
    await hass.async_block_till_done()
    assert _offers(hass) == []


async def test_offer_goes_away_when_added_another_way(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    assert len(await _look(hass, entry)) == 1
    link = await device(hass, entry, CB)
    assert await _look(hass, entry) == []
    entry.runtime_data.hub.link_closed(link)                     # off Wi-Fi, but not new
    assert await _look(hass, entry) == []
    await unload(hass, entry)


async def test_working_devices_elsewhere_are_not_offered(
        hass: HomeAssistant, panel: Panel, monkeypatch: pytest.MonkeyPatch) -> None:
    entry = await setup_entry(hass)
    there = bluetooth.Seen(SEEN.address, SEEN.name, advert.Advert(1004, CB_LC, True, True))
    monkeypatch.setattr(bluetooth, "in_reach", lambda _h: {CB_LC: there})
    assert await _look(hass, entry) == []
    form = await _open(hass, entry)                              # Configure still lists it
    assert form["type"] == FlowResultType.FORM
    await unload(hass, entry)


async def test_ignored_device_stays_ignored(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    await _look(hass, entry)
    await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_IGNORE}, data={"unique_id": CB_LC, "title": "Panel"})
    await hass.async_block_till_done()
    assert await _look(hass, entry) == []
    (ignored,) = [e for e in hass.config_entries.async_entries(DOMAIN) if e is not entry]
    assert ignored.source == SOURCE_IGNORE
    assert loaded_runtime(hass) is entry.runtime_data            # services find the bridge
    form = await _open(hass, entry)                              # and it can still be added
    assert form["type"] == FlowResultType.FORM
    await hass.config_entries.async_remove(ignored.entry_id)     # "stop ignoring"
    assert len(await _look(hass, entry)) == 1
    await unload(hass, entry)


async def test_form_names_a_known_device_and_keeps_saved_logins_out(
        hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    entry.runtime_data.hub.link_closed(link)
    known = entry.runtime_data.entities.dev_by_ident(f"ggs_{CB_LC}")
    dr.async_get(hass).async_update_device(known.id, name_by_user="Bench panel")
    form = await _open(hass, entry)
    fields = {str(k): v for k, v in form["data_schema"].schema.items()}
    assert [o["label"] for o in fields["device"].config["options"]] == ["Bench panel"]
    assert fields["password"].config["autocomplete"] == "new-password"
    await unload(hass, entry)


async def test_deleted_device_is_offered_again(hass: HomeAssistant, panel: Panel) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB)
    entry.runtime_data.hub.link_closed(link)
    assert await _look(hass, entry) == []
    reg = dr.async_get(hass)
    for dev in dr.async_entries_for_config_entry(reg, entry.entry_id):
        if any(i[1].startswith(f"ggs_{CB_LC}") for i in dev.identifiers):
            assert await async_remove_config_entry_device(hass, entry, dev)
            reg.async_remove_device(dev.id)
    await hass.async_block_till_done()
    assert len(await _look(hass, entry)) == 1
    await unload(hass, entry)
