"""Options flow steps, the card registration and the diagnostic log."""
from __future__ import annotations

import json
import re
from pathlib import Path

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL, UrlManager
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import entity_registry as er

from custom_components.sf import config_flow
from custom_components.sf.core.wire import mqtt
from custom_components.sf.ha import frontend
from custom_components.sf.ha.diag import BOOT_STAMP, _j, per_boot_path
from tests.core.hubkit import FakeLink

from .kit import CB, CB_FRAME, CB_LC, device, frame, quiet, setup_entry, unload

# A CAPTURE/INJECT entry of the integration's own diagnostic log:
# "<date> <time> INFO|DEBUG CAPTURE|INJECT [<type>] (<method> full=)?{json}".
LINE = re.compile(r"^(\S+ \S+) (?:INFO|DEBUG) (CAPTURE|INJECT)\s+\[(\w+)\] (?:(\w+) full=)?(\{.*\})\s*$")

CB2 = "0A1B2C3D4E02"
SOIL = {**CB_FRAME, "sensors": [{"id": "AA11", "tempSoil": 20.0, "mst_fw_ver": 3}]}


async def _menu(hass: HomeAssistant, entry_id: str, step: str) -> dict:
    flow = await hass.config_entries.options.async_init(entry_id)
    assert flow["type"] == FlowResultType.MENU
    return await hass.config_entries.options.async_configure(flow["flow_id"],
                                                             {"next_step_id": step})


