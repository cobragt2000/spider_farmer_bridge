"""Entities created lazily: soil probes, outlet modes, logs, plan, calibration, environment.

original. Every builder takes the device's :class:`DeviceRef`.
"""
from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from ...const import OBJECT_PREFIX
from ...core.api import TempUnit
from ...core.devices.outlet import (
    AUTO_REFILL,
    HEAT_MAX_F,
    HEAT_MIN_F,
    REFILL_MAX,
    REFILL_MIN,
    SUBSTRATE_HEATING,
)
from ...core.devices.units import abs_bound
from .. import naming
from .base import SUBSTRATE_OPTIONS, DeviceRef, SfEntityDescription, outlet_modes
from .device import delta_bound

SOIL_READING_SPECS = (
    ("temperature", "Temperature", "°C", "temperature", "mdi:thermometer"),
    ("moisture", "Moisture", "%", "moisture", "mdi:water-percent"),
    ("ec", "EC", "mS/cm", None, "mdi:flash"),
)


def soil_entities(device: DeviceRef, sensor_id: str, soil_slot: str | None,
                  name_label: str | None = None) -> list[SfEntityDescription]:
    """Three readings per probe."""
    safe = naming.soil_safe(sensor_id)
    app_label = (name_label or "").strip()
    probe = naming.soil_slot_tail(soil_slot) if soil_slot else str(sensor_id)
    label = app_label or f"Soil {probe}"
    placeholders = {"label": app_label} if app_label else {"probe": probe}
    prefix = "soil_named" if app_label else "soil_probe"
    return [
        SfEntityDescription(
            platform="sensor", key=f"soil_{safe}_{suffix}", name=f"{label} {word}",
            translation_key=f"{prefix}_{suffix}", translation_placeholders=dict(placeholders),
            device=device, unit=unit, icon=icon, device_class=dclass, state_class="measurement",
            precision=2, object_id=naming.soil_object_id(device.slot, soil_slot, suffix))
        for suffix, word, unit, dclass, icon in SOIL_READING_SPECS
    ]


def soil_avg_entities(device: DeviceRef) -> list[SfEntityDescription]:
    """Per-device averages."""
    slot = device.slot
    return [
        SfEntityDescription(
            platform="sensor", key=f"soil_avg_{suffix}", name=f"Soil Avg {word}", device=device,
            unit=unit, icon=icon, device_class=dclass, state_class="measurement", precision=2,
            object_id=f"{OBJECT_PREFIX}{slot}_soil_avg_{suffix}" if slot else None)
        for suffix, word, unit, dclass, icon in SOIL_READING_SPECS
    ]


def soil_calibration_entities(device: DeviceRef, sensor_id: str, soil_slot: str | None,
                              unit: TempUnit, include_substrate: bool = True
                              ) -> list[SfEntityDescription]:
    """Per-probe offsets + substrate."""
    safe = naming.soil_safe(sensor_id)
    probe = naming.soil_slot_tail(soil_slot) if soil_slot else str(sensor_id)
    base = f"Soil {probe}"
    slot = device.slot

    def oid(suffix: str) -> str | None:
        return f"{OBJECT_PREFIX}{slot}_{soil_slot}_{suffix}" if (slot and soil_slot) else None

    def num(suffix: str, label: str, unit_: str, icon: str, *, lo: float, hi: float,
            step: float) -> SfEntityDescription:
        return SfEntityDescription(
            platform="number", key=f"soil_{safe}_{suffix}", name=f"{base} {label}",
            translation_key=f"soil_probe_{suffix}", translation_placeholders={"probe": probe},
            device=device, unit=unit_, kind="cal", min_value=lo, max_value=hi, step=step,
            num_mode="box", entity_category="diagnostic", icon=icon, object_id=oid(suffix))

    out = [
        num("cal_temp", "Temp Calibration", unit.value, "mdi:thermometer",
            lo=delta_bound(-20, unit), hi=delta_bound(20, unit), step=0.1),
        num("cal_moisture", "Moisture Calibration", "%", "mdi:water-percent", lo=-20, hi=20,
            step=0.1),
        num("cal_ec", "EC Calibration", "mS/cm", "mdi:flash", lo=-5, hi=5, step=0.1),
    ]
    if include_substrate:
        out.append(SfEntityDescription(
            platform="select", key=f"soil_{safe}_substrate", name=f"{base} Substrate",
            translation_key="soil_probe_substrate", translation_placeholders={"probe": probe},
            device=device, options=SUBSTRATE_OPTIONS, entity_category="diagnostic",
            icon="mdi:layers-outline", object_id=oid("substrate")))
    return out


