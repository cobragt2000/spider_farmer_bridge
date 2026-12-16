"""Controller entities created from what a device reports.

``build_device_entities(device, evidence, unit)`` returns the descriptions for the groups the
evidence allows; ``evidence.blocks=None`` returns every group the type can have (used to compute
the full set for renames and pruning's ``blocks=None``).
"""
from __future__ import annotations

from typing import Any

from ...const import OBJECT_PREFIX
from ...core.api import TempUnit
from ...core.devices.units import abs_bound
from .base import (
    FAN_MODE_OPTIONS,
    FULL_TYPES,
    DeviceRef,
    Evidence,
    SfEntityDescription,
    outlet_count,
)
from .climate import climate_entities, se_light_entities

_RUN_MODES = ("Prioritize Temperature", "Prioritize Humidity", "Temperature Only", "Humidity Only",
              "Temperature & Humidity")
_SIMPLE_MODES = ("Manual", "Time Slot", "Cycle", "Environment")


def delta_bound(f: float, unit: TempUnit) -> float:
    """A °F temperature-difference bound literal in the display unit."""
    return f if unit is TempUnit.FAHRENHEIT else round(float(f) * 5 / 9)


def build_device_entities(device: DeviceRef, evidence: Evidence, unit: TempUnit,
                          include_outlets: bool = True,
                          cloud: bool = False) -> list[SfEntityDescription]:
    """original ``build_device_entities``."""
    dtype = device.dtype
    want = evidence.want
    slot = device.slot

    def d(platform: str, fld: str, name: str, **kw: Any) -> SfEntityDescription:
        return SfEntityDescription(platform=platform, key=fld, name=name, device=device, **kw)

    out: list[SfEntityDescription] = []
    if dtype in FULL_TYPES:
        out += _air_sensors(d, want, slot)
    if dtype in ("cb", "ps5", "ps10", "st", "se"):
        out += [d("sensor", "fw_version", "Firmware Version", icon="mdi:chip",
                  entity_category="diagnostic"),
                d("sensor", "hw_version", "Hardware Version", icon="mdi:memory",
                  entity_category="diagnostic")]
        if cloud:                 # the firmware update entity needs a Spider Farmer account
            out.append(d("update", "firmware", "Firmware"))
    if dtype in FULL_TYPES and want("sensor:humi"):
        out.append(d("sensor", "ai_confidence", "AI Confidence", unit="%",
                     entity_category="diagnostic", icon="mdi:brain", kind="ai"))
    if want("sys"):
        out += [
            d("sensor", "uptime", "Uptime", unit="s", device_class="duration",
              state_class="measurement", icon="mdi:timer-outline", entity_category="diagnostic"),
            d("sensor", "wifi_rssi", "WiFi Signal", unit="dBm", device_class="signal_strength",
              state_class="measurement", icon="mdi:wifi", entity_category="diagnostic"),
            d("binary_sensor", "wifi_connected", "WiFi Connected", icon="mdi:wifi-check",
              entity_category="diagnostic"),
            d("binary_sensor", "eth_connected", "Ethernet Connected", icon="mdi:ethernet",
              entity_category="diagnostic"),
        ]
    if want("power"):
        out += [
            d("sensor", "pm_power", "Power", unit="W", device_class="power",
              state_class="measurement", icon="mdi:flash"),
            d("sensor", "pm_voltage", "Voltage", unit="V", device_class="voltage",
              state_class="measurement", icon="mdi:sine-wave"),
            d("sensor", "pm_current", "Current", unit="A", device_class="current",
              state_class="measurement", icon="mdi:current-ac"),
            d("sensor", "pm_energy", "Energy", unit="kWh", device_class="energy",
              state_class="total_increasing", icon="mdi:lightning-bolt"),
        ]
    if dtype in ("cb", "st"):
        out.append(d("number", "display_off", "Display Off", unit="min", num_mode="box",
                     min_value=0, max_value=10, step=1, default_value=0,
                     entity_category="config", icon="mdi:monitor-off"))
    if dtype in FULL_TYPES:
        out.append(d("button", "reboot", "Reboot", kind="reboot", entity_category="diagnostic",
                     icon="mdi:restart"))
        if want("sensor:isDaySensor"):
            out.append(d("binary_sensor", "is_day_sensor", "Daytime (Light Sensor)",
                         icon="mdi:weather-sunny"))
        if want("sensor:isDayEnvTarget"):
            out.append(d("binary_sensor", "is_day_env_target", "Daytime (Schedule)",
                         icon="mdi:sun-clock"))
    if device.has_outlets and include_outlets:
        out += [d("switch", f"outlet_{n}", f"Outlet {n}", device_class="outlet")
                for n in range(1, outlet_count(dtype) + 1)]
    if device.has_outlets and dtype in ("ps5", "ps10"):
        out += [d("switch", "indicator_light", "Indicator Light", icon="mdi:led-on", kind="led"),
                d("select", "outlet_mode", "Operating Mode", options=("Standalone", "Smart"),
                  icon="mdi:cloud-cog", entity_category="diagnostic")]
    if want("light"):
        out.append(d("light", "light_1", "Light 1", icon="mdi:lightbulb", kind="light_1"))
    if device.has_light2 and want("light2"):
        out.append(d("light", "light_2", "Light 2", icon="mdi:lightbulb", kind="light_2"))
    if device.has_fan and want("blower"):
        out += _blower(d, slot)
    if device.has_fan and want("fan"):
        out += _fan(d, slot)
    if want("light"):
        out.append(d("sensor", "light_1_brightness", "Light 1 Brightness", unit="%",
                     state_class="measurement", icon="mdi:brightness-percent"))
    if device.has_light2 and want("light2"):
        out.append(d("sensor", "light_2_brightness", "Light 2 Brightness", unit="%",
                     state_class="measurement", icon="mdi:brightness-percent"))
    for lf, ln, cf in (("light_1", "Light 1", "light"), ("light_2", "Light 2", "light2")):
        if cf == "light2" and not device.has_light2:
            continue
        if want(cf):
            out += _light_settings(d, lf, ln, cf, unit)
    if dtype in FULL_TYPES:
        out += climate_entities(d, want, slot)
    if dtype == "se" and want("selight"):
        out += se_light_entities(d, slot)
    return out


