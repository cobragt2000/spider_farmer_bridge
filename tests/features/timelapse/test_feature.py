"""All instances of an entry: services, websocket answers, frame files, status sensors."""
from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest
from homeassistant.components.http import auth
from homeassistant.helpers import entity_registry as er

from custom_components.sf.const import CONF_TIMELAPSE_INSTANCES, TL_CAMERA, TL_DIR
from custom_components.sf.core.api import TempUnit
from custom_components.sf.features.timelapse import (
    async_setup_feature,
    climate_reader,
    files,
    sensor_state,
)
from custom_components.sf.features.timelapse import feature as feature_mod
from custom_components.sf.features.timelapse.sensor import SfTimelapseSensor

from ._support import MockConfigEntry, MockEntityPlatform, frames_in, instance

S = "20260101-120000"


async def test_manager_add_and_remove_instances(make_feature, tmp_path):
    feat, opts = make_feature({"a": instance(tmp_path / "a", "a")})
    assert feat.ids() == ["a"] and feat.sync() is False
    opts.data[CONF_TIMELAPSE_INSTANCES] = {"a": instance(tmp_path / "a", "a"),
                                           "b": instance(tmp_path / "b", "b")}
    assert feat.sync() is True and sorted(feat.ids()) == ["a", "b"]
    opts.data[CONF_TIMELAPSE_INSTANCES] = {"b": instance(tmp_path / "b", "b")}
    assert feat.sync() is True and feat.ids() == ["b"]
    assert feat.get(None) is feat.get("b") and feat.get("zz") is None


async def test_instances_capture_to_own_dirs(make_feature, tmp_path):
    feat, _ = make_feature({"a": {TL_CAMERA: "camera.a", TL_DIR: str(tmp_path / "a")},
                            "b": {TL_CAMERA: "camera.b", TL_DIR: str(tmp_path / "b")}})
    for tl_id in ("a", "b"):
        ctrl = feat.get(tl_id)
        ctrl._session, ctrl._capturing = S, True
        await ctrl._tick()
        assert len(frames_in(tmp_path / tl_id / S)) == 1
        assert ctrl.status()["tl_id"] == tl_id


async def test_services_route_to_the_instance(make_feature, hass, tmp_path):
    feat, _ = make_feature({"grow": instance(tmp_path)})
    await feat.async_start("grow", 60)
    ctrl = feat.get("grow")
    assert ctrl.capturing and ctrl.status()["interval_s"] == 60
    await feat.async_set_interval(None, 120)            # no tl_id: the first instance
    assert ctrl.status()["interval_s"] == 120
    await feat.async_stop("grow")
    assert not ctrl.capturing
    await feat.async_start("missing", None)             # unknown ids are ignored (baseline)
    await feat.async_clear("grow")
    await feat.async_unload()


async def test_configure_creates_and_applies_an_instance(make_feature, hass, tmp_path):
    hass.config.allowlist_external_dirs = {str(tmp_path)}
    feat, opts = make_feature()
    await feat.async_configure({"tl_id": "Tent A", "camera": "camera.t", "enabled": True,
                                "storage_dir": f"  {tmp_path}/tent/  ", "interval": 60})
    inst = opts.data[CONF_TIMELAPSE_INSTANCES]["tent_a"]
    assert inst["dir"] == str(tmp_path / "tent") and inst["name"] == "tent_a"
    assert inst["interval"] == 60 and inst["enabled"] is True
    assert feat.get("tent_a").capturing
    await feat.async_unload()


async def test_configure_without_tl_id_slugs_name_or_camera(make_feature, hass):
    feat, opts = make_feature()
    await feat.async_configure({"camera": "camera.Veg_Cam"})
    assert list(opts.data[CONF_TIMELAPSE_INSTANCES]) == ["veg_cam"]
    await feat.async_configure({"name": "Clone Dome", "camera": "camera.x"})
    assert "clone_dome" in opts.data[CONF_TIMELAPSE_INSTANCES]


@pytest.mark.parametrize("folder", ["/config/www/tl", "", "{tmp}/www/x", "/not/allowed"])
async def test_configure_refuses_unsafe_folders(make_feature, hass, tmp_path, folder):
    hass.config.allowlist_external_dirs = {str(tmp_path)}
    feat, opts = make_feature()
    await feat.async_configure({"tl_id": "t", "camera": "camera.t",
                                "storage_dir": folder.format(tmp=tmp_path)})
    assert opts.writes == 0 and feat.ids() == []


async def test_configure_keeps_a_stopped_capture_stopped(make_feature, hass, tmp_path):
    feat, _ = make_feature({"grow": instance(tmp_path, enabled=True)})
    await feat.async_start("grow", None)
    await feat.async_stop("grow")
    await feat.async_configure({"tl_id": "grow", "overlay_color": "#ff0000"})
    assert not feat.get("grow").capturing
    await feat.async_configure({"tl_id": "grow", "enabled": True})
    assert feat.get("grow").capturing
    await feat.async_unload()