def outlet_mode_select(device: DeviceRef, n: int) -> SfEntityDescription:
    return SfEntityDescription(platform="select", key=f"outlet_{n}_mode", name=f"Outlet {n} Mode",
                               device=device, options=outlet_modes(device.dtype), icon="mdi:tune-variant")


def outlet_mode_config(device: DeviceRef, n: int, mode: str,
                       soil_options: Sequence[str] | None = None,
                       unit: TempUnit = TempUnit.FAHRENHEIT) -> list[SfEntityDescription]:
    """Per-mode config entities of one outlet."""
    slot = device.slot

    def e(platform: str, suffix: str, label: str, **kw: Any) -> SfEntityDescription:
        fld = f"outlet_{n}_{suffix}"
        return SfEntityDescription(platform=platform, key=fld, name=f"Outlet {n} {label}",
                                   device=device, object_id=f"{OBJECT_PREFIX}{slot}_{fld}" if slot else None,
                                   mode_group=mode, **kw)

    if mode == "Time Slot":
        return [
            e("select", "ts_type", "Week", options=("Daily", "Custom"), icon="mdi:calendar-clock"),
            e("text", "ts_start", "Start", icon="mdi:clock-start"),
            e("text", "ts_stop", "Stop", icon="mdi:clock-end"),
            e("sensor", "ts_schedule", "Schedule", kind="schedule", icon="mdi:calendar-clock",
              entity_category="diagnostic"),
        ]
    if mode == "Cycle":
        return [
            e("text", "cycle_start", "Start", icon="mdi:clock-start"),
            e("number", "cycle_run", "Run Duration Min", unit="min", min_value=0, max_value=1440,
              icon="mdi:timer-play"),
            e("number", "cycle_off", "Off Duration Min", unit="min", min_value=0, max_value=1440,
              icon="mdi:timer-off"),
            e("number", "cycle_times", "Execution Times", min_value=1, max_value=100,
              icon="mdi:repeat"),
        ]
    if mode == "Temperature":
        return [e("select", "temp_device", "Device Type", options=("Cooling", "Heating"),
                  icon="mdi:thermometer")]
    if mode == "Humidity":
        return [e("select", "humidity_device", "Device Type",
                  options=("Dehumidifying", "Humidifying"), icon="mdi:water-percent")]
    if mode == "CO2":
        return [e("select", "co2_device", "Device Type", options=("Aeration", "Exhaust"),
                  icon="mdi:molecule-co2")]
    if mode == "Drip Irrigation":
        return [
            e("select", "drip_soil", "Sensor",
              options=tuple(soil_options) if soil_options else ("Average",), icon="mdi:water"),
            e("number", "drip_avg", "Average Target", unit="%", min_value=0, max_value=100,
              icon="mdi:water-percent"),
        ]
    if mode == SUBSTRATE_HEATING:
        lo, hi = abs_bound(HEAT_MIN_F, unit), abs_bound(HEAT_MAX_F, unit)
        return [
            e("number", "heat_target", "Heating Target", unit=unit.value, min_value=lo,
              max_value=hi, icon="mdi:thermometer-high"),
            e("number", "heat_trigger", "Heating Trigger", unit=unit.value, min_value=lo,
              max_value=hi, icon="mdi:thermometer-low"),
        ]
    if mode == AUTO_REFILL:
        return [e("number", "refill_max", "Refill Max Duration", unit="min",
                  min_value=REFILL_MIN, max_value=REFILL_MAX, icon="mdi:timer-sand")]
    return []


def _diag(device: DeviceRef, platform: str, key: str, name: str, *, kind: str, icon: str,
          category: str = "diagnostic") -> SfEntityDescription:
    slot = device.slot
    return SfEntityDescription(platform=platform, key=key, name=name, kind=kind, device=device,
                               entity_category=category, icon=icon,
                               object_id=f"{OBJECT_PREFIX}{slot}_{key}" if slot else None)


def alarms_entity(device: DeviceRef) -> SfEntityDescription:
    return _diag(device, "sensor", "alarms", "Alarms", kind="alarms", icon="mdi:bell-alert")


