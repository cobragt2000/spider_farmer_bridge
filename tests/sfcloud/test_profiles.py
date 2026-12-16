"""Unit tests for cloud planting-profile (template) methods + model."""
from __future__ import annotations

import asyncio

from custom_components.sf.sfcloud.models import PlantingTemplate
from custom_components.sf.sfcloud.rest import SpiderFarmerApi

_LIGHT = (
    '{"modeType":12,"darkTemp":0.0,"offTemp":0.0,'
    '"timePeriod":[{"enabled":0,"weekmask":127}],'
    '"ppfdPeriod":[{"enabled":1,"weekmask":127,"startTime":18000,"endTime":82800,'
    '"brightness":600,"fadeTime":1800}],'
    '"mOnOff":0,"mLevel":11,"ppfdMinBrightness":11,"ppfdMaxBrightness":100}'
)
_ENV = (
    '{"dayTime":{"startTime":18000,"endTime":82800},'
    '"temp":{"targetDay":29.0,"targetNight":24.0,"deadband":2.0},'
    '"humi":{"targetDay":70.0,"targetNight":65.0,"deadband":5.0},'
    '"co2":{"targetDay":1000.0,"targetNight":500.0,"deadband":200.0}}'
)
_DETAIL = {
    "id": 541, "userId": 10996, "stageName": "Veg",
    "stageEnvironmentJson": _ENV, "stageLightJson": _LIGHT, "stageLightJson2": _LIGHT,
    "isIndustry": 0, "planType": 1,
}


def test_template_from_api_list_form() -> None:
    t = PlantingTemplate.from_api({"id": 36844, "stageName": "test", "isIndustry": None})
    assert (t.id, t.name, t.is_industry) == (36844, "test", None)
    assert t.has_detail is False


def test_template_from_api_detail_form() -> None:
    t = PlantingTemplate.from_api(_DETAIL)
    assert t.id == 541 and t.name == "Veg" and t.is_industry is False
    assert t.plan_type == 1 and t.has_detail is True
    assert t.light_json and t.light2_json and t.environment_json


def test_get_template_list() -> None:
    api = SpiderFarmerApi(session=None, token="t")
    seen = []

    async def fake_call(path, payload=None, *, auth=True):
        seen.append((path, payload, auth))
        return [{"id": 1, "stageName": "A", "isIndustry": None},
                {"id": 2, "stageName": "B", "isIndustry": 0}]

    api.call = fake_call  # type: ignore[assignment]
    res = asyncio.run(api.get_template_list())
    assert [t.id for t in res] == [1, 2] and res[1].name == "B"
    assert seen == [("userPlanting/getTemplateList/v2", {}, True)]


def test_get_template_info() -> None:
    api = SpiderFarmerApi(session=None, token="t")
    seen = []

    async def fake_call(path, payload=None, *, auth=True):
        seen.append((path, payload))
        return _DETAIL

    api.call = fake_call  # type: ignore[assignment]
    t = asyncio.run(api.get_template_info(541))
    assert t is not None and t.has_detail and t.name == "Veg"
    assert seen == [("userPlanting/getTemplateInfo/v2", {"plantingTemplateId": 541})]


def test_get_template_info_missing() -> None:
    api = SpiderFarmerApi(session=None, token="t")

    async def fake_call(path, payload=None, *, auth=True):
        return None

    api.call = fake_call  # type: ignore[assignment]
    assert asyncio.run(api.get_template_info(1)) is None


def test_get_plant_system_list() -> None:
    api = SpiderFarmerApi(session=None, token="t")

    async def fake_call(path, payload=None, *, auth=True):
        assert path == "psd/getPlantSysTemList/v2"
        return [_DETAIL]

    api.call = fake_call  # type: ignore[assignment]
    res = asyncio.run(api.get_plant_system_list())
    assert len(res) == 1 and res[0].has_detail
