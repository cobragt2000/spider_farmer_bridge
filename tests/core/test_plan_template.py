"""Cloud template -> stage mappers: flat PlanStage (template_to_stage) for display and the
nested write shape (template_to_write_stage) that build/WritePlan consumes."""
from __future__ import annotations

from custom_components.sf.core.devices import plan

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
_REC = {
    "id": 541, "stageName": "Veg",
    "stageEnvironmentJson": _ENV, "stageLightJson": _LIGHT, "stageLightJson2": _LIGHT,
    "isIndustry": 0, "planType": 1,
}


def test_template_to_stage_maps_env_and_light() -> None:
    st = plan.template_to_stage(_REC)
    assert st is not None
    assert st["label"] == "Veg"
    assert st["start"] is None and st["end"] is None
    assert st["temp_day"] == 29.0 and st["temp_night"] == 24.0 and st["temp_dz"] == 2.0
    assert st["humi_day"] == 70.0 and st["humi_night"] == 65.0 and st["humi_dz"] == 5.0
    assert st["co2_day"] == 1000.0 and st["co2_night"] == 500.0 and st["co2_dz"] == 200.0
    l1 = st["light1"]
    assert l1 is not None
    assert l1["mode"] == "PPFD"
    assert l1["ppfd_target"] == 600
    assert l1["ppfd_start"] == "05:00" and l1["ppfd_stop"] == "23:00"
    assert l1["ppfd_fade"] == 30
    assert l1["ppfd_min"] == 11 and l1["ppfd_max"] == 100


def test_template_to_stage_light2_defaults_to_light1() -> None:
    rec = dict(_REC)
    rec.pop("stageLightJson2")
    st = plan.template_to_stage(rec)
    assert st is not None and st["light2"] is not None
    assert st["light2"]["ppfd_target"] == st["light1"]["ppfd_target"] == 600


def test_template_to_stage_no_light_returns_none() -> None:
    assert plan.template_to_stage({"id": 1, "stageName": "x", "isIndustry": None}) is None


def test_template_to_write_stage_nested_shape() -> None:
    st = plan.template_to_write_stage(_REC)
    assert st is not None
    assert st["label"] == "Veg" and st["stageId"] is None
    # nested target in the shape build() consumes (day/night/dz)
    assert st["target"]["temp"] == {"day": 29.0, "night": 24.0, "dz": 2.0}
    assert st["target"]["humi"] == {"day": 70.0, "night": 65.0, "dz": 5.0}
    assert st["target"]["co2"] == {"day": 1000.0, "night": 500.0, "dz": 200.0}
    # lights are card-field PlanLight blocks (ready for apply_plan_light)
    assert st["light1"]["mode"] == "PPFD" and st["light1"]["ppfd_target"] == 600
    assert st["light2"]["ppfd_target"] == 600


def test_template_to_write_stage_no_light_returns_none() -> None:
    assert plan.template_to_write_stage({"stageName": "x"}) is None