def alarm_settings_entity(device: DeviceRef) -> SfEntityDescription:
    return _diag(device, "sensor", "alarm_settings", "Alarm Settings", kind="alarm_settings",
                 icon="mdi:bell-cog")


def plan_entities(device: DeviceRef) -> list[SfEntityDescription]:
    return [_diag(device, "sensor", "plan", "Planting Plan", kind="plan", icon="mdi:sprout"),
            _diag(device, "switch", "plan_enabled", "Planting Plan Enabled", kind="plan",
                  icon="mdi:sprout", category="config")]


def air_calibration_entities(device: DeviceRef, unit: TempUnit) -> list[SfEntityDescription]:
    """original."""
    slot = device.slot

    def num(key: str, name: str, unit_: str, icon: str, *, lo: float, hi: float, step: float
            ) -> SfEntityDescription:
        return SfEntityDescription(platform="number", key=key, name=name, device=device,
                                   unit=unit_, kind="cal", min_value=lo, max_value=hi, step=step,
                                   num_mode="box", entity_category="diagnostic", icon=icon,
                                   object_id=f"{OBJECT_PREFIX}{slot}_{key}" if slot else None)

    return [
        num("cal_air_temp", "Air Temp Calibration", unit.value, "mdi:thermometer",
            lo=delta_bound(-18, unit), hi=delta_bound(18, unit), step=0.1),
        num("cal_air_humidity", "Air Humidity Calibration", "%", "mdi:water-percent", lo=-20,
            hi=20, step=0.1),
        num("cal_ppfd", "PPFD Calibration", "µmol/m²/s", "mdi:white-balance-sunny", lo=-20,
            hi=20, step=0.1),
        num("cal_co2", "CO2 Calibration", "ppm", "mdi:molecule-co2", lo=-200, hi=200, step=10),
    ]


def env_entities(device: DeviceRef, unit: TempUnit, include_co2: bool = True
                 ) -> list[SfEntityDescription]:
    """Environment targets on their own sub-device."""
    slot = device.slot
    host = device.name

    def e(platform: str, key: str, name: str, **kw: Any) -> SfEntityDescription:
        return SfEntityDescription(
            platform=platform, key=key, name=name, device=device,
            object_id=f"{OBJECT_PREFIX}{slot}_{key}" if slot else None, device_key="env",
            device_translation_key="environment",
            device_translation_placeholders={"device": host}, **kw)

    u = unit.value
    out = [
        e("text", "env_day_start", "Day Cycle Start", icon="mdi:weather-sunny"),
        e("text", "env_day_end", "Day Cycle Stop", icon="mdi:weather-night"),
        e("number", "env_temp_day", "Temp Target Day", unit=u, min_value=abs_bound(32, unit),
          max_value=abs_bound(122, unit), num_mode="box", icon="mdi:thermometer"),
        e("number", "env_temp_night", "Temp Target Night", unit=u, min_value=abs_bound(32, unit),
          max_value=abs_bound(122, unit), num_mode="box", icon="mdi:thermometer"),
        e("number", "env_temp_deadband", "Temp Dead Zone", unit=u,
          min_value=delta_bound(1, unit) or 1, max_value=delta_bound(18, unit), num_mode="box",
          icon="mdi:arrow-expand-vertical"),
        e("number", "env_humi_day", "Humidity Target Day", unit="%", min_value=0, max_value=100,
          num_mode="box", icon="mdi:water-percent"),
        e("number", "env_humi_night", "Humidity Target Night", unit="%", min_value=0,
          max_value=100, num_mode="box", icon="mdi:water-percent"),
        e("number", "env_humi_deadband", "Humidity Dead Zone", unit="%", min_value=1,
          max_value=10, num_mode="box", icon="mdi:arrow-expand-vertical"),
        e("number", "env_co2_day", "CO2 Target Day", unit="ppm", min_value=300, max_value=2500,
          step=10, num_mode="box", icon="mdi:molecule-co2"),
        e("number", "env_co2_night", "CO2 Target Night", unit="ppm", min_value=300,
          max_value=2500, step=10, num_mode="box", icon="mdi:molecule-co2"),
        e("number", "env_co2_deadband", "CO2 Dead Zone", unit="ppm", min_value=10, max_value=250,
          step=10, num_mode="box", icon="mdi:arrow-expand-vertical"),
    ]
    if not include_co2:
        out = [x for x in out if not x.key.startswith("env_co2")]
    return out
