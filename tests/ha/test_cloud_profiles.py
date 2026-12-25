"""The cloud planting-profile services: list_cloud_profiles + import_cloud_profile."""
from __future__ import annotations

import json
from typing import Any

import pytest
from homeassistant.exceptions import HomeAssistantError

from custom_components.sf.const import CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, DOMAIN
from custom_components.sf.core.devices.plan import (
    build,
    stage_to_template,
    template_day,
    template_to_stage,
)
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.ha import services as svc
from custom_components.sf.sfcloud.models import FirmwareUpdate, PlantingTemplate

from .kit import CB, device, frame, setup_entry, unload

CB_ENTITY = "sensor.sf_dp1_temperature"


def _patch_api(monkeypatch: Any) -> None:
    """Patch the cloud client in BOTH the services and firmware-poller modules, so adding a
    device (which starts the firmware poll) never makes a real network call."""
    _FakeApi.added = []
    monkeypatch.setattr(svc, "SpiderFarmerApi", _FakeApi)
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _FakeApi)

_PRESET_LIGHT = (
    '{"modeType":12,"darkTemp":0.0,"offTemp":0.0,'
    '"timePeriod":[{"enabled":0,"weekmask":127}],'
    '"ppfdPeriod":[{"enabled":1,"weekmask":127,"startTime":18000,"endTime":82800,'
    '"brightness":300,"fadeTime":1800}],'
    '"mOnOff":0,"mLevel":11,"ppfdMinBrightness":11,"ppfdMaxBrightness":100}'
)
_PRESET_ENV = (
    '{"dayTime":{"startTime":18000,"endTime":82800},'
    '"temp":{"targetDay":23.0,"targetNight":23.0,"deadband":3.0},'
    '"humi":{"targetDay":70.0,"targetNight":70.0,"deadband":5.0},'
    '"co2":{"targetDay":600.0,"targetNight":400.0,"deadband":200.0}}'
)
_PRESET = {
    "id": 541, "stageName": "Seedling", "stageEnvironmentJson": _PRESET_ENV,
    "stageLightJson": _PRESET_LIGHT, "stageLightJson2": _PRESET_LIGHT,
    "isIndustry": 0, "planType": 1,
}
_SAVED_DETAIL = {**_PRESET, "id": 10, "stageName": "My Veg"}


class _FakeApi:
    """Stands in for SpiderFarmerApi in the services module."""

    added: list[dict[str, str]] = []
    token = "tok"

    def __init__(self, *_a: Any, **_k: Any) -> None:
        pass

    async def get_template_list(self) -> list[PlantingTemplate]:
        return [PlantingTemplate(id=10, name="My Veg", is_industry=False),
                *(PlantingTemplate(id=50 + i, name=r["stageName"]) for i, r in
                  enumerate(_FakeApi.added))]

    async def get_plant_system_list(self) -> list[PlantingTemplate]:
        return [PlantingTemplate.from_api(_PRESET)]

    async def get_template_info(self, template_id: int) -> PlantingTemplate | None:
        return PlantingTemplate.from_api(_SAVED_DETAIL) if template_id == 10 else None

    async def add_template(self, record: dict[str, str]) -> None:
        _FakeApi.added.append(record)

    async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
        return None


