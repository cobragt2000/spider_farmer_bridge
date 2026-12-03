"""Temperature conversion between the wire (°C, invariant 36) and the HA display unit.

Same arithmetic as the original code, but the unit is a parameter instead of the module global
``_UNIT``. Absolute temperatures and temperature differences convert
differently: a difference scales by 9/5 without the +32 offset.
"""
from __future__ import annotations

from ..api import TempUnit
from .common import number


def c_to_disp(c: object, unit: TempUnit) -> int | None:
    """Absolute wire °C -> display unit, whole number. None if not a number."""
    try:
        v = float(c)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return round(v) if unit is TempUnit.CELSIUS else round(v * 9 / 5 + 32)


def cdelta_to_disp(c: object, unit: TempUnit, ndigits: int = 0) -> int | float | None:
    """Wire °C difference -> display unit. ``ndigits=0`` returns an int."""
    try:
        v = float(c)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    if unit is TempUnit.FAHRENHEIT:
        v = v * 9 / 5
    return round(v) if ndigits == 0 else round(v, ndigits)


def disp_to_c(v: object, unit: TempUnit) -> float:
    """Absolute display value -> wire °C. Raises ValueError/TypeError, also
    for NaN/Infinity (audit C4)."""
    f = number(v)
    return f if unit is TempUnit.CELSIUS else (f - 32) * 5 / 9


def dispdelta_to_c(v: object, unit: TempUnit) -> float:
    """Display-unit difference -> wire °C difference. Raises on bad input."""
    f = number(v)
    return f if unit is TempUnit.CELSIUS else f * 5 / 9


def abs_bound(f: float, unit: TempUnit) -> float:
    """An absolute °F bound literal in the display unit."""
    return f if unit is TempUnit.FAHRENHEIT else round((float(f) - 32) * 5 / 9)
