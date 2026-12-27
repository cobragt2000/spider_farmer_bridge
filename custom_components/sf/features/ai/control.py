"""Shadow-mode control decision engine for VPD-based AI climate control.

Pure: no Home Assistant, no actuation. Given the current readings, the per-metric
learned models (features/ai/model.MetricModel) and the resolved setpoints, decide the
feed-forward output for each controllable device. The HA tick, the entity reads and the
actual service dispatch live in feature.py; this module only DECIDES, so it unit-tests
like model.py / vpd.py.

Design: AI_CLIMATE_DESIGN.md "VPD-based control". VPD enters only as a resolved humidity
setpoint (vpd.resolve_temp_priority runs upstream); this engine drives each metric to its
setpoint generically, so it serves temp-priority and joint modes alike.

Safety is structural: nothing here can actuate. A ControlDecision carries dispatch=True
only when control is allowed, it is not in shadow, and at least one ungated command
exists; feature.py must refuse to send any service call unless dispatch is True.

Model inversion: the learner gives, per metric, d(metric)/dt ~= drift + sum(gain*output)
with gain in delta-metric/min per output-percent. To close an error over a horizon we
need required_rate = error / horizon, so output = (required_rate - drift) / gain, clamped
to the device's output bounds and a per-tick rate limit.

Teamwork: the plan is a complete set - a lever that is not in it is off. For each metric the rate
starts from drift, the disturbances (lights ...) at their present output and the side effects of the
devices already in the plan. The strongest lever goes first; when it is at its limit the next one
takes the rest.

Size of the effort: nothing at the target, then more with every step away from it. The learned drift is
what the metric does with all levers off; for a tent whose blower hardly ever stops it is large and
says little about now. So it is met in proportion to the distance: not at all on the target, in full at
the edge of the dead zone, at most TEAM_MAX_SHARE times. Inside the dead zone a device is used only
when the metric would leave it otherwise, and never one that pushes further away from the target.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace

from .model import MetricModel

__all__ = [
    "DEFAULT_CONFIDENCE_THRESHOLD",
    "VPD_MODES",
    "ControlDecision",
    "DeviceCommand",
    "DeviceSpec",
    "GainOverride",
    "MetricTarget",
    "VpdControlConfig",
    "decide",
    "effective_gain",
    "native_output",
]

DEFAULT_CONFIDENCE_THRESHOLD = 0.5
VPD_MODES = ("off", "temp_priority", "joint")
TEAM_MAX_SHARE = 2.0      # effort against the drift, reached at this many dead zones off target
TEAM_DONE_FRAC = 0.1      # a job is covered when less than this share of it is left


@dataclass(frozen=True)
class VpdControlConfig:
    """Per-panel VPD-control settings (parsed from card_options by vpd_settings).

    mode "off" disables control; "temp_priority" holds temp and solves RH for the VPD
    target; "joint" lets both move (later phase). shadow and allow gate actuation:
    feature.py may dispatch only when enabled, not shadow, allow, and the integration's
    own "Allow device control" is on.
    """

    mode: str = "off"
    target_vpd_kpa: float = 1.2
    leaf_offset_c: float | None = None     # None: the panel's own leaf offset
    temp_target_c: float | None = None
    rh_min: float = 0.0
    rh_max: float = 100.0
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD
    shadow: bool = True
    allow: bool = False

    @property
    def enabled(self) -> bool:
        return self.mode in ("temp_priority", "joint")


@dataclass(frozen=True)
class DeviceSpec:
    """A controllable device/group. key matches a MetricModel.gains key."""

    key: str
    metric: str          # the metric this device primarily drives
    direction: int       # +1 raises the metric, -1 lowers it
    out_min: float = 0.0
    out_max: float = 100.0
    max_step: float = 100.0   # largest output-percent change allowed per tick
    label: str = ""
    ambient: bool = False     # lung-room-coupled lever (the blower): its metric and
    #                           direction are inferred per tick from the learned vent
    #                           coupling + the live intake reading, not fixed
    effort: str = "speed"     # how the device moves: gear / enum / switch / speed / power
    levels: int = 0           # gear: number of native levels (humidifier 4, heater 10)
    states: tuple[tuple[str, float], ...] = ()  # enum: (name, percent) sorted (dehum low/high)
    floor: float = 0.0        # minimum running output; below it the device is off (blower 25%)


@dataclass(frozen=True)
class GainOverride:
    """A user-set gain. locked => authoritative; else blended by model confidence."""

    value: float
    locked: bool = False


@dataclass(frozen=True)
class MetricTarget:
    """One metric to control, its live value, setpoint and learned model.

    lo/hi are the soft band used only for the cross-effect pre-trigger check. ``unit`` is what the
    notes show; the numbers here are °C when ``fahrenheit`` says that the notes are to be in °F.
    """

    metric: str
    value: float
    setpoint: float
    model: MetricModel
    deadband: float = 0.0
    horizon_min: float = 15.0
    lo: float = float("-inf")
    hi: float = float("inf")
    ambient_value: float | None = None   # intake/ambient reading for this metric (vent coupling)
    unit: str = ""
    fahrenheit: bool = False

    def shown(self, value: float) -> float:
        """A value of this metric in the unit of the notes."""
        return value * 1.8 + 32.0 if self.fahrenheit else value

    def shown_diff(self, diff: float) -> float:
        """A difference (or a rate) in the unit of the notes."""
        return diff * 1.8 if self.fahrenheit else diff


@dataclass(frozen=True)
class DeviceCommand:
    """The intended output for one device this tick (effort percent, 0..100)."""

    key: str
    metric: str
    output_pct: float
    reason: str
    display: str = ""        # output in the device's own language (level N, low/high, on/off, %)
    need: int = 0            # +1 raises the metric, -1 lowers it
    why: str = "main"        # main: strongest lever / assist: joins it / hold: keeps a metric in band


@dataclass(frozen=True)
class ControlDecision:
    """Result of one tick. dispatch gates whether feature.py may actuate."""

    shadow: bool
    allow_control: bool
    commands: tuple[DeviceCommand, ...]
    notes: tuple[str, ...]
    dispatch: bool


def effective_gain(
    learned: float, override: GainOverride | None, confidence: float
) -> float:
    """Blend a learned gain with a user override.

    locked override => the override wins outright. No override => the learned gain.
    Otherwise trust the fit in proportion to its confidence: a thinly-learned model
    (low confidence) leans on the user's number, a confident one on the data.
    """
    if override is not None and override.locked:
        return override.value
    if override is None:
        return learned
    w = min(1.0, max(0.0, confidence))
    return (1.0 - w) * override.value + w * learned


def _clamp(x: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, x))


def _rate_limited(target: float, prev: float | None, max_step: float) -> float:
    if prev is None:
        return target
    return _clamp(target, prev - max_step, prev + max_step)


def _coupled_gain(
    t: MetricTarget, d: DeviceSpec, overrides: Mapping[tuple[str, str], GainOverride]
) -> float:
    """Device d's marginal gain on metric t at the current state.

    An ordinary lever contributes its learned (optionally override-blended) gain. An
    ambient-coupled device (the blower) adds the learned ventilation term
    ``vent * (ambient - tent)``: the blower moves the tent toward the lung room, so its
    effect on a metric AND its sign follow the live intake gradient. With no intake reading
    (ambient_value is None) only the plain gain is left, the ambient-independent part.
    """
    base = effective_gain(
        t.model.gains.get(d.key, 0.0), overrides.get((d.key, t.metric)), t.model.confidence
    )
    if d.ambient and t.ambient_value is not None:
        base += float(t.model.vent.get(d.key, 0.0)) * (t.ambient_value - t.value)
    return base


def _assign_ambient(
    targets: Sequence[MetricTarget],
    devices: Sequence[DeviceSpec],
    overrides: Mapping[tuple[str, str], GainOverride],
    confidence_threshold: float,
) -> dict[str, str]:
    """Give each ambient (two-metric) device ONE metric to drive this tick.

    The blower is a single actuator that moves both temperature and humidity, so it cannot
    chase two setpoints at once. It is assigned to the metric it can currently help AND that is
    furthest out of band (error in deadbands) — urgency-first; the coupled effect on the other
    metric is surfaced as a pre-trigger note. Ordinary single-metric levers are untouched.
    """
    assigned: dict[str, str] = {}
    for d in devices:
        if not d.ambient:
            continue
        best_metric: str | None = None
        best_urg = 0.0
        for t in targets:
            err = t.setpoint - t.value
            if abs(err) <= t.deadband or t.model.confidence < confidence_threshold:
                continue
            g = _coupled_gain(t, d, overrides)
            need = 1 if err > 0 else -1
            if g == 0.0 or (g > 0) != (need > 0):
                continue
            urg = abs(err) / max(t.deadband, 1e-9)
            if best_metric is None or urg > best_urg:
                best_metric, best_urg = t.metric, urg
        if best_metric is not None:
            assigned[d.key] = best_metric
    return assigned


def _apply_floor(out: float, floor: float) -> float:
    """A device that will not run below ``floor`` (the blower's 25% hardware minimum) is held
    either off or at/above the floor — never in the dead 0<out<floor band."""
    if floor > 0.0 and 0.0 < out < floor:
        return floor if out >= floor / 2.0 else 0.0
    return out


def native_output(d: DeviceSpec, pct: float) -> str:
    """The shadow command in the device's own language, so the card speaks each lever's units.

    gear -> level N/max (humidifier 0..4, heater 0..10); enum -> its nearest native state
    (dehumidifier low/high, or off near zero); switch -> on/off; speed/other -> a percentage.
    """
    if pct <= 0.0:
        return "off"
    if d.effort == "gear" and d.levels > 0:
        lvl = max(0, min(d.levels, int(round(pct / 100.0 * d.levels))))
        return f"level {lvl}/{d.levels}"
    if d.effort == "enum" and d.states:
        lo = d.states[0][1]
        if pct < lo / 2.0:
            return "off"
        return min(d.states, key=lambda s: abs(s[1] - pct))[0]
    if d.effort == "switch":
        return "on"
    return f"{max(1.0, pct):.0f}%"


def effective_output(d: DeviceSpec, pct: float) -> float:
    """What the device really delivers for ``pct``: its nearest native step."""
    if pct <= 0.0:
        return 0.0
    if d.effort == "gear" and d.levels > 0:
        return 100.0 * max(0, min(d.levels, round(pct / 100.0 * d.levels))) / d.levels
    if d.effort == "enum" and d.states:
        if pct < d.states[0][1] / 2.0:
            return 0.0
        return min((v for _n, v in d.states), key=lambda v: abs(v - pct))
    if d.effort == "switch":
        return 100.0
    return pct


def _candidates(
    t: MetricTarget,
    need: int,
    devices: Sequence[DeviceSpec],
    overrides: Mapping[tuple[str, str], GainOverride],
    notes: list[str],
    *,
    claimed: Mapping[str, float],
    assigned: Mapping[str, str],
) -> list[tuple[DeviceSpec, float]]:
    """The free devices that move metric t in direction ``need``, strongest usable gain first.

    A device already in the plan is skipped - one output per actuator. An ambient device (the
    blower) is a candidate only for the metric it was assigned this tick (see _assign_ambient);
    its direction is inferred from the sign of its ambient-coupled gain.
    """
    out: list[tuple[DeviceSpec, float]] = []
    at_target = replace(t, value=t.setpoint)

    def size(d: DeviceSpec, g: float) -> float:
        # The blower dries better the wetter the tent is; sized with that, a wetter tent would get
        # LESS blower. Its strength at the target keeps the effort growing with the distance.
        ref = _coupled_gain(at_target, d, overrides)
        return ref if ref * g > 0 else g

    for d in devices:
        if d.key in claimed or (d.key not in t.model.gains and (d.key, t.metric) not in overrides):
            continue
        if d.ambient:
            if assigned.get(d.key) != t.metric:
                continue
            g = _coupled_gain(t, d, overrides)
            if g == 0.0 or (g > 0) != (need > 0):
                continue
        else:
            if d.metric != t.metric or d.direction != need:
                continue
            g = _coupled_gain(t, d, overrides)
            if g == 0.0 or (g > 0) != (d.direction > 0):
                notes.append(
                    f"{t.metric}: {d.key} gain {t.shown_diff(g):+.4f} unusable for direction {d.direction:+d} "
                    f"(override to teach it)"
                )
                continue
        out.append((d, size(d, g)))
    return sorted(out, key=lambda c: -abs(c[1]))


def _by_hand(
    t: MetricTarget, devices: Sequence[DeviceSpec], overrides: Mapping[tuple[str, str], GainOverride],
) -> MetricTarget | None:
    """The metric on the gains the user LOCKED alone, for a model that is not confident yet: drift,
    side effects and the other devices' gains come from that model, so none of them is used."""
    gains = {d.key: o.value for d in devices
             if (o := overrides.get((d.key, t.metric))) is not None and o.locked}
    if not gains:
        return None
    return replace(t, model=replace(t.model, drift=0.0, gains=gains, vent={}, confidence=1.0))


def _team(
    t: MetricTarget,
    need: int,
    required: float,
    candidates: Sequence[tuple[DeviceSpec, float]],
    prev_output: Mapping[str, float],
    *,
    hold: bool,
) -> list[tuple[DeviceSpec, float, str]]:
    """Share ``required`` (metric per minute) over the candidates: [(device, output, why)]."""
    picks: list[tuple[DeviceSpec, float, str]] = []
    left = required
    for d, g in candidates:
        if left * need <= TEAM_DONE_FRAC * abs(required):
            break
        out = _clamp(left / g, d.out_min, d.out_max)
        out = _clamp(_rate_limited(out, prev_output.get(d.key), d.max_step), d.out_min, d.out_max)
        out = _apply_floor(out, d.floor)
        real = effective_output(d, out)
        if real <= 0.0:
            continue                    # the rest is below this device's smallest step
        picks.append((d, out, "hold" if hold else "assist" if picks else "main"))
        left -= g * real
    return picks


def decide(
    *,
    targets: Sequence[MetricTarget],
    devices: Sequence[DeviceSpec],
    overrides: Mapping[tuple[str, str], GainOverride] | None = None,
    prev_output: Mapping[str, float] | None = None,
    confidence_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
    allow_control: bool = False,
    shadow: bool = True,
    outputs: Mapping[str, float | None] | None = None,
) -> ControlDecision:
    """Decide this tick's feed-forward commands. Never actuates (see module docstring).

    ``outputs`` are the present efforts (0..100) of all devices; the ones that are no lever
    (lights, fans) count as disturbances."""
    overrides = overrides or {}
    prev_output = prev_output or {}
    commands: list[DeviceCommand] = []
    notes: list[str] = []
    by_key = {d.key: d for d in devices}
    trusted: list[MetricTarget] = []
    for t in targets:
        hand = (_by_hand(t, devices, overrides)
                if t.model.confidence < confidence_threshold else None)
        if hand is not None and abs(t.setpoint - t.value) > t.deadband:
            notes.append(f"{t.metric}: confidence {t.model.confidence:.2f} < "
                         f"{confidence_threshold:.2f}; using your locked gains only")
        trusted.append(hand or t)
    targets = trusted
    disturb = {k: float(v) for k, v in (outputs or {}).items() if v and k not in by_key}
    assigned = _assign_ambient(targets, devices, overrides, confidence_threshold)
    claimed: dict[str, float] = {}       # device -> what it really delivers

    def rate(t: MetricTarget) -> float:
        """Metric per minute with the plan so far, every other lever off."""
        r = t.model.drift + sum(t.model.gains.get(k, 0.0) * v for k, v in disturb.items())
        return r + sum(_coupled_gain(t, by_key[k], overrides) * v for k, v in claimed.items())

    def confident(t: MetricTarget) -> bool:
        return t.model.confidence >= confidence_threshold

    def add(t: MetricTarget, need: int, required: float, bare: float, *, hold: bool) -> None:
        """``required``: the rate to share out; ``bare``: what is needed to get there in time."""
        found = _candidates(t, need, devices, overrides, notes, claimed=claimed, assigned=assigned)
        if not found:
            notes.append(f"{t.metric}: no usable actuator to {'raise' if need > 0 else 'lower'} it")
            return
        err = t.setpoint - t.value
        reason = (f"hold {t.metric}, {-err:+.2f} from its target" if hold
                  else f"close {t.metric} error {err:+.2f} over {t.horizon_min:g} min")
        gains = {d.key: g for d, g in found}
        done = 0.0
        for d, out, why in _team(t, need, required, found, prev_output, hold=hold):
            commands.append(DeviceCommand(
                key=d.key, metric=t.metric, output_pct=round(out, 2), reason=reason,
                display=native_output(d, out), need=need, why=why))
            claimed[d.key] = effective_output(d, out)
            done += gains[d.key] * claimed[d.key]
        short = (bare - done) * need
        if short > TEAM_DONE_FRAC * abs(bare) and all(
                effective_output(d, d.out_max) <= claimed.get(d.key, 0.0) for d, _g in found):
            notes.append(f"{t.metric}: every usable device is at its limit; "
                         f"{t.shown_diff(short * t.horizon_min):.1f}{t.unit} short after {t.horizon_min:g} min")

    def urgency(t: MetricTarget) -> float:
        return abs(t.setpoint - t.value) / max(t.deadband, 1e-9)

    for t in sorted(targets, key=urgency, reverse=True):
        err = t.setpoint - t.value
        inside = abs(err) <= t.deadband
        if not confident(t):
            if not inside:
                notes.append(
                    f"{t.metric}: confidence {t.model.confidence:.2f} < {confidence_threshold:.2f}; "
                    f"holding (reactive fallback)"
                )
            continue
        if err == 0.0:
            continue
        need = 1 if err > 0 else -1
        r = rate(t)
        if inside and abs(t.value + r * t.horizon_min - t.setpoint) <= t.deadband:
            continue                        # stays in its dead zone without help
        against = r * need < 0              # drifting away from the target
        if inside and not against:
            continue                        # coming back by itself
        bare = err / t.horizon_min - r
        required = err / t.horizon_min - r * (min(TEAM_MAX_SHARE, urgency(t)) if against else 1.0)
        if required * need <= 0:
            continue                        # gets there without a device of its own
        if inside:
            for d in devices:               # a blower nobody needs may hold this metric
                if d.ambient and d.key not in assigned:
                    assigned[d.key] = t.metric
        add(t, need, required, bare, hold=inside)

    planned = {c.metric for c in commands}
    for c in commands:
        d = by_key[c.key]
        _pretrigger_notes(c.metric, d, claimed[c.key],
                          [t for t in targets if t.metric not in planned], notes)

    dispatch = bool(commands) and allow_control and not shadow
    return ControlDecision(
        shadow=shadow,
        allow_control=allow_control,
        commands=tuple(commands),
        notes=tuple(dict.fromkeys(notes)),
        dispatch=dispatch,
    )


def _pretrigger_notes(
    metric: str,
    d: DeviceSpec,
    out: float,
    targets: Sequence[MetricTarget],
    notes: list[str],
) -> None:
    """Flag when this device's output is predicted to push ANOTHER metric out of band."""
    for other in targets:
        if other.metric == metric:
            continue
        cross_g = other.model.gains.get(d.key, 0.0)
        if d.ambient and other.ambient_value is not None:
            cross_g += float(other.model.vent.get(d.key, 0.0)) * (other.ambient_value - other.value)
        if cross_g == 0.0:
            continue
        predicted = other.value + (other.model.drift + cross_g * out) * other.horizon_min
        if predicted < other.lo or predicted > other.hi:
            notes.append(
                f"pre-trigger: {d.key} at {out:.0f}% is predicted to push {other.metric} "
                f"to {other.shown(predicted):.2f}{other.unit} "
                f"(band {other.shown(other.lo):g}..{other.shown(other.hi):g})"
            )