async def test_remove_with_delete_images_wipes_folder(make_feature, hass, tmp_path):
    root = tmp_path / "grow"
    (root / S).mkdir(parents=True)
    (root / S / "20260101-000000.jpg").write_bytes(b"x")
    feat, opts = make_feature({"grow": {TL_CAMERA: "camera.grow", TL_DIR: str(root)}})
    await feat.async_remove("missing", True)            # unknown: nothing happens
    assert opts.writes == 0
    await feat.async_remove("grow", True)
    await hass.async_block_till_done()
    assert files.list_sessions(str(root)) == [] and feat.ids() == []
    assert opts.data[CONF_TIMELAPSE_INSTANCES] == {}


async def test_options_changed_only_syncs(make_feature, hass, tmp_path):
    feat, opts = make_feature({"grow": instance(tmp_path)})
    await feat.async_start("grow", None)
    ctrl = feat.get("grow")
    session = ctrl.session
    feat.options_changed()                                # same set: nothing restarted
    assert ctrl.capturing and ctrl.session == session
    opts.data[CONF_TIMELAPSE_INSTANCES] = {}
    feat.options_changed()
    await hass.async_block_till_done()
    assert feat.ids() == [] and not ctrl.capturing


async def test_start_all_resumes_once(make_feature, hass, tmp_path):
    feat, _ = make_feature({"grow": instance(tmp_path, enabled=True)})
    await feat.async_start_all()
    ctrl = feat.get("grow")
    session = ctrl.session
    assert ctrl.capturing
    await feat.async_start_all()
    assert ctrl.session == session
    await feat.async_unload()
    assert not ctrl.capturing and feat.listener_count() == 0
    await feat.async_start_all()                          # after unload: no restart
    assert not ctrl.capturing


# ── websocket and frame view ────────────────────────────────────────────────


def _frames(root, session=S, names=("20260101-120000.jpg", "20260101-120500.jpg")):
    (root / session).mkdir(parents=True, exist_ok=True)
    for n in names:
        (root / session / n).write_bytes(b"x")


async def test_ws_list_and_sessions(make_feature, tmp_path):
    _frames(tmp_path)
    feat, _ = make_feature({"grow": instance(tmp_path, label="Tent")})
    listed = feat.ws_list()["instances"]
    assert [(i["entry_id"], i["tl_id"], i["name"], i["label"], i["camera"]) for i in listed] == [
        ("entry1", "grow", "grow", "Tent", "camera.grow")]
    assert listed[0]["status"]["tl_id"] == "grow"
    res = await feat.async_ws_sessions(None)
    assert set(res) == {"entry_id", "tl_id", "status", "sessions"}
    assert [s["session"] for s in res["sessions"]] == [S]
    assert await feat.async_ws_sessions("nope") == {"sessions": [], "status": None}


async def test_ws_frames_signed_with_sidecar(make_feature, tmp_path):
    _frames(tmp_path)
    files.write_env(str(tmp_path / S), "20260101-120000", {"temp": "70°F"})
    feat, _ = make_feature({"grow": instance(tmp_path)})
    res = await feat.async_ws_frames("grow", S)
    assert res["tl_id"] == "grow" and res["session"] == S
    assert res["frames"][0] == {
        "name": "20260101-120000.jpg", "stamp": "20260101-120000",
        "url": f"/api/sf_timelapse/entry1/grow/{S}/20260101-120000.jpg?authSig=600",
        "data": {"temp": "70°F"}}
    assert res["frames"][1]["data"] is None
    assert await feat.async_ws_frames("grow", None) == {"session": None, "frames": []}
    assert await feat.async_ws_frames("nope", S) == {"frames": []}
    assert (await feat.async_ws_frames("grow", "../etc"))["frames"] == []


async def test_ws_export_url(make_feature, tmp_path):
    feat, _ = make_feature({"grow": instance(tmp_path)})
    assert await feat.async_ws_export_url("grow", None, None) == {"url": None}
    feat.get("grow")._last_export = {"session": S, "name": "a.mp4"}
    assert await feat.async_ws_export_url(None, None, None) == {
        "tl_id": "grow", "session": S, "name": "a.mp4",
        "url": f"/api/sf_timelapse/entry1/grow/{S}/a.mp4?authSig=600"}
    assert await feat.async_ws_export_url("nope", S, "a.mp4") == {"url": None}


async def test_frame_file_resolution(make_feature, tmp_path):
    _frames(tmp_path, names=("20260101-120000.jpg", "clip.mp4"))
    feat, _ = make_feature({"grow": instance(tmp_path)})
    assert await feat.async_frame_file("entry1", "grow", S, "20260101-120000.jpg")
    assert await feat.async_frame_file("entry1", "grow", S, "clip.mp4")
    assert await feat.async_frame_file("other", "grow", S, "20260101-120000.jpg") is None
    assert await feat.async_frame_file("entry1", "nope", S, "20260101-120000.jpg") is None
    assert await feat.async_frame_file("entry1", "grow", "..", "20260101-120000.jpg") is None


