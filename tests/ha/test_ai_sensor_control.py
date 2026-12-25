"""Regression: the AI confidence sensor must expose the ``control`` block as an attribute.

The shadow controller publishes ``control`` in the ai_confidence JSON payload, but
SfAiSensor._handle builds attributes from a fixed allow-list. ``control`` was missing
from that list, so the card's Control tab never saw a Live state even though the
backend produced the plan correctly. This test drives the real _handle.
"""
from __future__ import annotations

import json

from custom_components.sf.ha.platforms.sensor import SfAiSensor, _AI_KEYS


def _handle_payload(payload: dict) -> dict:
    s = object.__new__(SfAiSensor)          # bypass HA entity construction
    s._attr_extra_state_attributes = {}
    s._attr_native_value = None
    s._handle("ai_confidence", json.dumps(payload))
    return s._attr_extra_state_attributes


def test_sensor_exposes_control_block():
    ctrl = {"mode": "temp_priority", "enabled": True, "shadow": True, "allow": False,
            "target_vpd": 1.3, "leaf_offset": 0.0, "measured_vpd": 1.28,
            "setpoint": {"rh": 55.0, "temp_c": 24.0, "achievable_vpd": 1.3, "clamped": False},
            "dispatch": False, "commands": []}
    attrs = _handle_payload({"confidence": 22.0, "models": {}, "control": ctrl})
    assert attrs.get("control") == ctrl, "ai_confidence sensor dropped the control block"


def test_control_absent_when_not_published():
    # vpd off -> no control in payload -> attribute is None (card shows 'no live state')
    attrs = _handle_payload({"confidence": 10.0, "models": {}})
    assert attrs.get("control") is None


def test_control_in_ai_keys_so_it_survives_restore():
    assert "control" in _AI_KEYS