async def test_list_cloud_profiles(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    resp = await hass.services.async_call(
        DOMAIN, "list_cloud_profiles", {}, blocking=True, return_response=True)
    assert [p["name"] for p in resp["saved"]] == ["My Veg"]
    assert [p["name"] for p in resp["presets"]] == ["Seedling"]
    await unload(hass, entry)


async def test_list_cloud_profiles_requires_account(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass)                      # no cloud token
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call(
            DOMAIN, "list_cloud_profiles", {}, blocking=True, return_response=True)
    await unload(hass, entry)


async def test_import_cloud_profile_writes_plan(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    cb = await device(hass, entry, CB)
    frame(entry, cb, "getConfigFile", {"configFile": {"plan": {"enabled": 0, "stage": []}}})
    await hass.async_block_till_done()

    await hass.services.async_call(
        DOMAIN, "import_cloud_profile",
        {"entity_id": CB_ENTITY, "template_ids": [541]}, blocking=True)

    writes = [r for r in cb.sent
              if r["method"] == "setConfigField" and r["params"].get("keyPath") == ["plan"]]
    assert writes, f"no plan write; methods sent={[r['method'] for r in cb.sent]}"
    plan = writes[-1]["params"]["plan"]
    assert plan["enabled"] in (0, False)                 # imported disabled by default
    stage = plan["stage"][0]
    assert stage["label"] == "Seedling"
    assert stage["target"]["temp"]["targetDay"] == 23.0
    await unload(hass, entry)


async def test_import_cloud_profile_uses_saved_detail(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    cb = await device(hass, entry, CB)
    frame(entry, cb, "getConfigFile", {"configFile": {"plan": {"enabled": 0, "stage": []}}})
    await hass.async_block_till_done()

    # id 10 is a SAVED template -> fetched via get_template_info
    await hass.services.async_call(
        DOMAIN, "import_cloud_profile",
        {"entity_id": CB_ENTITY, "template_ids": [10]}, blocking=True)

    writes = [r for r in cb.sent
              if r["method"] == "setConfigField" and r["params"].get("keyPath") == ["plan"]]
    assert writes and writes[-1]["params"]["plan"]["stage"][0]["label"] == "My Veg"
    await unload(hass, entry)


_LIGHT = {"mode": "PPFD", "ts_start": "05:00", "ts_stop": "23:00", "ts_bri": 100, "ts_fade": 0,
          "ppfd_target": 600, "ppfd_start": "06:00", "ppfd_stop": "22:30", "ppfd_fade": 30,
          "ppfd_min": 11, "ppfd_max": 90, "go_dark": 35, "turn_off": 40}
_STAGE = {"stageId": None, "label": "Veg", "start": 1, "end": 2, "alarm": 3,
          "target": {"temp": {"day": 26.6667, "night": 21, "dz": 2}, "humi": {"day": 65, "night": 60,
                     "dz": 5}, "co2": {"day": 900, "night": 450, "dz": 100}},
          "light1": _LIGHT, "light2": {**_LIGHT, "mode": "Time Slot"}}


async def _call(hass: Any, service: str, data: dict[str, Any]) -> Any:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True,
                                          return_response=True)


async def test_get_cloud_profile_returns_the_stage_and_writes_nothing(
        hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    cb = await device(hass, entry, CB)
    sent = len(cb.sent)
    for tid, name in ((541, "Seedling"), (10, "My Veg")):
        stage = (await _call(hass, "get_cloud_profile", {"template_id": tid}))["stage"]
        assert stage["label"] == name and stage["temp_day"] == 23.0
        assert stage["day"] == {"start": "05:00", "end": "23:00"}
        assert stage["light1"]["mode"] == "PPFD" and stage["light1"]["ppfd_target"] == 300
    assert not [r for r in cb.sent[sent:] if r["method"] == "setConfigField"]
    with pytest.raises(HomeAssistantError, match="no longer"):
        await _call(hass, "get_cloud_profile", {"template_id": 999})
    await unload(hass, entry)


async def test_save_cloud_profile_round_trip(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    assert await _call(hass, "save_cloud_profile", {"name": " HA Veg ", "stage": _STAGE}) == {
        "id": 50, "name": "HA Veg"}
    (record,) = _FakeApi.added
    assert set(record) == {"stageName", "stageLightJson", "stageLightJson2", "stageEnvironmentJson"}
    # the same keys, down to every level, as a template made by the app
    for key, sample in (("stageLightJson", _PRESET_LIGHT), ("stageEnvironmentJson", _PRESET_ENV)):
        mine, theirs = json.loads(record[key]), json.loads(sample)
        assert set(mine) == set(theirs)
        if key == "stageEnvironmentJson":
            assert mine["dayTime"] == {"startTime": 21600, "endTime": 81000}
            assert all(set(mine[m]) == set(theirs[m]) for m in theirs)
        else:
            assert set(mine["ppfdPeriod"][0]) == set(theirs["ppfdPeriod"][0])
    back = template_to_stage(record)
    assert back is not None and back["label"] == "HA Veg"
    assert back["light1"] == _LIGHT and back["light2"]["mode"] == "Time Slot"
    assert (back["temp_day"], back["temp_night"], back["temp_dz"]) == (26.6667, 21, 2)
    assert (back["humi_day"], back["co2_day"], back["co2_dz"]) == (65, 900, 100)
    await unload(hass, entry)


def test_climate_day_survives_both_ways() -> None:
    stage = {**_STAGE, "target": {**_STAGE["target"], "day": {"start": "08:00", "end": "20:00"}}}
    day = {"startTime": 28800, "endTime": 72000}
    assert build(None, [stage], 0, lambda _i: 1)["stage"][0]["target"]["dayTime"] == day
    record = stage_to_template("Day", stage)
    assert json.loads(record["stageEnvironmentJson"])["dayTime"] == day
    assert template_day(record["stageEnvironmentJson"]) == {"start": "08:00", "end": "20:00"}
    assert template_day("not json") is None and template_day("{}") is None


async def test_save_cloud_profile_never_replaces(hass: Any, monkeypatch: Any) -> None:
    _patch_api(monkeypatch)
    entry = await setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    with pytest.raises(HomeAssistantError, match="already has"):
        await _call(hass, "save_cloud_profile", {"name": "My Veg", "stage": _STAGE})
    with pytest.raises(HomeAssistantError, match="temperature and humidity"):
        await _call(hass, "save_cloud_profile", {
            "name": "Empty", "stage": {**_STAGE, "target": {"temp": {"day": 25, "night": 20}}}})
    assert _FakeApi.added == []
    await unload(hass, entry)
