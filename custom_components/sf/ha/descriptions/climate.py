"""Climate accessories and the standalone SE light."""
from __future__ import annotations

from typing import Any

from ...const import OBJECT_PREFIX
from .base import CLIMATE_MODE_OPTIONS, SfEntityDescription


def _common(d: Any, mod: str, label: str) -> list[SfEntityDescription]:
    """Schedule and cycle controls every climate accessory has."""
    return [
        d("text", f"{mod}_schedule_start", f"{label} Schedule Start", icon="mdi:clock-start",
          command_field=mod, command_subfield="schedule_start"),
        d("text", f"{mod}_schedule_stop", f"{label} Schedule Stop", icon="mdi:clock-end",
          command_field=mod, command_subfield="schedule_end"),
        d("text", f"{mod}_cycle_start", f"{label} Cycle Start", icon="mdi:clock-start",
          command_field=mod, command_subfield="cycle_start"),
        d("text", f"{mod}_cycle_run", f"{label} Cycle Run", kind="duration", icon="mdi:timer-play",
          command_field=mod, command_subfield="cycle_run"),
        d("text", f"{mod}_cycle_off", f"{label} Cycle Off", kind="duration", icon="mdi:timer-off",
          command_field=mod, command_subfield="cycle_off"),
        d("number", f"{mod}_cycle_times", f"{label} Cycle Times", icon="mdi:repeat",
          num_mode="box", min_value=1, max_value=100, command_field=mod,
          command_subfield="cycle_times"),
    ]


def climate_entities(d: Any, want: Any, slot: str | None) -> list[SfEntityDescription]:
    pin = (lambda s: f"{OBJECT_PREFIX}{slot}_{s}") if slot else (lambda s: None)
    out: list[SfEntityDescription] = []
    if want("humidifier"):
        out += [
            d("switch", "humidifier", "Humidifier", icon="mdi:air-humidifier", kind="climate"),
            d("number", "humidifier_level_set", "Humidifier Level (set)",
              object_id=pin("humidifier_level"), icon="mdi:water-percent",
              command_field="humidifier", command_subfield="level", min_value=1, max_value=4,
              num_mode="box"),
            d("binary_sensor", "humidifier_active", "Humidifier Active", icon="mdi:water"),
            d("sensor", "humidifier_level", "Humidifier Level", icon="mdi:water-percent"),
            d("sensor", "humidifier_mode", "Humidifier Mode", device_class="enum",
              options=CLIMATE_MODE_OPTIONS, icon="mdi:cog"),
            d("sensor", "humidifier_water", "Humidifier Tank", device_class="enum",
              options=("Full", "Empty"), icon="mdi:water"),
            d("select", "humidifier_mode_set", "Humidifier Mode (set)", icon="mdi:cog",
              object_id=pin("humidifier_mode_set"),
              options=("Manual", "Time Slot", "Cycle", "Humidity"), command_field="humidifier",
              command_subfield="mode"),
            d("select", "humidifier_gear", "Humidifier Gear", icon="mdi:water-percent",
              options=("Automatic", "1", "2", "3", "4"), command_field="humidifier",
              command_subfield="auto_gear"),
            *_common(d, "humidifier", "Humidifier"),
        ]
    if want("dehumidifier"):
        out += [
            d("switch", "dehumidifier", "Dehumidifier", icon="mdi:air-humidifier-off",
              kind="climate"),
            d("select", "dehumidifier_level_set", "Dehumidifier Level (set)",
              object_id=pin("dehumidifier_level"), icon="mdi:air-humidifier-off",
              command_field="dehumidifier", command_subfield="level", options=("Low", "High")),
            d("binary_sensor", "dehumidifier_active", "Dehumidifier Active",
              icon="mdi:air-humidifier-off"),
            d("sensor", "dehumidifier_level", "Dehumidifier Level", device_class="enum",
              options=("Off", "Low", "High"), icon="mdi:air-humidifier-off"),
            d("sensor", "dehumidifier_mode", "Dehumidifier Mode", device_class="enum",
              options=CLIMATE_MODE_OPTIONS, icon="mdi:cog"),
            d("sensor", "dehumidifier_tank", "Dehumidifier Tank", device_class="enum",
              options=("Empty", "Full"), icon="mdi:cup-water"),
            d("select", "dehumidifier_mode_set", "Dehumidifier Mode (set)", icon="mdi:cog",
              object_id=pin("dehumidifier_mode_set"),
              options=("Manual", "Time Slot", "Cycle", "Humidity"),
              command_field="dehumidifier", command_subfield="mode"),
            *_common(d, "dehumidifier", "Dehumidifier"),
        ]
    if want("heater"):
        out += [
            d("switch", "heater", "Heater", icon="mdi:radiator", kind="climate"),
            d("number", "heater_level_set", "Heater Level (set)", object_id=pin("heater_level"),
              icon="mdi:radiator", command_field="heater", command_subfield="level",
              min_value=1, max_value=10),
            d("binary_sensor", "heater_active", "Heater Active", icon="mdi:radiator"),
            d("sensor", "heater_level", "Heater Level", icon="mdi:radiator"),
            d("sensor", "heater_mode", "Heater Mode", device_class="enum",
              options=CLIMATE_MODE_OPTIONS, icon="mdi:cog"),
            d("sensor", "heater_status", "Heater Status", device_class="enum",
              options=("OK", "Alarm"), icon="mdi:fire"),
            d("select", "heater_mode_set", "Heater Mode (set)", icon="mdi:cog",
              object_id=pin("heater_mode_set"),
              options=("Manual", "Time Slot", "Cycle", "Temperature"), command_field="heater",
              command_subfield="mode"),
            d("select", "heater_gear", "Heater Gear", icon="mdi:fire",
              options=("Automatic", *(str(i) for i in range(1, 11))), command_field="heater",
              command_subfield="auto_gear"),
            *_common(d, "heater", "Heater"),
        ]
    return out


def se_light_entities(d: Any, slot: str | None) -> list[SfEntityDescription]:
    """original."""
    return [
        d("light", "se_light", "Light", kind="se"),
        d("select", "se_mode_set", "Mode (set)", icon="mdi:cog",
          object_id=(f"{OBJECT_PREFIX}{slot}_mode" if slot else None),
          options=("Manual", "Automatic", "Linked"), command_field="se_mode"),
        d("text", "se_schedule_start_set", "Schedule Start", icon="mdi:clock-start",
          command_field="se_light", command_subfield="schedule_start"),
        d("text", "se_schedule_end_set", "Schedule Stop", icon="mdi:clock-end",
          command_field="se_light", command_subfield="schedule_end"),
        d("number", "se_schedule_brightness_set", "Schedule Brightness", unit="%",
          icon="mdi:brightness-percent", command_field="se_light",
          command_subfield="schedule_brightness", min_value=11, max_value=100),
        d("number", "se_sunrise_minutes_set", "Sunrise/Sunset Fade", unit="min",
          icon="mdi:weather-sunset", command_field="se_light",
          command_subfield="sunrise_minutes", min_value=0, max_value=30),
        d("sensor", "se_brightness", "Brightness", unit="%", state_class="measurement",
          icon="mdi:brightness-percent"),
        d("sensor", "se_mode", "Mode", icon="mdi:cog"),
        d("binary_sensor", "se_active", "Active", icon="mdi:lightbulb-on"),
        d("sensor", "se_schedule", "Schedule", kind="schedule", icon="mdi:calendar-clock",
          entity_category="diagnostic"),
    ]
