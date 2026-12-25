"""Shared test data: a fully read device configuration and helpers to load it into a store.

The blocks follow the wire layouts documented in original/docs/OUTLET_MODES_WIRE.md and the original code tests; every block is "complete" so builder output can be compared with the original
read-modify-write output when the original caches hold the same blocks.
"""
from __future__ import annotations

import copy
import time
from typing import Any

from custom_components.sf.core import store as st
from custom_components.sf.core.api import DeviceType, TempUnit
from custom_components.sf.core.commands import BuildContext, OutletRoute

MAC_RAW = "0A1B2C3D4E01"
UID = "u1"


def _tp(start: int = 28800, end: int = 72000, **extra: Any) -> dict[str, Any]:
    return {"enabled": 1, "weekmask": 127, "startTime": start, "endTime": end, **extra}


def _ct() -> dict[str, Any]:
    return {"weekmask": 127, "startTime": 43200, "openDur": 900, "closeDur": 1800, "times": 5}


def _outlet(mode: int, on: int) -> dict[str, Any]:
    return {"modeType": mode, "mOnOff": on, "cycleTime": _ct(),
            "timePeriod": [_tp(21600, 64800)] + [{"enabled": 0, "weekmask": 127} for _ in range(11)],
            "tempAdd": 2, "humiAdd": 1, "co2Add": 1, "devType": 3, "addWater": {"time": 60}}


MODULES: dict[str, dict[str, Any]] = {
    "light": {"modeType": 1, "lastAutoModeType": 1, "mOnOff": 1, "mLevel": 80,
              "darkTemp": 35.0, "offTemp": 40.0,
              "timePeriod": [_tp(21600, 79200, brightness=80, fadeTime=900)],
              "ppfdPeriod": [{**_tp(21600, 79200, brightness=600, fadeTime=900), "enabled": 0}],
              "ppfdMinBrightness": 20, "ppfdMaxBrightness": 100},
    "light2": {"modeType": 12, "lastAutoModeType": 12, "mOnOff": 0, "mLevel": 0,
               "darkTemp": 0, "offTemp": 0,
               "timePeriod": [{**_tp(25200, 75600, brightness=60, fadeTime=0), "enabled": 0}],
               "ppfdPeriod": [_tp(25200, 75600, brightness=450, fadeTime=600)],
               "ppfdMinBrightness": 30, "ppfdMaxBrightness": 90},
    "fan": {"modeType": 2, "mOnOff": 1, "mLevel": 6, "shakeLevel": 3, "natural": 1,
            "minSpeed": 1, "maxSpeed": 7, "timePeriod": [_tp()], "cycleTime": _ct()},
    "blower": {"modeType": 7, "mOnOff": 1, "mLevel": 55, "minSpeed": 25, "maxSpeed": 80,
               "closeCO2": 1, "timePeriod": [_tp()], "cycleTime": _ct()},
    "heater": {"modeType": 3, "mOnOff": 1, "mLevel": 4, "timePeriod": [_tp()],
               "cycleTime": _ct()},
    "humidifier": {"modeType": 4, "mOnOff": 0, "mLevel": 2, "timePeriod": [_tp()],
                   "cycleTime": _ct()},
    "dehumidifier": {"modeType": 4, "mOnOff": 1, "mLevel": 1, "timePeriod": [_tp()],
                     "cycleTime": _ct()},
}
TARGET = {"dayTime": {"startTime": 27000, "endTime": 70200},
          "temp": {"targetDay": 25.5556, "targetNight": 20.0, "deadband": 1.1111},
          "humi": {"targetDay": 60.0, "targetNight": 55.0, "deadband": 3.0},
          "co2": {"targetDay": 1000.0, "targetNight": 600.0, "deadband": 200.0}}
CALIBRATION = {"temp": -0.5556, "humi": 1.5, "co2": -20, "ppfd": 3.0}
SENCONFIG = [{"id": "AA01", "label": "Front", "soilType": 1, "type": 2,
              "calibration": {"tempSoil": 0.5, "humiSoil": -1.0, "ECSoil": 0.1}},
             {"id": "BB02", "label": "", "soilType": 0, "type": 2,
              "calibration": {"tempSoil": 0.0, "humiSoil": 0.0, "ECSoil": 0.0}}]
