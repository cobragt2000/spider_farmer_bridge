"""docs/ENTITIES.md lists every entity the integration can create, and none it can not."""
from __future__ import annotations

import re
from pathlib import Path

from custom_components.sf.core.devices.units import TempUnit
from custom_components.sf.ha import descriptions as desc
from custom_components.sf.ha.descriptions import extras

DOC = (Path(__file__).resolve().parents[1] / "docs" / "ENTITIES.md").read_text(encoding="utf-8")
SLOT = "zz1"
CLIMATE = ("heater", "humidifier", "dehumidifier")


def _created() -> set[str]:
    out: set[str] = set()
    for dtype in ("cb", "ps5", "ps10", "st", "lc", "se"):
        ref = desc.DeviceRef.of("0a1b2c3d4e5f", dtype, SLOT)
        unit = TempUnit.FAHRENHEIT
        descs = [*desc.build_device_entities(ref, desc.Evidence(), unit, cloud=True),
                 *extras.env_entities(ref, unit), *extras.air_calibration_entities(ref, unit),
                 extras.alarms_entity(ref), extras.alarm_settings_entity(ref),
                 *extras.plan_entities(ref), *extras.soil_avg_entities(ref),
                 *extras.soil_entities(ref, "abc", "soil1"),
                 *extras.soil_calibration_entities(ref, "abc", "soil1", unit)]
        if ref.has_outlets:
            descs.append(extras.outlet_mode_select(ref, 1))
            for mode in desc.OUTLET_MODE_NAMES:
                descs += extras.outlet_mode_config(ref, 1, mode, ["Average"])
        for d in descs:
            suffix = d.object_id_wanted.split(f"sf_{SLOT}_", 1)[1]
            out.add(re.sub(r"^outlet_\d+", "outlet_1", re.sub(r"^soil1_", "soilN_", suffix)))
    return out


def _documented() -> set[str]:
    """The Suffix column; "/ `_stop`" continues the suffix before it."""
    out: set[str] = set()
    known = _created()
    in_entity_table = False
    for line in DOC.splitlines():
        cells = [c.strip() for c in line.split("|")]
        if len(cells) != 6 or cells[1] == "Entity":
            in_entity_table = len(cells) == 6
            continue
        if not in_entity_table:
            continue
        before = ""
        for token in re.findall(r"`([^`]+)`", cells[2]):
            if token.startswith("_"):
                stems = [before.rsplit("_", n)[0] for n in range(1, before.count("_") + 1)]
                token = next((s + token for s in stems if s.replace("<dev>", "heater").replace(
                    "outlet_N", "outlet_1") + token in known), before + token)
            else:
                before = token
            for name in (CLIMATE if "<dev>" in token else ("",)):
                out.add(token.replace("<dev>", name).replace("outlet_N", "outlet_1"))
    return out


def test_every_entity_is_documented() -> None:
    documented = _documented()
    documented |= {d.replace("light_1", "light_2") for d in documented}
    assert sorted(_created() - documented) == []


def test_nothing_is_documented_that_does_not_exist() -> None:
    allowed = {f"outlet_{n}" for n in range(1, 11)} | {"timelapse_<tl_id>"}
    assert sorted(_documented() - _created() - allowed) == []


def test_every_service_is_documented() -> None:
    services = Path(__file__).resolve().parents[1] / "custom_components" / "sf" / "services.yaml"
    names = re.findall(r"^([a-z_]+):", services.read_text(encoding="utf-8"), re.M)
    assert len(names) > 20
    assert [n for n in names if f"`sf.{n}`" not in DOC] == []
