"""Entity description type and the device facts it is built from.

Replaces the original ``SfDef``. One description per entity; the builder
functions in this package decide which descriptions a device gets from its evidence (``exists``),
and the platform entity classes read values and send commands according to ``kind`` and the
command fields. Names are the English reference names; Home Assistant shows the translated name
from ``translation_key``.
"""
from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from typing import Any

from ...core.api import TempUnit, canonical_mac
from ...core.devices.outlet import (
    AUTO_REFILL,
    FAN_MODE_TO_TYPE,
    NEW_MODES,
    SUBSTRATE_HEATING,
    knows_new_modes,
)
from .. import naming

# Display labels (device model) per wire type. The keep-offline
# restore reads the type back from the model string.
TYPE_LABELS: Mapping[str, str] = {
    "ps5": "Power Strip AC5",
    "ps10": "Power Strip AC10",
    "st": "S-Station",
    "cb": "Display Panel",
    "lc": "Light Controller",
    "se": "SE Light",
}
MODEL_TO_TYPE: Mapping[str, str] = {v: k for k, v in TYPE_LABELS.items()}
PRIMARY_TYPE = "cb"
FULL_TYPES = ("cb", "ps5", "ps10", "st")
STRIP_TYPES = ("ps5", "ps10", "st")

FAN_MODE_OPTIONS = (
    "Manual", "Schedule", "Cycle",
    "Environment: Temp only", "Environment: Humi only",
    "Environment: Prioritize Temp", "Environment: Prioritize Humi",
    "Environment: Temp & Humi",
)
CLIMATE_MODE_OPTIONS = ("Manual", "Time/Cycle", "Environment")
SUBSTRATE_OPTIONS = ("Clay soil", "Coco coir", "Peat soil")

# Outlet modes. "Light Env" is virtual (driven by HA).
OUTLET_MODES: tuple[tuple[str, int], ...] = (
    ("Manual", 0), ("Time Slot", 1), ("Cycle", 2), ("Temperature", 3), ("Humidity", 4),
    ("CO2", 5), ("Drip Irrigation", 14), (AUTO_REFILL, 15), (SUBSTRATE_HEATING, 16),
)
OUTLET_MODE_TO_TYPE: Mapping[str, int] = dict(OUTLET_MODES)
OUTLET_TYPE_TO_MODE: Mapping[int, str] = {mt: name for name, mt in OUTLET_MODES}
OUTLET_VIRTUAL_MODES = ("Light Env",)
OUTLET_MODE_NAMES = tuple(name for name, _ in OUTLET_MODES) + OUTLET_VIRTUAL_MODES
# The S-Station's two extra device types with their own run modes.
STATION_MODES = ("Blower (Temperature Priority)", "Blower (Humidity Priority)", *FAN_MODE_TO_TYPE)


def outlet_modes(dtype: str | None) -> tuple[str, ...]:
    """Every mode an outlet of this strip type can be in."""
    return OUTLET_MODE_NAMES + (STATION_MODES if (dtype or "").lower() == "st" else ())


def offered_outlet_modes(dtype: str | None, firmware: str | None,
                         current: str | None) -> list[str]:
    """What the mode select lists: only what this device can be switched to, plus its current
    mode. Auto Refill needs a water sensor chosen in the app, so it is never offered."""
    new = knows_new_modes(dtype, firmware)
    return [m for m in outlet_modes(dtype)
            if m == current or (m != AUTO_REFILL and (new or m not in NEW_MODES))]

# Accessories a user can hide per device.
TOGGLEABLE_BLOCKS = ("light", "light2", "fan")
COMPONENT_LABELS: Mapping[str, str] = {"light": "Light 1", "light2": "Light 2", "fan": "Fan"}

# Evidence tokens that create entity groups.
EVIDENCE_BLOCKS = (
    "sensor:temp", "sensor:humi", "sensor:co2", "sensor:vpd", "sensor:ppfd",
    "sensor:isDaySensor", "sensor:isDayEnvTarget",
    "light", "light2", "fan", "blower",
    "humidifier", "dehumidifier", "heater",
    "selight", "sys", "power", "sensorHeating",
)


def mac_suffix(mac_raw: str) -> str:
    """Last 4 hex characters, upper case."""
    return re.sub(r"[^a-fA-F0-9]", "", mac_raw)[-4:].upper()


