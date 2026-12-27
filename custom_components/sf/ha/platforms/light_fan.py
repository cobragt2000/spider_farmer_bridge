"""Light and fan entities (original light.py, fan.py)."""
from __future__ import annotations

import contextlib
import json
import math
from collections.abc import Sequence
from typing import Any

from homeassistant.components.fan import FanEntity, FanEntityFeature
from homeassistant.components.light import ColorMode, LightEntity
from homeassistant.core import State, callback

from ..entity import SfEntity, on_off

ATTR_BRIGHTNESS = "brightness"      # Home Assistant's own constant goes away in 2028.2
_BLOWER_MIN_PCT = 25
_FAN_GEARS = 10


def _pct_to_255(pct: int) -> int:
    return max(0, min(255, round(pct * 255 / 100)))


def _255_to_pct(b255: int) -> int:
    return max(0, min(100, round(b255 * 100 / 255)))


def _json(value: str) -> dict[str, Any] | None:
    try:
        data = json.loads(value)
    except (ValueError, TypeError):
        return None
    return data if isinstance(data, dict) else None


class SfLight(SfEntity, LightEntity):
    """Light 1/2: ``{"state", "brightness" 0-100}``."""

    _attr_color_mode = ColorMode.BRIGHTNESS
    _attr_supported_color_modes = {ColorMode.BRIGHTNESS}  # noqa: RUF012 - HA attribute

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_is_on = None
        self._attr_brightness = None

    @callback
    def _handle(self, key: str, value: str) -> None:
        data = _json(value)
        if data is None:
            return
        state = str(data.get("state", "")).upper()
        if state in ("ON", "OFF"):
            self._attr_is_on = state == "ON"
        if "brightness" in data:
            with contextlib.suppress(ValueError, TypeError):
                self._attr_brightness = _pct_to_255(int(data["brightness"]))

    @callback
    def _restore(self, last: State) -> None:
        self._attr_is_on = last.state == "on"
        b = last.attributes.get(ATTR_BRIGHTNESS)
        if isinstance(b, int | float):
            self._attr_brightness = int(b)

    async def async_turn_on(self, **kwargs: Any) -> None:
        cmd: dict[str, Any] = {"state": "ON"}
        if ATTR_BRIGHTNESS in kwargs:
            cmd["brightness"] = _255_to_pct(int(kwargs[ATTR_BRIGHTNESS]))
        await self._command(json.dumps(cmd))

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._command(json.dumps({"state": "OFF"}))


class SfSeLight(SfLight):
    """Standalone SE light from the flat ``se_*`` values."""

    @property
    def state_keys(self) -> Sequence[str]:
        return ("se_active", "se_brightness")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {**(self._attr_extra_state_attributes or {}),
                "bluetooth_online": self.rt.adapter.over_bluetooth(self.d.mac)}

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key == "se_active":
            state = on_off(value)
            if state is not None:
                self._attr_is_on = state
            return
        try:
            pct = max(0, min(100, int(float(value))))
        except (ValueError, TypeError):
            return
        if pct > 0:
            self._attr_brightness = _pct_to_255(pct)

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self._command("ON")
        if ATTR_BRIGHTNESS in kwargs:
            await self._command(str(_255_to_pct(int(kwargs[ATTR_BRIGHTNESS]))),
                                subfield="brightness")

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._command("OFF")


def make_light(rt: Any, d: Any) -> SfLight:
    return SfSeLight(rt, d) if d.kind == "se" else SfLight(rt, d)


def _features(*extra: FanEntityFeature) -> FanEntityFeature:
    feats = FanEntityFeature.SET_SPEED
    for name in ("TURN_ON", "TURN_OFF"):
        member = getattr(FanEntityFeature, name, None)
        if member is not None:
            feats |= member
    for e in extra:
        feats |= e
    return feats


class _SfFan(SfEntity, FanEntity):
    _enable_turn_on_off_backwards_compatibility = False

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_is_on = None
        self._attr_percentage = None

    @callback
    def _restore(self, last: State) -> None:
        self._attr_is_on = last.state == "on"
        pct = last.attributes.get("percentage")
        if isinstance(pct, int | float):
            self._attr_percentage = int(pct)

    async def async_turn_on(self, percentage: int | None = None, preset_mode: str | None = None,
                            **kwargs: Any) -> None:
        await self._command("ON")
        if percentage is not None:
            await self.async_set_percentage(percentage)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self._command("OFF")


class SfBlower(_SfFan):
    """Exhaust blower, 25 % floor; ``offline`` attribute from the op log."""

    _attr_supported_features = _features()

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                             "offline": False}

    @property
    def state_keys(self) -> Sequence[str]:
        return (self.d.key, "blower_offline")

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key.endswith("_offline"):
            self._attr_extra_state_attributes = {**(self._attr_extra_state_attributes or {}),
                                                 "offline": (value or "").strip().upper() == "ON"}
            return
        data = _json(value)
        if data is None:
            return
        state = str(data.get("state", "")).upper()
        if state in ("ON", "OFF"):
            self._attr_is_on = state == "ON"
        with contextlib.suppress(ValueError, TypeError):
            self._attr_percentage = max(0, min(100, int(data.get("percentage", 0))))

    async def async_set_percentage(self, percentage: int) -> None:
        if percentage == 0:
            await self._command("OFF")
            return
        await self._command(str(max(_BLOWER_MIN_PCT, min(100, int(percentage)))),
                            subfield="percentage")


class SfCirculationFan(_SfFan):
    """Circulation fan, 10 gears + oscillation."""

    _attr_supported_features = _features(FanEntityFeature.OSCILLATE)
    _attr_speed_count = _FAN_GEARS

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_oscillating = None

    @callback
    def _handle(self, key: str, value: str) -> None:
        data = _json(value)
        if data is None:
            return
        state = str(data.get("state", "")).upper()
        if state in ("ON", "OFF"):
            self._attr_is_on = state == "ON"
        try:
            gear = max(0, min(_FAN_GEARS, int(data.get("percentage", 0))))
            self._attr_percentage = gear * (100 // _FAN_GEARS)
        except (ValueError, TypeError):
            pass
        if "oscillating" in data:
            self._attr_oscillating = bool(data["oscillating"])

    @callback
    def _restore(self, last: State) -> None:
        super()._restore(last)
        osc = last.attributes.get("oscillating")
        if isinstance(osc, bool):
            self._attr_oscillating = osc

    async def async_set_percentage(self, percentage: int) -> None:
        if percentage == 0:
            await self._command("OFF")
            return
        gear = max(1, min(_FAN_GEARS, math.ceil(percentage / (100 / _FAN_GEARS))))
        await self._command(str(gear), subfield="percentage")

    async def async_oscillate(self, oscillating: bool) -> None:
        if not oscillating:
            await self._command("0", subfield="oscillation_level")
            return
        cached = self.rt.adapter.cached(self.d.mac, "fan_oscillation")
        try:
            level = int(float(cached)) if cached else 0
        except (ValueError, TypeError):
            level = 0
        await self._command(str(level if level > 0 else 3), subfield="oscillation_level")


def make_fan(rt: Any, d: Any) -> _SfFan:
    return SfBlower(rt, d) if d.kind == "blower" else SfCirculationFan(rt, d)
