"""Number and select entities (original number.py, select.py)."""
from __future__ import annotations

import contextlib
from collections.abc import Sequence
from typing import Any

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.components.select import SelectEntity
from homeassistant.core import State, callback

from ..descriptions import offered_outlet_modes
from ..entity import SfEntity

_DEGREES = ("°C", "°F")


def _other_degrees(last: State, unit: str | None) -> bool:
    """The saved state is in the other temperature unit (Home Assistant's unit was changed)."""
    saved = last.attributes.get("unit_of_measurement")
    return saved in _DEGREES and unit in _DEGREES and saved != unit


_MODES = {"box": NumberMode.BOX, "auto": NumberMode.AUTO, "slider": NumberMode.SLIDER}


class SfLevelNumber(SfEntity, NumberEntity):
    """Device-backed number mirroring its reporting field."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_native_step = float(d.step) if d.step else 1
        self._attr_mode = _MODES.get(d.num_mode or "", NumberMode.SLIDER)
        self._attr_native_min_value = float(d.min_value or 0)
        self._attr_native_max_value = float(d.max_value or 100)
        if d.unit:
            self._attr_native_unit_of_measurement = d.unit
        self._attr_native_value = None

    @property
    def state_keys(self) -> Sequence[str]:
        return (self.d.state_key,)

    def _display(self, value: float) -> float | int:
        """Whole-step controls show integers."""
        step = self._attr_native_step or 1
        return round(value) if float(step).is_integer() else value

    @callback
    def _handle(self, key: str, value: str) -> None:
        try:
            v = float(value)
        except (ValueError, TypeError):
            return
        if v < self._attr_native_min_value:
            self._attr_native_value = None      # below the floor = not running
        else:
            self._attr_native_value = self._display(min(v, self._attr_native_max_value))

    @callback
    def _restore(self, last: State) -> None:
        if _other_degrees(last, self.native_unit_of_measurement):
            return                              # unknown until the device reports
        self._handle("", last.state)

    async def async_set_native_value(self, value: float) -> None:
        await self._command(str(int(value)), subfield=self.d.command_subfield)


class SfBlowerSpeedNumber(SfLevelNumber):
    """0 = off, else 25-100 %."""

    async def async_set_native_value(self, value: float) -> None:
        pct = int(value)
        if pct <= 0:
            await self._command("OFF")
            return
        await self._command(str(max(25, min(100, pct))), subfield=self.d.command_subfield)


class SfFanSpeedNumber(SfLevelNumber):
    """Fan gear 0-10 shown as percent."""

    @callback
    def _handle(self, key: str, value: str) -> None:
        try:
            gear = float(value)
        except (ValueError, TypeError):
            return
        self._attr_native_value = self._display(max(0.0, min(100.0, gear * 10)))

    async def async_set_native_value(self, value: float) -> None:
        pct = int(value)
        if pct <= 0:
            await self._command("OFF")
            return
        await self._command(str(max(1, min(10, round(pct / 10)))),
                            subfield=self.d.command_subfield)


class SfLocalNumber(SfEntity, NumberEntity):
    """A preference that lives only in HA. Its value is shared with the
    device's derived values (leaf VPD) through the adapter."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_mode = NumberMode.BOX
        self._attr_native_min_value = float(d.min_value if d.min_value is not None else 0)
        self._attr_native_max_value = float(d.max_value if d.max_value is not None else 100)
        self._attr_native_step = float(d.step or 1)
        self._attr_native_value = float(d.default_value) if d.default_value is not None else None
        if d.unit:
            self._attr_native_unit_of_measurement = d.unit

    @property
    def state_keys(self) -> Sequence[str]:
        return ()

    @property
    def available(self) -> bool:
        return self.rt.adapter.available

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self._share()

    def _share(self) -> None:
        if self._attr_native_value is not None:
            self.rt.adapter.publish(self.d.mac, self.d.key, str(self._attr_native_value))

    @callback
    def _handle(self, key: str, value: str) -> None:
        return

    def _clamp(self, v: float) -> float:
        return max(self._attr_native_min_value, min(self._attr_native_max_value, v))

    @callback
    def _restore(self, last: State) -> None:
        with contextlib.suppress(ValueError, TypeError):
            self._attr_native_value = self._clamp(float(last.state))

    async def async_set_native_value(self, value: float) -> None:
        self._attr_native_value = self._clamp(round(float(value), 2))
        self.async_write_ha_state()
        self._share()