def _air_sensors(d: Any, want: Any, slot: str | None) -> list[SfEntityDescription]:
    out: list[SfEntityDescription] = []
    if want("sensor:temp"):
        out.append(d("sensor", "temperature", "Temperature", unit="°C", device_class="temperature",
                     state_class="measurement", icon="mdi:thermometer", precision=2))
    if want("sensor:humi"):
        out.append(d("sensor", "humidity", "Humidity", unit="%", device_class="humidity",
                     state_class="measurement", icon="mdi:water-percent", precision=2))
    if want("sensor:co2"):
        out.append(d("sensor", "co2", "CO2", unit="ppm", device_class="carbon_dioxide",
                     state_class="measurement", icon="mdi:molecule-co2"))
    if want("sensor:vpd"):
        out.append(d("sensor", "vpd", "VPD Air", unit="kPa", state_class="measurement",
                     icon="mdi:gauge", precision=2, object_id=f"{OBJECT_PREFIX}{slot}_vpd"))
    if want("sensor:temp") and want("sensor:humi"):
        out += [
            d("sensor", "leaf_vpd", "VPD Leaf", unit="kPa", state_class="measurement",
              icon="mdi:leaf", precision=2, kind="leaf_vpd", object_id=f"{OBJECT_PREFIX}{slot}_leaf_vpd"),
            d("number", "leaf_offset", "Leaf Offset (Day)", icon="mdi:thermometer-minus",
              num_mode="box", min_value=-10, max_value=5, step=0.1, default_value=-2.0,
              kind="leaf_offset", entity_category="config", object_id=f"{OBJECT_PREFIX}{slot}_leaf_offset"),
            d("number", "leaf_offset_night", "Leaf Offset (Night)", icon="mdi:thermometer-minus",
              num_mode="box", min_value=-10, max_value=5, step=0.1, default_value=0.0,
              kind="leaf_offset", entity_category="config",
              object_id=f"{OBJECT_PREFIX}{slot}_leaf_offset_night"),
            d("number", "leaf_vpd_min", "Leaf VPD Min", unit="kPa",
              icon="mdi:arrow-collapse-down", num_mode="box", min_value=0, max_value=4,
              step=0.05, default_value=0.8, kind="leaf_target", entity_category="config"),
            d("number", "leaf_vpd_max", "Leaf VPD Max", unit="kPa", icon="mdi:arrow-collapse-up",
              num_mode="box", min_value=0, max_value=4, step=0.05, default_value=1.2,
              kind="leaf_target", entity_category="config"),
        ]
    if want("sensor:ppfd"):
        out.append(d("sensor", "ppfd", "PPFD", unit="µmol/m²/s", state_class="measurement",
                     icon="mdi:white-balance-sunny"))
    if want("sensor:temp") or want("sensor:humi") or want("sensorHeating"):
        out += [
            d("binary_sensor", "sensor_cleaning", "Sensor Cleaning", icon="mdi:broom"),
            d("sensor", "sensor_cleaning_remaining", "Sensor Cleaning Time", unit="s",
              device_class="duration", icon="mdi:timer-sand"),
            d("sensor", "sensor_cleaning_phase", "Sensor Cleaning Phase",
              entity_category="diagnostic", icon="mdi:progress-clock"),
        ]
    return out


