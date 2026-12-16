"""The cloud planting-profile services: list_cloud_profiles + import_cloud_profile."""
from __future__ import annotations

from typing import Any

from custom_components.sf.const import CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, DOMAIN
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.ha import services as svc
from custom_components.sf.sfcloud.models import FirmwareUpdate, PlantingTemplate

from .kit import CB, device, frame, setup_entry, unload

CB_ENTITY = "sensor.sf_dp1_temperature"


def _patch_api(monkeypatch: Any) -> None:
    """Patch the cloud client in BOTH the services and firmware-poller modules, so adding a
    device (which starts the firmware poll) never makes a real network call."""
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

    def __init__(self, *_a: Any, **_k: Any) -> None:
        pass

    async def get_template_list(self) -> list[PlantingTemplate]:
        return [PlantingTemplate(id=10, name="My Veg", is_industry=False)]

    async def get_plant_system_list(self) -> list[PlantingTemplate]:
        return [PlantingTemplate.from_api(_PRESET)]

    async def get_template_info(self, template_id: int) -> PlantingTemplate | None:
        return PlantingTemplate.from_api(_SAVED_DETAIL) if template_id == 10 else None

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
    from homeassistant.exceptions import HomeAssistantError
    import pytest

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
