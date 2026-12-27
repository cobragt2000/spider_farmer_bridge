"""Assemble a per-panel VPD control plan from learned models + live readings.

Pure: no Home Assistant, no actuation. The feature.py tick extracts the inputs (the
just-fitted per-metric model summaries res["models"], the current temperature/humidity,
the display unit and the outlet roles) and calls plan_panel; this module turns a VPD
target into a humidity setpoint (vpd.resolve_temp_priority) and decides the shadow
commands (control.decide). It never dispatches - PanelPlan.decision.dispatch only tells
feature.py whether it MAY, and in shadow it never may.

Units: res["models"] gains/drift and the temperature reading are in the user's DISPLAY
unit (humidity is always percent). VPD resolution needs Celsius, so the temperature
reading is converted; the temperature control loop stays in display units (its model is
too), so they always agree.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from . import vpd
from .control import (
    ControlDecision,
    DeviceSpec,
    GainOverride,
    MetricTarget,
    VpdControlConfig,
    decide,
)
from .model import MetricModel
from .targets import Follow

__all__ = [
    "HORIZON_MIN",
    "HUMIDITY_DEADBAND_PCT",
    "ROLE_SPEC",
    "TEMP_DEADBAND",
    "PanelPlan",
    "ambient_levers",
    "devices_from_roles",
    "model_from_summary",
    "models_in_celsius",
    "plan_panel",
    "plan_summary",
]

# role -> (metric it drives, direction it moves that metric). Lights/others are
# disturbances, never levers, so they are not here.
ROLE_SPEC: dict[str, tuple[str, int]] = {
    "humidifier": ("humidity", 1),
    "dehumidifier": ("humidity", -1),
    "heater": ("temperature", 1),
    "cooler": ("temperature", -1),
}

HUMIDITY_DEADBAND_PCT = 2.0
TEMP_DEADBAND = 0.5       # K
HORIZON_MIN = 15.0
BLOWER_MIN_SPEED = 25.0   # the blower will not run below this percent (hardware floor)


def _is_fahrenheit(unit: Any) -> bool:
    return str(unit or "").strip().upper().endswith("F")


def _native_fields(dspec: Mapping[str, Any] | None) -> tuple[str, int, tuple[tuple[str, float], ...]]:
    """(effort, gear-levels, enum-states) from a classify device spec, for native rendering."""
    if not dspec:
        return ("speed", 0, ())
    effort = str(dspec.get("effort") or "speed")
    levels = int(dspec.get("max") or 0) if effort == "gear" else 0
    states: tuple[tuple[str, float], ...] = ()
    if effort == "enum":
        states = tuple(sorted(((str(k), float(v)) for k, v in dict(dspec.get("map") or {}).items()),
                              key=lambda s: s[1]))
    return (effort, levels, states)


def devices_from_roles(
    roles: Mapping[str, Any],
    *,
    specs: Mapping[str, Mapping[str, Any]] | None = None,
    out_min: float = 0.0,
    out_max: float = 100.0,
    max_step: float = 100.0,
) -> list[DeviceSpec]:
    """Build controllable DeviceSpecs from a device-key -> role map (skips lights/others).

    ``specs`` (the classify devices map) lets each lever carry its native effort/levels/states
    so the shadow command reads in the device's own units (gear level, dehumidifier low/high).
    """
    specs = specs or {}
    out: list[DeviceSpec] = []
    for key, role in roles.items():
        spec = ROLE_SPEC.get(str(role).strip().lower())
        if spec is None:
            continue
        metric, direction = spec
        effort, levels, states = _native_fields(specs.get(str(key)))
        out.append(
            DeviceSpec(
                key=str(key),
                metric=metric,
                direction=direction,
                out_min=out_min,
                out_max=out_max,
                max_step=max_step,
                label=str(role),
                effort=effort,
                levels=levels,
                states=states,
            )
        )
    return out


def ambient_levers(
    keys: Sequence[str],
    *,
    specs: Mapping[str, Mapping[str, Any]] | None = None,
    out_max: float = 100.0,
    max_step: float = 100.0,
    floor: float = BLOWER_MIN_SPEED,
) -> list[DeviceSpec]:
    """Build ambient-coupled two-metric levers (the blower) from device keys.

    These have no fixed metric/direction: decide infers both per tick from the learned vent
    coupling + the live intake reading. out_min stays 0 so the blower can be held off; ``floor``
    is its minimum running speed (it is off or >= floor, never in between).
    """
    specs = specs or {}
    out: list[DeviceSpec] = []
    for key in keys:
        effort, _levels, _states = _native_fields(specs.get(str(key)))
        out.append(
            DeviceSpec(
                key=str(key),
                metric="",
                direction=0,
                out_min=0.0,
                out_max=out_max,
                max_step=max_step,
                label="blower",
                ambient=True,
                effort=effort or "speed",
                floor=floor,
            )
        )
    return out


def model_from_summary(metric: str, md: Mapping[str, Any]) -> MetricModel:
    """Rebuild a MetricModel from a published res["models"][metric] summary."""
    gains = {str(k): float(v) for k, v in dict(md.get("gains") or {}).items()}
    vent = {str(k): float(v) for k, v in dict(md.get("vent") or {}).items()}
    return MetricModel(
        metric=metric,
        drift=float(md.get("drift") or 0.0),
        gains=gains,
        n=int(md.get("n") or 0),
        r2=float(md.get("r2") or 0.0),
        confidence=float(md.get("confidence") or 0.0),
        vent=vent,
    )


def models_in_celsius(
    models: Mapping[str, Mapping[str, Any]], display_unit: Any
) -> dict[str, Mapping[str, Any]]:
    """The published models with the temperature gains/drift in Celsius.

    The published temperature model is in the user's DISPLAY unit (the card shows its gains in
    that unit). The shadow controller reasons in Celsius — the wire unit of the snapshot reading
    and of the VPD/thermal math (see _shadow_control / the 4.4.2 fix) — so a Fahrenheit
    temperature model must be scaled back to per-Celsius before decide inverts it, or the
    recommended heater/cooler/blower output is mis-scaled by 9/5. Humidity is percent (untouched);
    the vent coupling is a dTemp/dTemp ratio and is unit-invariant, so it is left as published.
    """
    if not _is_fahrenheit(display_unit) or "temperature" not in models:
        return dict(models)
    k = 5.0 / 9.0
    md = dict(models["temperature"])
    md["drift"] = float(md.get("drift") or 0.0) * k
    md["gains"] = {d: float(g) * k for d, g in dict(md.get("gains") or {}).items()}
    out = dict(models)
    out["temperature"] = md
    return out


@dataclass(frozen=True)
class PanelPlan:
    """One tick's plan for a panel. decision/setpoint are None when control can't run."""

    enabled: bool
    setpoint: vpd.Setpoint | None
    decision: ControlDecision | None
    measured_vpd_kpa: float | None
    notes: tuple[str, ...]
    temp_source: str = ""     # temperature target: manual / plan / environment / current
    limits: Mapping[str, Any] | None = None   # humidity range, dead zone, leaf offset in force


def plan_panel(
    *,
    models: Mapping[str, Mapping[str, Any]],
    temp_display: float | None,
    rh_pct: float | None,
    temp_unit: Any,
    devices: Sequence[DeviceSpec],
    config: VpdControlConfig,
    overrides: Mapping[tuple[str, str], GainOverride] | None = None,
    prev_output: Mapping[str, float] | None = None,
    ambient: Mapping[str, float] | None = None,
    follow: Follow | None = None,
    outputs: Mapping[str, float | None] | None = None,
    show_unit: Any = None,
) -> PanelPlan:
    """Resolve the VPD target to setpoints and decide the (shadow) commands for one panel.

    ``follow`` carries the panel's own settings: temperature target and dead zone, humidity range
    and leaf offset. A temperature target or leaf offset typed on the card wins over it; without
    either the present temperature is held and the leaf counts as air. The humidity bounds of the
    card are used only when the panel has no humidity target.

    ``show_unit``: the temperature unit of the notes (default: ``temp_unit``)."""
    follow = follow or Follow()
    hum = follow.humidity
    if hum is not None:
        dead_rh = max(1.0, hum.dead)
        rh_min, rh_max = max(0.0, hum.value - dead_rh), min(100.0, hum.value + dead_rh)
    else:
        rh_min, rh_max = config.rh_min, config.rh_max
    leaf = config.leaf_offset_c if config.leaf_offset_c is not None else follow.leaf_offset_c or 0.0
    if not config.enabled:
        return PanelPlan(False, None, None, None, ("vpd control off",))
    if temp_display is None or rh_pct is None:
        return PanelPlan(True, None, None, None, ("missing temperature or humidity reading",))

    air_c = vpd.c_from_f(float(temp_display)) if _is_fahrenheit(temp_unit) else float(temp_display)
    dead_c = TEMP_DEADBAND
    if config.temp_target_c is not None:
        target_c, source = config.temp_target_c, "manual"
    elif follow.temperature is not None:
        target_c, source = follow.temperature.value, follow.temperature.source
        dead_c = max(TEMP_DEADBAND, follow.temperature.dead)
    else:
        target_c, source = air_c, "current"
    # The humidity that gives the target VPD at the temperature the tent has while it is inside
    # the band, or at the edge of the band it is heading for.
    solve_c = min(max(air_c, target_c - dead_c), target_c + dead_c)
    sp = vpd.resolve_temp_priority(
        solve_c,
        config.target_vpd_kpa,
        leaf_offset_c=leaf,
        rh_min=rh_min,
        rh_max=rh_max,
    )
    measured = vpd.vpd_kpa(air_c, float(rh_pct), leaf)
    amb = ambient or {}

    in_f = _is_fahrenheit(temp_unit)
    show_f = _is_fahrenheit(show_unit if show_unit is not None else temp_unit)
    deg = "°F" if show_f else "°C"
    notes: list[str] = []
    if sp.clamped:
        notes.append(
            f"VPD {config.target_vpd_kpa:g} kPa not reachable at "
            f"{vpd.f_from_c(solve_c) if show_f else solve_c:.1f}{deg}; "
            f"best {sp.achievable_vpd_kpa:.2f} at RH {sp.rh_pct:.0f}%"
        )

    targets: list[MetricTarget] = []
    if "humidity" in models:
        targets.append(
            MetricTarget(
                metric="humidity",
                value=float(rh_pct),
                setpoint=sp.rh_pct,
                model=model_from_summary("humidity", models["humidity"]),
                deadband=HUMIDITY_DEADBAND_PCT,
                horizon_min=HORIZON_MIN,
                lo=rh_min,
                hi=rh_max,
                ambient_value=amb.get("humidity"),
                unit="%",
            )
        )
    if "temperature" in models:
        temp_sp = vpd.f_from_c(target_c) if _is_fahrenheit(temp_unit) else target_c
        targets.append(
            MetricTarget(
                metric="temperature",
                value=float(temp_display),
                setpoint=temp_sp,
                model=model_from_summary("temperature", models["temperature"]),
                deadband=dead_c * (1.8 if _is_fahrenheit(temp_unit) else 1.0),
                horizon_min=HORIZON_MIN,
                ambient_value=amb.get("temperature"),
                # a caller that already works in °F needs no conversion
                unit=deg if show_f or not in_f else "°F",
                fahrenheit=show_f and not in_f,
            )
        )

    decision = decide(
        targets=targets,
        devices=devices,
        overrides=overrides,
        prev_output=prev_output,
        confidence_threshold=config.confidence_threshold,
        allow_control=config.allow,
        shadow=config.shadow,
        outputs=outputs,
    )
    return PanelPlan(True, replace(sp, air_temp_c=target_c), decision, measured, tuple(notes),
                     source, {
                         "rh_min": round(rh_min, 1), "rh_max": round(rh_max, 1),
                         "rh_source": hum.source if hum else "manual",
                         "temp_dead": round(dead_c, 2), "leaf_offset": round(leaf, 2),
                         "leaf_source": "manual" if config.leaf_offset_c is not None
                         else "calibration" if follow.leaf_offset_c is not None else "none"})


def plan_summary(plan: PanelPlan, config: VpdControlConfig) -> dict[str, Any]:
    """Compact, JSON-able view of a plan for the card (ride the ai_confidence payload)."""
    out: dict[str, Any] = {
        "mode": config.mode,
        "enabled": plan.enabled,
        "shadow": config.shadow,
        "allow": config.allow,
        "target_vpd": config.target_vpd_kpa,
        "leaf_offset": (plan.limits or {}).get("leaf_offset", config.leaf_offset_c or 0.0),
    }
    if plan.limits:
        out["limits"] = dict(plan.limits)
    if plan.measured_vpd_kpa is not None:
        out["measured_vpd"] = round(plan.measured_vpd_kpa, 3)
        # VPD error (measured - target) rides the control block as an attribute, so the card
        # can show it without a dedicated sensor (VPD itself is already a measured sensor).
        out["vpd_error"] = round(plan.measured_vpd_kpa - config.target_vpd_kpa, 3)
    sp = plan.setpoint
    if sp is not None:
        out["setpoint"] = {
            "rh": round(sp.rh_pct, 1),
            "temp_c": round(sp.air_temp_c, 2),
            "achievable_vpd": round(sp.achievable_vpd_kpa, 3),
            "clamped": sp.clamped,
            "source": plan.temp_source,
        }
    notes = list(plan.notes)
    dec = plan.decision
    if dec is not None:
        out["dispatch"] = dec.dispatch
        out["commands"] = [
            {"key": c.key, "metric": c.metric, "output": c.output_pct,
             "display": c.display, "need": c.need, "why": c.why, "reason": c.reason}
            for c in dec.commands
        ]
        notes += list(dec.notes)
    if notes:
        out["notes"] = notes
    return out