def _sched(d: Any, prefix: str, label: str, block: str) -> list[SfEntityDescription]:
    return [
        d("text", f"{prefix}_schedule_start", f"{label} Schedule Start", icon="mdi:clock-start",
          command_field=block, command_subfield="schedule_start"),
        d("text", f"{prefix}_schedule_stop", f"{label} Schedule Stop", icon="mdi:clock-end",
          command_field=block, command_subfield="schedule_end"),
    ]


def _cycle(d: Any, prefix: str, label: str, block: str) -> list[SfEntityDescription]:
    return [
        d("text", f"{prefix}_cycle_start", f"{label} Cycle Start", icon="mdi:clock-start",
          command_field=block, command_subfield="cycle_start"),
        d("text", f"{prefix}_cycle_run", f"{label} Cycle Run", kind="duration",
          icon="mdi:timer-play", command_field=block, command_subfield="cycle_run"),
        d("text", f"{prefix}_cycle_off", f"{label} Cycle Off", kind="duration",
          icon="mdi:timer-off", command_field=block, command_subfield="cycle_off"),
        d("number", f"{prefix}_cycle_times", f"{label} Cycle Times", icon="mdi:repeat",
          num_mode="box", min_value=1, max_value=100, command_field=block,
          command_subfield="cycle_times"),
    ]


def _blower(d: Any, slot: str | None) -> list[SfEntityDescription]:
    pin = (lambda s: f"{OBJECT_PREFIX}{slot}_{s}") if slot else (lambda s: None)
    return [
        d("fan", "blower", "Blower", icon="mdi:fan", kind="blower"),
        d("sensor", "blower_speed", "Blower Speed", unit="%", state_class="measurement",
          icon="mdi:speedometer"),
        d("number", "blower_speed_set", "Blower Speed (set)", object_id=pin("blower_speed"),
          unit="%", icon="mdi:speedometer", kind="blower", command_field="blower",
          command_subfield="percentage", min_value=0, max_value=100, step=5),
        d("sensor", "blower_mode", "Blower Mode", device_class="enum", options=FAN_MODE_OPTIONS,
          icon="mdi:cog"),
        d("select", "blower_mode_set", "Blower Mode (set)", icon="mdi:cog",
          object_id=pin("blower_mode_set"), options=_SIMPLE_MODES, command_field="blower",
          command_subfield="mode"),
        d("select", "blower_run_mode", "Blower Run Mode", icon="mdi:cog-sync", options=_RUN_MODES,
          command_field="blower", command_subfield="env_submode"),
        *_sched(d, "blower", "Blower", "blower"),
        d("number", "blower_running_speed", "Blower Running Speed", unit="%",
          icon="mdi:speedometer", num_mode="box", min_value=0, max_value=100,
          command_field="blower", command_subfield="schedule_speed"),
        d("number", "blower_standby_speed", "Blower Standby Speed", unit="%",
          icon="mdi:speedometer-slow", num_mode="box", min_value=0, max_value=100,
          command_field="blower", command_subfield="standby_speed"),
        *_cycle(d, "blower", "Blower", "blower"),
        d("switch", "blower_close_co2", "Blower Close CO2", icon="mdi:molecule-co2",
          command_field="blower", command_subfield="close_co2", kind="toggle"),
    ]