class SfLeafOffsetNumber(SfLocalNumber):
    """Leaf temperature offset, a delta in the HA temperature unit."""

    async def async_added_to_hass(self) -> None:
        units = getattr(self.hass.config, "units", None)
        self._attr_native_unit_of_measurement = getattr(units, "temperature_unit", "°F")
        await super().async_added_to_hass()

    @callback
    def _restore(self, last: State) -> None:
        super()._restore(last)
        if _other_degrees(last, self.native_unit_of_measurement):
            with contextlib.suppress(ValueError, TypeError):
                v = float(last.state)
                v = v * 1.8 if self._attr_native_unit_of_measurement == "°F" else v / 1.8
                self._attr_native_value = self._clamp(round(v, 1))


class SfCalNumber(SfLevelNumber):
    """Calibration offset: float, may be negative."""

    @callback
    def _handle(self, key: str, value: str) -> None:
        try:
            v = float(value)
        except (ValueError, TypeError):
            return
        self._attr_native_value = max(self._attr_native_min_value,
                                      min(self._attr_native_max_value, v))

    async def async_set_native_value(self, value: float) -> None:
        v = round(float(value), 1)
        self._attr_native_value = v
        self.async_write_ha_state()
        await self._command(f"{v:g}", subfield=self.d.command_subfield)


_NUMBER_KINDS: dict[str | None, type[SfEntity]] = {
    "leaf_offset": SfLeafOffsetNumber, "leaf_target": SfLocalNumber, "cal": SfCalNumber,
    "blower": SfBlowerSpeedNumber, "fan": SfFanSpeedNumber,
}


def make_number(rt: Any, d: Any) -> SfEntity:
    return _NUMBER_KINDS.get(d.kind, SfLevelNumber)(rt, d)


class SfSelect(SfEntity, SelectEntity):
    """Option select."""

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_options = list(d.options or [])
        self._attr_current_option = None
        self._outlet_n: int | None = None
        k = d.key
        if k.startswith("outlet_") and k.endswith("_mode") and k[7:-5].isdigit():
            self._outlet_n = int(k[7:-5])
            self._attr_current_option = rt.outlets.mode(d.mac, self._outlet_n)

    @property
    def options(self) -> list[str]:
        """An outlet's mode list follows the strip's firmware."""
        if self._outlet_n is None:
            return self._attr_options
        return offered_outlet_modes(self.d.device.dtype,
                                    self.rt.adapter.cached(self.d.mac, "fw_version"),
                                    self._attr_current_option)

    @property
    def state_keys(self) -> Sequence[str]:
        """Own field first; ``*_mode_set`` selects never fall back to the coarse ``*_mode``
        sensor field, which made them flap (v3.19.391), except the SE light's."""
        keys = [self.d.key]
        stripped = self.d.state_key
        if stripped != self.d.key and (not self.d.key.endswith("_mode_set")
                                       or self.d.key == "se_mode_set"):
            keys.append(stripped)
        if self._outlet_n is not None:
            keys.append("fw_version")           # decides which modes are offered
        return keys

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key == "fw_version":
            return
        payload = (value or "").strip()
        if payload in self._attr_options:
            self._attr_current_option = payload
            return
        base = payload.split(" (")[0]
        if base in self._attr_options:
            self._attr_current_option = base    # "Automatic (Standby)" -> "Automatic"

    @callback
    def _restore(self, last: State) -> None:
        self._handle("", last.state)

    async def async_select_option(self, option: str) -> None:
        k = self.d.key
        if self._outlet_n is not None:
            previous = self._attr_current_option
            self.rt.outlets.set_mode_from_ha(self.d.mac, self._outlet_n, option)
            self._attr_current_option = option
            self.async_write_ha_state()
            try:
                await self._command(option, subfield=self.d.command_subfield)
            except Exception:
                # Roll the optimistic swap back (the original code left it).
                if previous is not None:
                    self.rt.outlets.set_mode_from_ha(self.d.mac, self._outlet_n, previous)
                    self._attr_current_option = previous
                    self.async_write_ha_state()
                raise
            return
        if k.endswith("_substrate") or k in ("display_off", "outlet_mode"):
            self._attr_current_option = option      # no immediate echo; hold it
            self.async_write_ha_state()
        await self._command(option, subfield=self.d.command_subfield)


def make_select(rt: Any, d: Any) -> SfSelect:
    return SfSelect(rt, d)