ALARM = {"temp": {"enabled": 1, "vmax": 31.1111, "vmin": 18.3333},
         "humi": {"enabled": 0, "vmax": 80, "vmin": 40},
         "vpd": {"enabled": 0, "vmax": 1.8, "vmin": 0.8},
         "co2": {"enabled": 1, "vmax": 1500, "vmin": 500},
         "ppfd": {"enabled": 0, "vmax": 800},
         "tempSoil": {"enabled": 1, "vmax": 29.4444, "vmin": 18.3333},
         "humiSoil": {"enabled": 1, "vmax": 60, "vmin": 40},
         "ECSoil": {"enabled": 1, "vmax": 2.3, "vmin": 1.2},
         "devOffline": 1, "dehumiWaterFull": 0, "lightTemp": 1, "humiWaterLess": 1}
PLAN = {"enabled": 1, "stage": [
    {"stageId": 11, "label": "Veg", "startDate": 100, "endDate": 200, "alarmDate": 0, "color": 2,
     "target": {"temp": {"targetDay": 26.0, "targetNight": 21.0, "deadband": 1.0},
                "humi": {"targetDay": 65.0, "targetNight": 60.0, "deadband": 3.0}},
     "light1": copy.deepcopy(MODULES["light"]), "light2": copy.deepcopy(MODULES["light2"])},
    {"stageId": 12, "label": "Flower", "startDate": 200, "endDate": 300, "alarmDate": 0,
     "color": 3, "target": {"temp": {"targetDay": 24.0}},
     "light1": copy.deepcopy(MODULES["light2"])},
]}
STRIP_BLOCK = {"led": 0, "psmode": 1, **{f"O{n}": _outlet(n % 3, n % 2) for n in range(1, 11)}}
SE_LIGHT = {"label": "light", "scroff": 0, "modeType": 1,
            "timePeriod": [_tp(28800, 72000, brightness=50, fadeTime=1800),
                           {"enabled": 0, "weekmask": 42, "startTime": 0, "endTime": 3600,
                            "brightness": 20, "fadeTime": 0}]}
LAST_LEVEL = {"light": 70, "light2": 40, "fan": 4, "blower": 60, "heater": 3, "humidifier": 2}


def loaded_store(*, plan: bool = True) -> st.ConfigStore:
    """A ConfigStore holding every block above, as read from the device."""
    cs = st.ConfigStore(time.monotonic)
    for module, blk in MODULES.items():
        cs.load(st.module_key(module), blk, "getConfigField")
    cs.load(st.TARGET, TARGET, "getConfigField")
    cs.load(st.CALIBRATION, CALIBRATION, "getConfigFile")
    cs.load(st.SENCONFIG, SENCONFIG, "getConfigFile")
    cs.load(st.ALARM, ALARM, "getConfigFile")
    cs.load(st.PLAN, PLAN if plan else None, "getConfigFile")
    cs.load(st.OUTLET, STRIP_BLOCK, "getConfigField")
    cs.load(st.module_key("ps5"), STRIP_BLOCK, "getConfigField")
    cs.load(st.SE_LIGHT, SE_LIGHT, "getConfigFile")
    return cs


def context(cs: st.ConfigStore | None = None, *, unit: TempUnit = TempUnit.FAHRENHEIT,
            plan_active: bool = False, route_block: str = "outlet",
            device_type: DeviceType = DeviceType.PS5) -> BuildContext:
    cs = cs or loaded_store()
    live = st.LiveState()
    live.last_level.update(LAST_LEVEL)
    for module, blk in MODULES.items():
        live.views[module] = copy.deepcopy(blk)
    return BuildContext(store=cs, live=live, unit=unit, device_type=device_type,
                        plan_active=plan_active, plan_stage_id=12,
                        outlet_route=OutletRoute(route_block, cs), new_outlet_modes=True,
                        new_stage_id=lambda i: 1_000_000 + i)