async def test_signed_urls_use_ha_signing(hass, monkeypatch):
    calls: list[Any] = []
    monkeypatch.setattr(auth, "async_sign_path", lambda h, p, ttl: calls.append((p, ttl)) or "S")
    assert feature_mod._default_sign(hass, "/x", feature_mod.SIGN_TTL) == "S"
    assert calls[0][1].total_seconds() == 600


# ── status sensors ──────────────────────────────────────────────────────────


async def test_status_sensor_added_removed_and_readded(make_feature, hass, tmp_path):
    feat, opts = make_feature({"tent": instance(tmp_path / "tent", "tent")})
    platform = MockEntityPlatform(hass, domain="sensor", platform_name="sf")
    feat.setup_sensors(lambda ents: hass.async_create_task(platform.async_add_entities(ents)))
    await hass.async_block_till_done()
    ent_id = "sensor.sf_timelapse_tent"
    st = hass.states.get(ent_id)
    assert st is not None and st.state == "idle" and st.attributes["tl_id"] == "tent"
    assert er.async_get(hass).async_get(ent_id).unique_id == "entry1_timelapse_tent"
    await feat.async_start("tent", None)
    await hass.async_block_till_done()
    assert hass.states.get(ent_id).state == "capturing"
    await feat.async_stop("tent")

    opts.data[CONF_TIMELAPSE_INSTANCES] = {}
    feat.options_changed()
    await hass.async_block_till_done()
    assert hass.states.get(ent_id) is None and er.async_get(hass).async_get(ent_id) is None

    opts.data[CONF_TIMELAPSE_INSTANCES] = {"tent": instance(tmp_path / "tent", "tent")}
    feat.options_changed()
    await hass.async_block_till_done()
    assert hass.states.get(ent_id) is not None
    await feat.async_unload()


def test_fast_changing_attributes_are_not_recorded():
    assert {"frame_count", "last_capture", "next_capture"} <= SfTimelapseSensor._unrecorded_attributes
    assert "tl_id" not in SfTimelapseSensor._unrecorded_attributes


# ── climate readings from the hub state ─────────────────────────────────────


@pytest.mark.parametrize(("raw", "fld", "unit", "want"), [
    ("25.3", "temperature", TempUnit.CELSIUS, ("25.3", "°C")),
    ("25.3", "temperature", TempUnit.FAHRENHEIT, ("77.54", "°F")),
    ("15.3", "temperature", TempUnit.FAHRENHEIT, ("59.54", "°F")),   # HA: 59.540000000000006
    ("22", "temperature", TempUnit.FAHRENHEIT, ("71.6", "°F")),
    (" 55.2 ", "humidity", TempUnit.FAHRENHEIT, ("55.2", "%")),
    ("1.07", "vpd", TempUnit.CELSIUS, ("1.07", "kPa")),
    ("640", "co2", TempUnit.CELSIUS, ("640", "ppm")),
    ("586", "ppfd", TempUnit.CELSIUS, ("586", "µmol/m²/s")),
    ("", "humidity", TempUnit.CELSIUS, None),
    ("n/a", "humidity", TempUnit.CELSIUS, None),
    (None, "co2", TempUnit.CELSIUS, None),
])
def test_sensor_state_matches_the_ha_sensor(raw, fld, unit, want):
    assert sensor_state(raw, fld, unit) == want


def _fake_rt(online: bool = True):
    states = {("aabbccddeeff", "temperature"): "25.3", ("aabbccddeeff", "humidity"): "55"}
    adapter = SimpleNamespace(available=True, device_online=lambda mac: online,
                              cached=lambda mac, fld: states.get((mac, fld)))
    return SimpleNamespace(
        options=SimpleNamespace(current=lambda: {"device_slots": {"aabbccddeeff": "dp1"}}),
        slots=SimpleNamespace(cache={"112233445566": "ac5"}), adapter=adapter,
        unit=TempUnit.CELSIUS)


def test_climate_reader_maps_slot_to_hub_state():
    read = climate_reader(_fake_rt())
    assert read("dp1", "temperature") == ("25.3", "°C")
    assert read("dp1", "co2") is None
    assert read("dp9", "temperature") is None
    assert read("ac5", "temperature") is None
    assert climate_reader(_fake_rt(online=False))("dp1", "temperature") is None


async def test_async_setup_feature_wires_the_runtime(hass, tmp_path):
    entry = MockConfigEntry(domain="sf", data={}, options={
        CONF_TIMELAPSE_INSTANCES: {"grow": instance(tmp_path)}})
    entry.add_to_hass(hass)
    writes: list[Any] = []
    rt = _fake_rt()
    rt.entry = entry
    rt.options = SimpleNamespace(current=lambda: dict(entry.options),
                                 update=lambda ch, **kw: writes.append((ch, kw)))
    feat = await async_setup_feature(hass, rt)
    assert feat.ids() == ["grow"] and feat.entry_id == entry.entry_id
    await feat.async_configure({"tl_id": "grow", "retention": 3})
    assert writes[0][1] == {"runtime": False, "now": True}
    assert writes[0][0][CONF_TIMELAPSE_INSTANCES]["grow"]["retention"] == 3
    await feat.async_unload()