def _fan(d: Any, slot: str | None) -> list[SfEntityDescription]:
    pin = (lambda s: f"{OBJECT_PREFIX}{slot}_{s}") if slot else (lambda s: None)
    return [
        d("fan", "fan", "Fan", icon="mdi:fan", kind="fan"),
        d("sensor", "fan_gear", "Fan Speed", state_class="measurement", icon="mdi:speedometer"),
        d("number", "fan_gear_set", "Fan Speed (set)", object_id=pin("fan_speed"), unit="%",
          icon="mdi:speedometer", kind="fan", command_field="fan", command_subfield="percentage",
          min_value=0, max_value=100, step=10),
        d("sensor", "fan_oscillation", "Fan Oscillation", state_class="measurement",
          icon="mdi:rotate-3d-variant"),
        d("binary_sensor", "fan_natural_wind", "Fan Natural Wind", icon="mdi:weather-windy"),
        d("number", "fan_oscillation_set", "Fan Oscillation (set)",
          object_id=pin("fan_oscillation"), icon="mdi:rotate-3d-variant", command_field="fan",
          command_subfield="oscillation_level", min_value=0, max_value=10),
        d("switch", "fan_natural_wind_set", "Fan Natural Wind (set)",
          object_id=pin("fan_natural_wind"), icon="mdi:weather-windy", command_field="fan",
          command_subfield="natural_wind", kind="toggle"),
        d("sensor", "fan_mode", "Fan Mode", device_class="enum", options=FAN_MODE_OPTIONS,
          icon="mdi:cog"),
        d("select", "fan_mode_set", "Fan Mode (set)", icon="mdi:cog", object_id=pin("fan_mode_set"),
          options=_SIMPLE_MODES, command_field="fan", command_subfield="mode"),
        d("select", "fan_run_mode", "Fan Run Mode", icon="mdi:cog-sync", options=_RUN_MODES,
          command_field="fan", command_subfield="env_submode"),
        *_sched(d, "fan", "Fan", "fan"),
        d("number", "fan_schedule_gear", "Fan Schedule Gear", icon="mdi:speedometer",
          num_mode="box", min_value=0, max_value=10, command_field="fan",
          command_subfield="schedule_speed"),
        d("number", "fan_standby_speed", "Fan Standby Speed", icon="mdi:speedometer-slow",
          num_mode="box", min_value=0, max_value=10, command_field="fan",
          command_subfield="standby_speed"),
        *_cycle(d, "fan", "Fan", "fan"),
    ]


def _light_settings(d: Any, lf: str, ln: str, cf: str, unit: TempUnit
                    ) -> list[SfEntityDescription]:
    """original."""
    top = abs_bound(122, unit)
    return [
        d("select", f"{lf}_mode", f"{ln} Mode", icon="mdi:cog",
          options=("Manual", "Time Slot", "PPFD", "PPFD - Plan"), command_field=cf,
          command_subfield="mode"),
        d("number", f"{lf}_go_dark", f"{ln} Go Dark", unit=unit.value, icon="mdi:weather-night",
          num_mode="box", min_value=0, max_value=top, command_field=cf,
          command_subfield="dim_threshold"),
        d("number", f"{lf}_turn_off", f"{ln} Turn Off", unit=unit.value, icon="mdi:lightbulb-off",
          num_mode="box", min_value=0, max_value=top, command_field=cf,
          command_subfield="off_threshold"),
        d("text", f"{lf}_schedule_start", f"{ln} Schedule Start", icon="mdi:clock-start",
          command_field=cf, command_subfield="schedule_start"),
        d("text", f"{lf}_schedule_stop", f"{ln} Schedule Stop", icon="mdi:clock-end",
          command_field=cf, command_subfield="schedule_end"),
        d("number", f"{lf}_schedule_brightness", f"{ln} Schedule Brightness", unit="%",
          icon="mdi:brightness-percent", num_mode="box", min_value=11, max_value=100,
          command_field=cf, command_subfield="schedule_brightness"),
        d("number", f"{lf}_fade", f"{ln} Fade", unit="min", icon="mdi:weather-sunset",
          num_mode="box", min_value=0, max_value=60, command_field=cf,
          command_subfield="fade_minutes"),
        d("number", f"{lf}_ppfd_target", f"{ln} PPFD Target", unit="µmol",
          icon="mdi:white-balance-sunny", num_mode="box", min_value=20, max_value=2000, step=10,
          command_field=cf, command_subfield="ppfd_target"),
        d("text", f"{lf}_ppfd_start", f"{ln} PPFD Start", icon="mdi:clock-start",
          command_field=cf, command_subfield="ppfd_start"),
        d("text", f"{lf}_ppfd_stop", f"{ln} PPFD Stop", icon="mdi:clock-end", command_field=cf,
          command_subfield="ppfd_end"),
        d("number", f"{lf}_ppfd_fade", f"{ln} PPFD Fade", unit="min", icon="mdi:weather-sunset",
          num_mode="box", min_value=0, max_value=30, command_field=cf,
          command_subfield="ppfd_fade_minutes"),
        d("number", f"{lf}_ppfd_min", f"{ln} Dimming Range Min", unit="%",
          icon="mdi:brightness-5", num_mode="box", min_value=11, max_value=100, command_field=cf,
          command_subfield="ppfd_min"),
        d("number", f"{lf}_ppfd_max", f"{ln} Dimming Range Max", unit="%",
          icon="mdi:brightness-7", num_mode="box", min_value=11, max_value=100, command_field=cf,
          command_subfield="ppfd_max"),
    ]
