"""Binary sensors, switches, the reboot button and the time/duration texts.

original binary_sensor.py, switch.py, button.py, text.py.
"""
from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from typing import Any

from homeassistant.components.binary_sensor import BinarySensorEntity
from homeassistant.components.button import ButtonDeviceClass, ButtonEntity
from homeassistant.components.switch import SwitchDeviceClass, SwitchEntity
from homeassistant.components.text import TextEntity
from homeassistant.core import State, callback

from ...core.api import RebootDevice
from ..entity import SfEntity, on_off

_LOGGER = logging.getLogger(__name__)
_HHMM = re.compile(r"^([01]?\d|2[0-3]):[0-5]\d$")
_HMS = re.compile(r"^\d{1,2}:[0-5]\d:[0-5]\d$")


class _OnOff(SfEntity):
    """ON/OFF values."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_is_on = None

    @callback
    def _handle(self, key: str, value: str) -> None:
        state = on_off(value)
        if state is not None:
            self._attr_is_on = state

    @callback
    def _restore(self, last: State) -> None:
        self._attr_is_on = last.state == "on"


class SfBinarySensor(_OnOff, BinarySensorEntity):
    pass


class SfSwitch(_OnOff, SwitchEntity):
    """Outlet / LED / plan / toggle: ON/OFF from one field, commands ON/OFF."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_device_class = (SwitchDeviceClass.OUTLET if d.device_class == "outlet"
                                   else SwitchDeviceClass.SWITCH)

    @property
    def state_keys(self) -> Sequence[str]:
        # Toggles mirror the reporting field without "_set".
        return (self.d.state_key,) if self.d.kind == "toggle" else (self.d.key,)

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._command("ON", subfield=self.d.command_subfield)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._command("OFF", subfield=self.d.command_subfield)


class SfClimateSwitch(SfSwitch):
    """Heater / humidifier / dehumidifier: state from ``{field}_active``."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "offline": False}

    @property
    def state_keys(self) -> Sequence[str]:
        return (f"{self.d.key}_active", f"{self.d.key}_offline")

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key.endswith("_offline"):
            self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                                 "offline": (value or "").strip().upper() == "ON"}
            return
        super()._handle(key, value)


class SfRebootButton(SfEntity, ButtonEntity):
    """Reboot the controller (``setDevRestart``), gated like every other write."""

    _attr_device_class = ButtonDeviceClass.RESTART

    @property
    def state_keys(self) -> Sequence[str]:
        return ()

    @callback
    def _handle(self, key: str, value: str) -> None:  # pragma: no cover - no values
        return

    @callback
    def _restore(self, last: State) -> None:  # pragma: no cover
        return

    async def async_press(self) -> None:
        await self.rt.gate.execute(RebootDevice(self.d.mac), disabled_key="control_disabled_reboot",
                                   offline_key="device_offline_reboot")


class SfTimeText(SfEntity, TextEntity):
    """HH:MM schedule field."""

    _attr_pattern = r"^([01]?\d|2[0-3]):[0-5]\d$"
    _attr_native_min = 4
    _attr_native_max = 5
    _regex = _HHMM

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_native_value = None

    @property
    def state_keys(self) -> Sequence[str]:
        return (self.d.state_key,)

    @callback
    def _handle(self, key: str, value: str) -> None:
        payload = (value or "").strip()
        if self._regex.match(payload):
            self._attr_native_value = payload

    @callback
    def _restore(self, last: State) -> None:
        self._handle("", last.state)

    async def async_set_value(self, value: str) -> None:
        value = value.strip()
        if not self._regex.match(value):
            _LOGGER.warning("%s: invalid value %r", self.entity_id, value)
            return
        await self._command(value, subfield=self.d.command_subfield)


class SfDurationText(SfTimeText):
    """HH:MM:SS duration; hours are not capped at 23."""

    _attr_pattern = r"^\d{1,2}:[0-5]\d:[0-5]\d$"
    _attr_native_min = 5
    _attr_native_max = 8
    _regex = _HMS

    @property
    def state_keys(self) -> Sequence[str]:
        return (self.d.key,)


def make_binary_sensor(rt: Any, d: Any) -> SfBinarySensor:
    return SfBinarySensor(rt, d)


def make_switch(rt: Any, d: Any) -> SfSwitch:
    return SfClimateSwitch(rt, d) if d.kind == "climate" else SfSwitch(rt, d)


def make_button(rt: Any, d: Any) -> SfRebootButton:
    return SfRebootButton(rt, d)


def make_text(rt: Any, d: Any) -> SfTimeText:
    return SfDurationText(rt, d) if d.kind == "duration" else SfTimeText(rt, d)
