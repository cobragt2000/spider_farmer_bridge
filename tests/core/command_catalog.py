"""Every command a Spider Farmer entity can send, as a frozen catalog.

Captured once from the full entity model as ``(unique_field, field, subfield, value)`` rows with
representative values, and stored next to this file in ``command_catalog.json``, so the command
contract test (``test_command_contract.py``) can run every entity command through the rewrite's
builders. Regenerate the JSON only when an entity gains or renames a command field.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class EntityCommand:
    """One command an entity can send (``ggs/ha/{mac}/{field}[/{subfield}]/set``)."""

    unique_field: str        # the entity's own field (for messages)
    field: str
    subfield: str | None
    value: str


_CATALOG = Path(__file__).with_name("command_catalog.json")


def entity_commands() -> list[EntityCommand]:
    rows = json.loads(_CATALOG.read_text(encoding="utf-8"))
    return [EntityCommand(uf, f, sub, val) for uf, f, sub, val in rows]


# Card bundles sent through the apply_bundle service (module mapping light_1 -> light,
# light_2 -> light2).
BUNDLES: list[EntityCommand] = [
    EntityCommand("apply_bundle", "fan", "apply_bundle",
                  json.dumps({"mode": "Environment", "schedule_speed": "Automatic",
                              "standby_speed": 2, "natural_wind": "ON"})),
    EntityCommand("apply_bundle", "blower", "apply_bundle",
                  json.dumps({"mode": "Cycle", "cycle_run": "00:10:00", "cycle_times": 3})),
    EntityCommand("apply_bundle", "heater", "apply_bundle",
                  json.dumps({"mode": "Temperature", "auto_gear": "Automatic"})),
    EntityCommand("apply_bundle", "humidifier", "apply_bundle",
                  json.dumps({"mode": "Manual", "level": 3, "onoff": "ON"})),
    EntityCommand("apply_bundle", "dehumidifier", "apply_bundle",
                  json.dumps({"mode": "Humidity", "level": "High"})),
    EntityCommand("apply_bundle", "light", "apply_bundle",
                  json.dumps({"mode": "PPFD", "ppfd_target": 10, "ppfd_min": 5, "ppfd_max": 3})),
    EntityCommand("apply_bundle", "light2", "apply_bundle",
                  json.dumps({"mode": "Time Slot", "schedule_start": "06:00",
                              "schedule_brightness": 5, "fade_minutes": 15})),
]
