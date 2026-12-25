"""Vapour-pressure-deficit math and the temp-priority setpoint resolver.

Pure numeric core for VPD-based AI climate control (AI_CLIMATE_DESIGN.md,
"VPD-based control"). No Home Assistant, no actuation: the controller inverts the
learned response model to reach a setpoint, and this module turns a VPD target into
that setpoint.

VPD is a function of TWO variables (air temperature and relative humidity), so a VPD
target alone is underdetermined. The temp-priority resolver adds the second
constraint: hold the plan's temperature and solve for the humidity that hits the VPD
target.

The controller computes VPD itself from the air temperature and humidity it reads,
using the standard Tetens saturation curve below, so the measured VPD and the
resolved setpoint always use ONE formula. The device's own "vpd" / "leaf_vpd"
sensors stay as a reference the user can calibrate `leaf_offset_c` against.

Units: temperatures are degrees Celsius and pressures kPa throughout. Callers convert
at the edge (HA entities may be Fahrenheit); c_from_f / f_from_c are provided.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

__all__ = [
    "Setpoint",
    "c_from_f",
    "f_from_c",
    "resolve_temp_priority",
    "rh_for_vpd",
    "svp_kpa",
    "vpd_kpa",
]


def svp_kpa(temp_c: float) -> float:
    """Saturation vapour pressure (kPa) at temp_c, by the Tetens equation."""
    return 0.6108 * math.exp(17.27 * temp_c / (temp_c + 237.3))


def vpd_kpa(air_temp_c: float, rh_pct: float, leaf_offset_c: float = 0.0) -> float:
    """Leaf VPD (kPa) from air temperature and relative humidity.

    leaf_offset_c is how many degrees C the leaf runs BELOW air temperature (a
    transpiring canopy is roughly 1-3 C cooler; 0 gives plain "air VPD", matching the
    device's "vpd" sensor). rh_pct is clamped to [0, 100].
    """
    rh = min(100.0, max(0.0, rh_pct))
    return svp_kpa(air_temp_c - leaf_offset_c) - svp_kpa(air_temp_c) * rh / 100.0


def rh_for_vpd(air_temp_c: float, target_vpd_kpa: float, leaf_offset_c: float = 0.0) -> float:
    """Relative humidity (%) that yields target_vpd_kpa at air_temp_c.

    This is the exact inverse of vpd_kpa in RH and may return a value outside
    [0, 100] when the target is not reachable at this temperature; the resolver below
    clamps it.
    """
    return 100.0 * (svp_kpa(air_temp_c - leaf_offset_c) - target_vpd_kpa) / svp_kpa(air_temp_c)


@dataclass(frozen=True)
class Setpoint:
    """The setpoints one control tick should drive toward.

    achievable_vpd_kpa equals target_vpd_kpa unless the RH setpoint hit a humidity
    bound (clamped), in which case it is the best VPD reachable at this temperature,
    so the caller can surface "cannot hit VPD at this temperature" and, in joint mode,
    let temperature move instead.
    """

    air_temp_c: float
    rh_pct: float
    target_vpd_kpa: float
    achievable_vpd_kpa: float
    clamped: bool


def resolve_temp_priority(
    air_temp_c: float,
    target_vpd_kpa: float,
    *,
    leaf_offset_c: float = 0.0,
    rh_min: float = 0.0,
    rh_max: float = 100.0,
) -> Setpoint:
    """Temp-priority resolve: hold air_temp_c, pick the RH that hits the VPD target.

    The humidity setpoint is clamped into [rh_min, rh_max]. When it clamps, the target
    is unreachable at this temperature and achievable_vpd_kpa reports what IS reachable
    there (clamping RH up -> lower VPD than asked; clamping RH down -> higher VPD).
    """
    rh = rh_for_vpd(air_temp_c, target_vpd_kpa, leaf_offset_c)
    clamped = False
    if rh < rh_min:
        rh, clamped = rh_min, True
    elif rh > rh_max:
        rh, clamped = rh_max, True
    achievable = vpd_kpa(air_temp_c, rh, leaf_offset_c)
    return Setpoint(
        air_temp_c=air_temp_c,
        rh_pct=rh,
        target_vpd_kpa=target_vpd_kpa,
        achievable_vpd_kpa=achievable,
        clamped=clamped,
    )


def c_from_f(temp_f: float) -> float:
    """Fahrenheit to Celsius."""
    return (temp_f - 32.0) * 5.0 / 9.0


def f_from_c(temp_c: float) -> float:
    """Celsius to Fahrenheit."""
    return temp_c * 9.0 / 5.0 + 32.0
