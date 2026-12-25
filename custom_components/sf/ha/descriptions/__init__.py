"""Entity descriptions: which entities a device gets and how each one behaves."""
from .base import (
    COMPONENT_LABELS,
    EVIDENCE_BLOCKS,
    MODEL_TO_TYPE,
    OUTLET_MODE_NAMES,
    OUTLET_MODE_TO_TYPE,
    OUTLET_TYPE_TO_MODE,
    SUBSTRATE_OPTIONS,
    TOGGLEABLE_BLOCKS,
    TYPE_LABELS,
    DeviceRef,
    Evidence,
    SfEntityDescription,
    device_model,
    device_name,
    offered_outlet_modes,
    outlet_modes,
)
from .device import build_device_entities
from .extras import (
    air_calibration_entities,
    alarm_settings_entity,
    alarms_entity,
    env_entities,
    outlet_mode_config,
    outlet_mode_select,
    plan_entities,
    soil_avg_entities,
    soil_calibration_entities,
    soil_entities,
)

__all__ = [
    "COMPONENT_LABELS", "EVIDENCE_BLOCKS", "MODEL_TO_TYPE", "OUTLET_MODE_NAMES",
    "OUTLET_MODE_TO_TYPE", "OUTLET_TYPE_TO_MODE", "SUBSTRATE_OPTIONS", "TOGGLEABLE_BLOCKS",
    "TYPE_LABELS", "DeviceRef", "Evidence", "SfEntityDescription", "air_calibration_entities",
    "alarm_settings_entity", "alarms_entity", "build_device_entities", "device_model",
    "device_name", "env_entities", "offered_outlet_modes", "outlet_mode_config",
    "outlet_mode_select", "outlet_modes", "plan_entities", "soil_avg_entities", "soil_calibration_entities", "soil_entities",
]