def device_name(mac_raw: str, dtype: str | None) -> str:
    """'SF {Type Label} {LAST4}'."""
    t = (dtype or "").lower()
    label = TYPE_LABELS.get(t, t.upper() or "Spider Farmer")
    return f"SF {label} {mac_suffix(mac_raw or '000000000000')}"


def device_model(dtype: str | None) -> str:
    t = (dtype or "").lower()
    return TYPE_LABELS.get(t, t.upper())


def outlet_count(dtype: str) -> int:
    """Outlets a type can have."""
    if dtype == "st":
        return 1
    return 10 if dtype in ("ps10", "cb") else 5


@dataclass(frozen=True, slots=True)
class DeviceRef:
    """The controller an entity belongs to: identity, type and slot."""

    mac_raw: str
    dtype: str            # lower-case wire type, "" when unknown
    slot: str | None
    name: str
    model: str

    @property
    def mac(self) -> str:
        return canonical_mac(self.mac_raw)

    @classmethod
    def of(cls, mac_raw: str, dtype: str | None, slot: str | None) -> DeviceRef:
        t = (dtype or "").lower()
        return cls(mac_raw, t, slot, device_name(mac_raw, t), device_model(t))

    @property
    def has_outlets(self) -> bool:
        return self.dtype in STRIP_TYPES

    @property
    def has_fan(self) -> bool:
        return self.dtype in FULL_TYPES

    @property
    def has_light2(self) -> bool:
        return self.dtype in ("cb", "ps5", "ps10", "lc", "st")


@dataclass(frozen=True, slots=True)
class Evidence:
    """Which groups a device gets: reported blocks (None = every group) and hidden accessories."""

    blocks: frozenset[str] | None = None
    toggles: Mapping[str, bool] = field(default_factory=dict)

    def want(self, block: str) -> bool:
        """original ``want``: only an explicit False hides an accessory."""
        if block in TOGGLEABLE_BLOCKS and self.toggles.get(block, True) is False:
            return False
        return self.blocks is None or block in self.blocks


@dataclass(frozen=True, slots=True, kw_only=True)
class SfEntityDescription:
    """One entity. ``key`` is the state field."""

    platform: str
    key: str
    name: str
    device: DeviceRef
    object_id: str | None = None
    unit: str | None = None
    icon: str | None = None
    device_class: str | None = None
    state_class: str | None = None
    options: tuple[str, ...] | None = None
    kind: str | None = None
    precision: int | None = None
    command_field: str | None = None
    command_subfield: str | None = None
    device_key: str | None = None            # "env": the Environment sub-device
    min_value: float | None = None
    max_value: float | None = None
    num_mode: str | None = None
    step: float | None = None
    default_value: float | None = None
    mode_group: str | None = None
    entity_category: str | None = None
    translation_key: str | None = None
    translation_placeholders: Mapping[str, str] | None = None
    device_translation_key: str | None = None
    device_translation_placeholders: Mapping[str, str] | None = None

    def __post_init__(self) -> None:
        if self.translation_key is None:
            key, placeholders = naming.name_translation(self.name)
            object.__setattr__(self, "translation_key", key)
            object.__setattr__(self, "translation_placeholders", placeholders)

    @property
    def mac(self) -> str:
        return self.device.mac

    @property
    def unique_id(self) -> str:
        return naming.unique_id(self.mac, self.key)

    @property
    def object_id_wanted(self) -> str:
        """The slot-based object id this entity is created with (naming.object_id)."""
        return naming.object_id(self.device.slot, self.key, self.name, self.object_id,
                                self.device.name)

    @property
    def entity_id(self) -> str:
        return f"{self.platform}.{self.object_id_wanted}"

    @property
    def state_key(self) -> str:
        """The field whose value this entity shows: ``x_set`` controls mirror ``x``."""
        return self.key[:-4] if self.key.endswith("_set") else self.key

    def with_slot(self, slot: str | None) -> SfEntityDescription:
        return replace(self, device=DeviceRef(self.device.mac_raw, self.device.dtype, slot,
                                              self.device.name, self.device.model))


def temp_unit_label(unit: TempUnit) -> str:
    return unit.value


def kw(**values: Any) -> dict[str, Any]:
    """Drop None values so the dataclass defaults apply."""
    return {k: v for k, v in values.items() if v is not None}