async def test_settings_step_merges_and_applies_live(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    await device(hass, entry, CB)
    form = await _menu(hass, entry.entry_id, "settings")
    data = {k.schema: (k.default() if callable(k.default) else k.default)
            for k in form["data_schema"].schema}
    data["allow_control"] = True
    done = await hass.config_entries.options.async_configure(form["flow_id"], data)
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options["device_slots"] == {CB_LC: "dp1"}     # merged, not replaced
    assert entry.runtime_data.allow_control
    await unload(hass, entry)


async def test_mappings_swap_renames_and_reloads(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    await device(hass, entry, CB2)
    form = await _menu(hass, entry.entry_id, "mappings")
    assert form["step_id"] == "mappings"
    bad = await hass.config_entries.options.async_configure(
        form["flow_id"], {CB_LC: "dp1", "0a1b2c3d4e02": "dp1"})
    assert bad["errors"] == {"base": "duplicate_slot"}
    done = await hass.config_entries.options.async_configure(
        form["flow_id"], {CB_LC: "dp2", "0a1b2c3d4e02": "dp1"})
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    reg = er.async_get(hass)
    assert reg.async_get("sensor.sf_dp2_temperature").unique_id == f"ggs_{CB_LC}_temperature"
    assert entry.options["device_slots"] == {CB_LC: "dp2", "0a1b2c3d4e02": "dp1"}
    await unload(hass, entry)


async def test_components_step_hides_light(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    form = await _menu(hass, entry.entry_id, "components")
    assert form["step_id"] == "components"
    key = next(iter(form["data_schema"].schema)).schema
    done = await hass.config_entries.options.async_configure(
        form["flow_id"], {key: {"accessories": ["fan"]}})
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options["components"][CB_LC] == {"light": False, "fan": True}
    assert er.async_get(hass).async_get("light.sf_dp1_light_1") is None
    await unload(hass, entry)


async def test_replace_soil_transfers_the_slot(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    link = await device(hass, entry, CB, SOIL)
    frame(entry, link, "getDevSta", {**CB_FRAME, "sensors": [
        {"id": "AA11", "tempSoil": 20.0}, {"id": "BB22", "tempSoil": 21.0}]})
    await hass.async_block_till_done()
    assert entry.options["soil_slots"] == {"aa11": "soil1", "bb22": "soil2"}
    form = await _menu(hass, entry.entry_id, "replace_soil")
    done = await hass.config_entries.options.async_configure(
        form["flow_id"], {"old_probe": "aa11", "new_probe": "bb22"})
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options["soil_slots"] == {"bb22": "soil1"}
    assert er.async_get(hass).async_get("sensor.sf_dp1_soil1_temperature").unique_id == (
        f"ggs_{CB_LC}_soil_BB22_temperature")
    await unload(hass, entry)


async def test_migrate_device_moves_identity(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    await device(hass, entry, CB2)
    ents = entry.runtime_data.entities
    old = ents.dev_by_ident(f"ggs_{CB_LC}")
    new = ents.dev_by_ident("ggs_0a1b2c3d4e02")
    form = await _menu(hass, entry.entry_id, "migrate")
    done = await hass.config_entries.options.async_configure(
        form["flow_id"], {"old_device": old.id, "new_device": new.id})
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    ent = er.async_get(hass).async_get("sensor.sf_dp1_temperature")
    assert ent.unique_id == "ggs_0a1b2c3d4e02_temperature"
    assert entry.options["device_slots"]["0a1b2c3d4e02"] == "dp1"
    await unload(hass, entry)


async def test_card_registration_purges_legacy_and_versions(hass: HomeAssistant,
                                                            tmp_path: Path) -> None:
    (tmp_path / "spider-farmer-card.js").write_text("x")

    class Res:
        loaded = True

        def __init__(self) -> None:
            self.items = [{"id": "1", "url": "/sf_bridge_frontend/ppfd-3d-card.js?v=1"},
                          {"id": "2", "url": "/sf_bridge_frontend/spider-farmer-card.js?v=0"}]

        def async_items(self) -> list[dict]:
            return list(self.items)

        async def async_delete_item(self, i: str) -> None:
            self.items = [x for x in self.items if x["id"] != i]

        async def async_update_item(self, i: str, data: dict) -> None:
            next(x for x in self.items if x["id"] == i).update(data)

        async def async_create_item(self, data: dict) -> None:
            self.items.append({"id": "3", **data})

    res = Res()
    hass.data["lovelace"] = {"resources": res}
    # The module addresses in Home Assistant's page: an outdated page looks for its new cards there
    # (card-src/src/stay-current.ts).
    page = hass.data[DATA_EXTRA_MODULE_URL] = UrlManager(
        lambda *_: None, ["/sf_bridge_frontend/spider-farmer-card.js?v=0", "/local/other.js"])
    hass.data["sf_card_static_registered"] = True
    hass.http = object()  # type: ignore[assignment]
    await frontend.async_register_card(hass, "9.9.9", bundle_dir=str(tmp_path))
    assert [x["url"] for x in res.items] == ["/sf_bridge_frontend/spider-farmer-card.js?v=9.9.9"]
    assert page.urls == {"/sf_bridge_frontend/spider-farmer-card.js?v=9.9.9", "/local/other.js"}


async def test_diag_log_lines_feed_the_corpus_importer(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, options={"diagnostic_log_per_boot": True})
    quiet(entry)
    handler = entry.runtime_data.transport._handler        # the DiagLinkHandler
    link = FakeLink(CB)
    handler.link_opened(link)
    for method, data in [("getDevSta", CB_FRAME)] * 3 + [
            ("getConfigField", {"target": {"temp": {"targetDay": 25}}})]:
        body = {"method": method, "pid": CB, "uid": "u1", "data": data}
        handler.device_publish(link, mqtt.Publish(f"SF/GGS/CB/API/UP/{CB}",
                                                  json.dumps(body).encode(), 0, False, False,
                                                  None))
    await hass.async_block_till_done()
    await hass.services.async_call("sf", "reboot_device",
                                   {"entity_id": "sensor.sf_dp1_temperature"}, blocking=True)
    await hass.async_block_till_done()
    rt = entry.runtime_data
    path = rt.diag.path
    assert path == per_boot_path(hass.config.path("sf/logs/diagnostic.log"), rt.version)
    assert BOOT_STAMP in path
    await unload(hass, entry)
    lines = Path(path).read_text(encoding="utf-8").splitlines()  # noqa: ASYNC240
    kinds = [m.group(2) for m in (LINE.match(x) for x in lines) if m]
    assert "CAPTURE" in kinds and "INJECT" in kinds
    injects = [json.loads(m.group(5)) for m in (LINE.match(x) for x in lines)
               if m and m.group(2) == "INJECT"]
    assert "setDevRestart" in [i["method"] for i in injects]
    assert any(re.search(r"SESSION \[0a1b2c3d4e01\] CONNECT", x) for x in lines)


async def test_ai_zone_accepts_a_power_sensor_as_external_input(hass: HomeAssistant) -> None:
    """this build: the heat model learns a metered heater from its power ("Adaptive climate: power sensors as inputs"); the stored zone keeps the original shape."""
    entry = await setup_entry(hass)
    await device(hass, entry, CB)
    hass.states.async_set("sensor.heater_power", "93", {"device_class": "power",
                                                        "unit_of_measurement": "W"})
    hass.states.async_set("switch.mister", "off")
    form = await _menu(hass, entry.entry_id, "ai_zones")
    edit = await hass.config_entries.options.async_configure(
        form["flow_id"], {"zone": config_flow._NEW_ZONE})
    assert edit["step_id"] == "ai_zone_edit"
    ext = next(k for k in edit["data_schema"].schema if k.schema == "external")
    filters = edit["data_schema"].schema[ext].config["filter"]
    assert any("sensor" in str(f.get("domain")) and "power" in str(f.get("device_class"))
               for f in filters)
    roles = await hass.config_entries.options.async_configure(edit["flow_id"], {
        "name": "Tent", "sensor_panel": "dp1", "device_panels": [],
        "external": ["switch.mister", "sensor.heater_power"]})
    # picking externals now routes to a per-entity role step (contract:config:ai_zone_roles)
    assert roles["step_id"] == "ai_zone_roles"
    assert {k.schema for k in roles["data_schema"].schema} == {"switch.mister", "sensor.heater_power"}
    done = await hass.config_entries.options.async_configure(roles["flow_id"], {
        "switch.mister": "humidifier", "sensor.heater_power": "heater"})
    await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options["ai_zones"] == [{
        "id": "tent", "name": "Tent", "sensor_panel": "dp1", "device_panels": [],
        "external": [{"entity_id": "switch.mister", "role": "humidifier"},
                     {"entity_id": "sensor.heater_power", "role": "heater"}]}]
    await unload(hass, entry)


def test_diagnostic_log_never_holds_wifi_details() -> None:
    """The app's setWifi crosses the bridge as plain text; the log is made to be shared."""
    line = _j({"method": "setWifi", "params": {"ssid": "My home", "pass": "hunter2-hunter2"},
               "data": [{"Password": "hunter2-hunter2", "wifi": {"rssi": -50, "ssid": ""}}]})
    assert "hunter2" not in line and "My home" not in line
    assert json.loads(line) == {
        "method": "setWifi", "params": {"ssid": "***", "pass": "***"},
        "data": [{"Password": "***", "wifi": {"rssi": -50, "ssid": ""}}]}
