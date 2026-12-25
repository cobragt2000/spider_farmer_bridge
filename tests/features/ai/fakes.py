"""A PanelView/HubView stand-in for Learner tests without Home Assistant."""
from __future__ import annotations

from typing import Any

from custom_components.sf.features.ai.classify import Ref
from custom_components.sf.features.ai.targets import Follow


class FakeView:
    """Fields per slot: ``{slot: {(domain, field): state}}``; foreign: ``{entity_id: (state, unit)}``."""

    def __init__(self, panels: dict[str, dict[tuple[str, str], Any]],
                 foreign: dict[str, tuple[Any, Any]] | None = None,
                 card_options: dict[str, dict[str, Any]] | None = None,
                 unit: str = "°C") -> None:
        self.panels = panels
        self.foreign_states = foreign or {}
        self.co = card_options or {}
        self.unit = unit
        self.targets: dict[str, Follow] = {}

    def refresh(self) -> None:
        pass

    def slots(self) -> dict[str, str]:
        return {f"mac{slot}": slot for slot in self.panels}

    def mac(self, slot: str) -> str:
        return f"mac{slot}"

    def entity_id(self, ref: Ref) -> str | None:
        if ref.external:
            return ref.key
        if (ref.domain, ref.key) in self.panels.get(ref.slot, {}):
            return f"{ref.domain}.sf_{ref.slot}_{ref.key}"
        return None

    def present(self, ref: Ref) -> bool:
        if ref.external:
            return ref.key in self.foreign_states
        return (ref.domain, ref.key) in self.panels.get(ref.slot, {})

    def state(self, ref: Ref) -> Any:
        if ref.external:
            return self.foreign_states.get(ref.key, (None, None))[0]
        return self.panels.get(ref.slot, {}).get((ref.domain, ref.key))

    def foreign(self, entity_id: str) -> tuple[Any, Any]:
        return self.foreign_states.get(entity_id, (None, None))

    def card_options(self, slot: str) -> dict[str, Any]:
        return self.co.get(slot, {})

    def follow(self, slot: str) -> Follow:
        return self.targets.get(slot, Follow())

    def display_unit(self, _ref: Any) -> str:
        return self.unit


def dp1(temp: float = 24.0, hum: float = 55.0, blower: Any = "40", heater_on: Any = "off",
        heater_level: Any = "3") -> dict[tuple[str, str], Any]:
    return {("sensor", "temperature"): str(temp), ("sensor", "humidity"): str(hum),
            ("sensor", "blower_speed"): blower,
            ("binary_sensor", "heater_active"): heater_on, ("sensor", "heater_level"): heater_level}
