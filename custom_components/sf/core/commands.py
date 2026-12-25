"""Command builders: a loaded config block in, a new block out.

Every builder is a pure function over :class:`BuildContext` and returns one of

- :class:`Write` - the request to send plus the store folds (invariant 27),
- :class:`Needs` - the config blocks that must be read from the device first,
- :class:`Refuse` - why nothing can be sent.

The hub turns :class:`Needs` into reads, waits for them (timeout) and builds again; if a block is
still missing the command is refused. Every public builder is guarded: a value that does not
parse (including NaN/Infinity, which are not JSON) is refused ``invalid_value`` and never raises
(audit C4). This replaces every default the original code wrote in place of
an unread block (``_ENV_DEFAULT``, ``_OUTLET_DEFAULT``, ``_SE_DEFAULT_CONFIG``, the light/fan/climate
stand-in blocks, ``_AIR_CAL_DEFAULT``, the empty alarm block) and the shared
``_TIME_PERIOD`` list: builders deep-copy the stored block and never keep a
reference to it.
"""
from __future__ import annotations

import functools
import json
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from .api import DeviceType, RefusalReason, TempUnit
from .devices import alarm, calibration, climate, fan, light, outlet, plan, se_light, system, target
from .devices.common import JsonDict, all_finite, light_pct, onoff
from .store import (
    ALARM,
    CALIBRATION,
    OUTLET,
    PLAN,
    SCROFF,
    SE_LIGHT,
    SENCONFIG,
    TARGET,
    ConfigStore,
    LiveState,
    module_key,
)

SET_FIELD = "setConfigField"
OUTLET_FIELD = re.compile(r"^outlet_(\d+)(?:_(.+))?$")


@dataclass(frozen=True, slots=True)
class Write:
    """A request to send. ``folds`` go into the ConfigStore, ``views`` into the live view."""

    method: str
    params: JsonDict
    folds: tuple[tuple[str, Any], ...] = ()
    views: tuple[tuple[str, JsonDict], ...] = ()
    outlet_fold: tuple[str, str, JsonDict] | None = None
    plan_active: bool | None = None
    optimistic: tuple[tuple[str, str], ...] = ()

    @property
    def key_path(self) -> list[str] | None:
        kp = self.params.get("keyPath")
        return list(kp) if isinstance(kp, list) else None


@dataclass(frozen=True, slots=True)
class Needs:
    """Blocks that must be loaded before this command can be built."""

    keys: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class Refuse:
    reason: RefusalReason
    detail: str = ""


@dataclass(frozen=True, slots=True)
class Unchanged:
    """Nothing to send: the device already holds exactly what was asked for.

    Used for grow-plan light edits. While a plan runs, every light config edit is written as the WHOLE
    plan (``["plan"]``), and the controller re-applies the plan on each such write -- the lights restart
    from their dimming minimum (11 %) for ~40 s, and a light that should be dark flashes on. The mode
    select reads "PPFD - Plan" during a plan, so an automation that "makes sure the light is in Time
    Slot" never sees its value stick and re-sends it every minute. Answering an edit that changes
    nothing with ``Unchanged`` instead of a plan write breaks that loop."""

    detail: str = ""


BuildResult = Write | Needs | Refuse | Unchanged


@dataclass(frozen=True, slots=True)
class OutletRoute:
    """Where an outlet is written: the strip itself (``outlet``) or its host panel (``ps5``/``ps10``)."""

    block: str
    store: ConfigStore

    @property
    def store_key(self) -> str:
        return OUTLET if self.block == "outlet" else module_key(self.block)


@dataclass(frozen=True, slots=True)
class BuildContext:
    """What a builder may read. All of it belongs to the device the write goes to."""

    store: ConfigStore
    live: LiveState
    unit: TempUnit
    device_type: DeviceType | None = None
    plan_active: bool = False
    plan_stage_id: Any = None
    outlet_route: OutletRoute | None = None
    new_outlet_modes: bool = False       # the strip's firmware has outlet.NEW_MODES
    new_stage_id: Callable[[int], int] = field(default=lambda i: i)


def _set_field(key_path: list[str], leaf: str, value: Any, **kw: Any) -> Write:
    return Write(SET_FIELD, {"keyPath": key_path, leaf: value}, **kw)


def _need(ctx: BuildContext, *keys: str) -> Needs | None:
    missing = tuple(k for k in keys if not ctx.store.is_loaded(k))
    return Needs(missing) if missing else None


def _invalid(detail: str) -> Refuse:
    return Refuse(RefusalReason.INVALID_VALUE, detail)


def _absent(key: str) -> Refuse:
    return Refuse(RefusalReason.UNSUPPORTED, f"the device reports no {key} block")


def _guarded[**P](builder: Callable[P, BuildResult]) -> Callable[P, BuildResult]:
    """A value that does not parse is a refusal, never an exception; a write that would carry
    NaN/Infinity (e.g. ``number.set_value`` lets ``nan`` through) is refused (audit C4)."""

    @functools.wraps(builder)
    def build(*args: P.args, **kwargs: P.kwargs) -> BuildResult:
        try:
            result = builder(*args, **kwargs)
        except (ValueError, TypeError, ArithmeticError) as err:
            return _invalid(str(err) or type(err).__name__)
        if isinstance(result, Write) and not all_finite(result.params):
            return _invalid("not a finite number")
        return result

    return build


def _module_block(ctx: BuildContext, module: str) -> JsonDict | Needs | Refuse:
    key = module_key(module)
    need = _need(ctx, key)
    if need:
        return need
    value = ctx.store.copy_of(key)
    return value if isinstance(value, dict) else _absent(key)


def _module_write(module: str, block: JsonDict) -> Write:
    return _set_field(["device", module], module, block,
                      folds=((module_key(module), block),), views=((module, block),))


# ── Entry point for entity commands ─────────────────────────────────────────


@_guarded
def build_command(fld: str, subfield: str | None, value: str, ctx: BuildContext) -> BuildResult:
    """One entity command on loaded blocks."""
    fld = {"light_1": "light", "light_2": "light2"}.get(fld, fld)
    if fld == "se_light":
        return _se_light(subfield, value, ctx)
    if fld == "se_mode":
        return _se_mode(value)
    if fld == "indicator_light":
        # LED lit = led 0 (inverted, invariant 19).
        return _set_field(["outlet", "led"], "led", 0 if onoff(value) else 1)
    if fld == "outlet_mode":
        smart = 1 if str(value).strip().lower() == "smart" else 0
        return Write("setOutlet", {"num": 0, "psmode": smart})          # invariant 20
    if fld == "display_off":
        secs = system.scroff_seconds(value)
        return _set_field(["system", "scroff"], "scroff", secs, folds=((SCROFF, secs),))
    if fld == "plan_enabled":
        return _plan_enabled(value, ctx)
    m = OUTLET_FIELD.match(fld)
    if m:
        n = int(m.group(1))
        if not 1 <= n <= outlet.MAX_OUTLET:
            return Refuse(RefusalReason.UNKNOWN_COMMAND, f"outlet {n} out of range")
        return _outlet(n, m.group(2) or subfield, value, ctx)
    if fld in light.LIGHT_MODULES:
        return _light(fld, subfield, value, ctx)
    if fld in fan.FAN_MODULES:
        return _fan(fld, subfield, value, ctx)
    if fld in climate.CLIMATE_MODULES:
        return _climate(fld, subfield, value, ctx)
    if fld in target.ENV_FIELDS:
        return _env(fld, value, ctx)
    if fld in calibration.AIR_FIELDS:
        return _air_cal(fld, value, ctx)
    sm = calibration.SOIL_FIELD.match(fld)
    if sm:
        return _soil(sm.group(1), sm.group(2), value, ctx)
    return Refuse(RefusalReason.UNKNOWN_COMMAND, f"{fld}/{subfield}")


# ── Lights ──────────────────────────────────────────────────────────────────


def _release_light(module: str, ctx: BuildContext, *, level: int | None = None,
                   on: bool | None = None) -> BuildResult | None:
    """Opt a plan-controlled light out of the running plan: set the running stage's light to Manual,
    keeping its PPFD settings. Returns the write, a needs-more result, or None when there is nothing
    to release (no plan, no stages, no such light block)."""
    if not ctx.plan_active:
        return None
    need = _need(ctx, PLAN)
    if need:
        return need
    stored = ctx.store.copy_of(PLAN)
    if not (isinstance(stored, dict) and stored.get("stage")):
        return None
    new_plan = plan.release_running_light(stored, module, stage_id=ctx.plan_stage_id,
                                          level=level, on=on)
    if new_plan is None:
        return None
    if new_plan == stored:
        return Unchanged("running stage already has this light released")
    return _set_field(["plan"], "plan", new_plan, folds=((PLAN, new_plan),),
                      plan_active=bool(new_plan.get("enabled")))


def _unless_free(released: BuildResult | None, module: str, ctx: BuildContext,
                 **wanted: int) -> BuildResult | None:
    """``released`` (see :func:`_release_light`), or None when the light takes an ordinary command.

    A light that is out of the plan already can have been switched, dimmed or put in another mode
    since, and the running stage does not show that: only when the light itself is as ``wanted``
    there is nothing to do."""
    if not isinstance(released, Unchanged):
        return released
    need = _need(ctx, module_key(module))
    if need:
        return need
    blk = ctx.store.get(module_key(module))
    have = blk.value if blk and isinstance(blk.value, dict) else {}
    return released if all(have.get(k) == v for k, v in wanted.items()) else None


def _light(module: str, subfield: str | None, value: str, ctx: BuildContext) -> BuildResult:
    if subfield is not None and subfield not in light.CONFIG_SUBFIELDS:
        return Refuse(RefusalReason.UNKNOWN_COMMAND, f"{module}/{subfield}")
    activation = subfield == "mode" and str(value) in light.PLAN_MODE_ACTIVATIONS
    # A Manual pick on a plan-controlled light opts it OUT of the plan (its PPFD settings are kept),
    # so Manual sticks instead of the plan re-asserting PPFD on the next sync.
    if ctx.plan_active and subfield == "mode" and str(value) == "Manual":
        released = _unless_free(_release_light(module, ctx), module, ctx, modeType=0)
        if released is not None:
            return released
    if ctx.plan_active and subfield is not None and not activation:
        need = _need(ctx, PLAN)
        if need:
            return need
        stored = ctx.store.copy_of(PLAN)
        if isinstance(stored, dict) and stored.get("stage"):
            try:
                new_plan = plan.edit_running_light(stored, module, subfield, value,
                                                   stage_id=ctx.plan_stage_id, unit=ctx.unit)
            except (ValueError, TypeError) as err:
                return _invalid(str(err))
            if new_plan is not None:
                if new_plan == stored:
                    return Unchanged("running stage already has this light setting")
                return _set_field(["plan"], "plan", new_plan, folds=((PLAN, new_plan),),
                                  plan_active=bool(new_plan.get("enabled")))
    # A manual brightness change (an HA automation or a card tile) on a plan-controlled light also
    # opts it out of the plan, so manual control takes over without the plan re-asserting PPFD.
    if ctx.plan_active and subfield is None:
        cmd = light.parse_power(value)
        if "brightness" in cmd:
            state_on = onoff(cmd.get("state", "ON"))
            lvl = light_pct(cmd["brightness"], on_floor=state_on == 1)
            if lvl is not None:
                released = _unless_free(
                    _release_light(module, ctx, level=lvl, on=bool(state_on)), module, ctx,
                    mOnOff=state_on, **({"mLevel": lvl} if state_on else {}))
                if released is not None:
                    return released
    block = _module_block(ctx, module)
    if not isinstance(block, dict):
        return block
    if subfield is not None:
        try:
            light.apply_config(block, subfield, value, ctx.unit)
        except (ValueError, TypeError) as err:
            return _invalid(str(err))
        return _module_write(module, block)
    return _light_power(module, block, value, ctx)


def _light_power(module: str, block: JsonDict, value: str, ctx: BuildContext) -> BuildResult:
    """On/off, brightness and effect on the stored block.

    The level comes from the stored ``mLevel``, not the live output level;
    turning on at level 0 restores the last non-zero level.
    """
    cmd = light.parse_power(value)
    on = onoff(cmd.get("state", "ON"))
    live_on = ctx.live.view(module)
    if ("effect" in cmd and "brightness" not in cmd
            and int(live_on.get("on", live_on.get("mOnOff", 0)) or 0) == 0):
        on = 0          # a mode pick while off must not flash the light on
    try:
        if "brightness" in cmd:
            level = int(cmd["brightness"])
        else:
            level = int(block.get("mLevel", 0) or 0)
            if on == 1 and level == 0:
                level = int(ctx.live.last_level.get(module, 100))
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    blk = light.strip_live(block)
    blk["mOnOff"] = on
    blk["mLevel"] = light_pct(level, on_floor=on == 1) or 0
    if "effect" in cmd:
        blk["modeType"] = light.EFFECT_TO_TYPE.get(str(cmd.get("effect")), blk.get("modeType", 0))
    return _module_write(module, blk)


def _plan_enabled(value: str, ctx: BuildContext) -> Write:
    """Start/stop writes only ``["plan","enabled"]`` (invariant 26)."""
    on = onoff(value)
    folds: tuple[tuple[str, Any], ...] = ()
    stored = ctx.store.get(PLAN)
    if stored is not None and isinstance(stored.value, dict):
        new_plan = ctx.store.copy_of(PLAN)
        new_plan["enabled"] = 1 if on else 0
        folds = ((PLAN, new_plan),)
    return Write(SET_FIELD, {"keyPath": ["plan", "enabled"], "enabled": on}, folds=folds,
                 plan_active=bool(on))


# ── Fans ────────────────────────────────────────────────────────────────────


def _fan(module: str, subfield: str | None, value: str, ctx: BuildContext) -> BuildResult:
    if subfield is not None and subfield != "percentage" and subfield not in fan.CONFIG_SUBFIELDS:
        return Refuse(RefusalReason.UNKNOWN_COMMAND, f"{module}/{subfield}")
    block = _module_block(ctx, module)
    if not isinstance(block, dict):
        return block
    try:
        if subfield is None:
            light.strip_live(block)
            fan.apply_power(block, module, value, ctx.live.last_level.get(module))
        elif subfield == "percentage":
            light.strip_live(block)
            fan.apply_percentage(block, module, value)
        else:
            fan.apply_config(block, module, subfield, value)
            light.strip_live(block)
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    return _module_write(module, block)


# ── Climate ─────────────────────────────────────────────────────────────────


def _climate(module: str, subfield: str | None, value: str, ctx: BuildContext) -> BuildResult:
    if subfield is not None and subfield not in climate.CONFIG_SUBFIELDS:
        return Refuse(RefusalReason.UNKNOWN_COMMAND, f"{module}/{subfield}")
    block = _module_block(ctx, module)
    if not isinstance(block, dict):
        return block
    light.strip_live(block)      # never echo live on/level (invariant 16)
    try:
        if subfield is None:
            climate.apply_power(block, module, value, ctx.live.last_level.get(module))
        else:
            climate.apply_config(block, module, subfield, value)
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    return _module_write(module, block)


# ── Environment, calibration, soil ──────────────────────────────────────────


def _env(fld: str, value: str, ctx: BuildContext) -> BuildResult:
    need = _need(ctx, TARGET)
    if need:
        return need
    obj = ctx.store.copy_of(TARGET)
    if not isinstance(obj, dict):
        return _absent(TARGET)
    try:
        target.apply(obj, fld, value, ctx.unit)
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    return _set_field(["target"], "target", obj, folds=((TARGET, obj),))


def _air_cal(fld: str, value: str, ctx: BuildContext) -> BuildResult:
    need = _need(ctx, CALIBRATION)
    if need:
        return need
    obj = ctx.store.copy_of(CALIBRATION)
    if not isinstance(obj, dict):
        return _absent(CALIBRATION)
    try:
        calibration.apply_air(obj, fld, value, ctx.unit)
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    return _set_field(["calibration"], "calibration", obj, folds=((CALIBRATION, obj),))


def _soil(serial: str, kind: str, value: str, ctx: BuildContext) -> BuildResult:
    need = _need(ctx, SENCONFIG)
    if need:
        return need
    arr = ctx.store.copy_of(SENCONFIG)
    if not isinstance(arr, list) or not arr:
        return Refuse(RefusalReason.UNKNOWN_PROBE, "the device reports no soil probe config")
    entry = calibration.find_probe(arr, serial)
    if entry is None:
        return Refuse(RefusalReason.UNKNOWN_PROBE, serial)
    try:
        if not calibration.apply_soil(entry, kind, value, ctx.unit):
            return _invalid(f"{kind}={value}")
    except (ValueError, TypeError) as err:
        return _invalid(str(err))
    return _set_field(["device", "senConfig"], "senConfig", arr, folds=((SENCONFIG, arr),))


# ── Outlets ─────────────────────────────────────────────────────────────────


def _outlet_object(ctx: BuildContext, n: int) -> tuple[OutletRoute, JsonDict] | BuildResult:
    route = ctx.outlet_route
    if route is None:
        return Refuse(RefusalReason.WRONG_DEVICE, "device has no outlets")
    if not route.store.is_loaded(route.store_key):
        return Needs((route.store_key,))
    blk = route.store.copy_of(route.store_key)
    if not isinstance(blk, dict):
        return _absent(route.store_key)
    obj = blk.get(f"O{n}")
    if not isinstance(obj, dict):
        return Refuse(RefusalReason.NOT_LOADED, f"O{n} is not in the device's outlet block")
    return route, obj


def _outlet_write(route: OutletRoute, n: int, obj: JsonDict,
                  optimistic: tuple[tuple[str, str], ...] = ()) -> Write:
    ok = f"O{n}"
    return Write(SET_FIELD, {"keyPath": outlet.key_path(route.block, n), ok: obj},
                 outlet_fold=(route.store_key, ok, obj), optimistic=optimistic)


def _outlet_mode_refused(stored: JsonDict, mode: str, ctx: BuildContext) -> Refuse | None:
    """Modes that must not be started from here."""
    if mode not in outlet.NEW_MODES:
        return None
    if not ctx.new_outlet_modes:
        return Refuse(RefusalReason.UNSUPPORTED,
                      f"{mode} needs newer device firmware (AC5/AC10 3.23, S-Station 1.13)")
    if mode in outlet.FAN_MODE_TO_TYPE and ctx.device_type is not DeviceType.ST:
        return Refuse(RefusalReason.UNSUPPORTED, f"{mode} exists on the S-Station only")
    if mode == outlet.AUTO_REFILL and stored.get("modeType") != 15:
        # The app insists on a bottom water sensor; a pump without one would never stop early.
        return Refuse(RefusalReason.UNSUPPORTED,
                      "set up Auto Refill and its water sensor in the Spider Farmer app first")
    return None


def _outlet(n: int, sub: str | None, value: str, ctx: BuildContext) -> BuildResult:
    found = _outlet_object(ctx, n)
    if not isinstance(found, tuple):
        return found
    route, stored = found
    if sub is None:
        return _outlet_write(route, n, outlet.apply_power(stored, value))
    if sub == "mode":
        refused = _outlet_mode_refused(stored, value, ctx)
        if refused is not None:
            return refused
        obj = outlet.apply_mode(stored, value, ctx.device_type is DeviceType.ST)
        if obj is None:
            return _invalid(f"unknown outlet mode {value!r}")
        # Show the picked mode right away; the confirm read corrects it (v3.19.320).
        return _outlet_write(route, n, obj, optimistic=((f"outlet_{n}_mode", value),) if value else ())
    obj = outlet.complete(stored)
    if outlet.apply_subfield(obj, sub, value, ctx.unit):
        if sub in ("heat_target", "heat_trigger") and not outlet.heating_ok(obj):
            return _invalid("the heating target must be above the trigger temperature")
        return _outlet_write(route, n, obj)
    if sub in ("dev_type", "temp_device", "humidity_device", "co2_device", "cycle_start",
               "cycle_run", "cycle_off", "cycle_times", "ts_start", "ts_stop", "ts_type",
               "heat_target", "heat_trigger", "refill_max"):
        return _invalid(f"outlet {sub}={value!r}")
    # Drip advanced settings are not modelled on the wire (original: "stored in HA only").
    return Refuse(RefusalReason.UNSUPPORTED, f"outlet_{n}_{sub} is not a device setting")


@_guarded
def build_outlet_schedule(n: int, periods: Sequence[Any], ctx: BuildContext) -> BuildResult:
    """``set_outlet_schedule``."""
    found = _outlet_object(ctx, n)
    if not isinstance(found, tuple):
        return found
    route, stored = found
    if not isinstance(periods, list | tuple):
        return _invalid("periods must be a list")
    return _outlet_write(route, n, outlet.build_schedule(stored, list(periods)))


@_guarded
def build_outlet_config(n: int, mode: str, config: Mapping[str, Any],
                        ctx: BuildContext) -> BuildResult:
    """``set_outlet_config``: mode and its fields in one complete object."""
    found = _outlet_object(ctx, n)
    if not isinstance(found, tuple):
        return found
    route, stored = found
    refused = _outlet_mode_refused(stored, mode, ctx)
    if refused is not None:
        return refused
    obj = outlet.build_config(stored, mode, dict(config or {}), ctx.unit,
                              ctx.device_type is DeviceType.ST)
    if obj is None:
        return _invalid(f"unknown outlet mode {mode!r}")
    if mode == outlet.SUBSTRATE_HEATING and not outlet.heating_ok(obj):
        return _invalid("the heating target must be above the trigger temperature")
    return _outlet_write(route, n, obj)


# ── SE lights ───────────────────────────────────────────────────────────────


def _se_light(subfield: str | None, value: str, ctx: BuildContext) -> BuildResult:
    if subfield is None:
        return Write("setOnOff", {"on": onoff(value)})
    if subfield == "brightness":
        v = light_pct(value)
        return Write("setLight", {"brightness": v}) if v is not None else _invalid(value)
    if subfield not in se_light.SCHEDULE_SUBFIELDS:
        return Refuse(RefusalReason.UNKNOWN_COMMAND, f"se_light/{subfield}")
    need = _need(ctx, SE_LIGHT)
    if need:
        return need
    block = ctx.store.copy_of(SE_LIGHT)
    if not isinstance(block, dict):
        return Refuse(RefusalReason.NOT_LOADED, "the device reports no light config")
    if not se_light.apply_schedule_field(block, subfield, value):
        return _invalid(f"{subfield}={value!r}")
    return Write("setConfigFile", {"configFile": {"light": block}}, folds=((SE_LIGHT, block),))


def _se_mode(value: str) -> BuildResult:
    if str(value).strip().lower() == "linked":
        return Refuse(RefusalReason.NOT_SETTABLE, "Linked follows the RJ12 cable (invariant 10)")
    mode = se_light.mode_value(value)
    if mode is None:
        return _invalid(f"unknown SE mode {value!r}")
    return Write("setMode", {"mode": mode})


@_guarded
def build_se_schedule(periods: Sequence[Any], ctx: BuildContext) -> BuildResult:
    """``set_se_schedule``."""
    need = _need(ctx, SE_LIGHT)
    if need:
        return need
    block = ctx.store.copy_of(SE_LIGHT)
    if not isinstance(block, dict):
        return Refuse(RefusalReason.NOT_LOADED, "the device reports no light config")
    if not isinstance(periods, list | tuple) or not periods:
        return _invalid("no periods")
    new = se_light.build_schedule(block, list(periods))
    if new is None:
        return _invalid("no valid periods")
    return Write("setConfigFile", {"configFile": {"light": new}}, folds=((SE_LIGHT, new),))


# ── Alarm thresholds, plan ──────────────────────────────────────────────────


@_guarded
def build_alarm_settings(settings: Mapping[str, Any], ctx: BuildContext) -> BuildResult:
    """``set_alarm_settings`` on the stored block."""
    if not isinstance(settings, Mapping):
        return _invalid("settings must be an object")
    need = _need(ctx, ALARM)
    if need:
        return need
    obj = ctx.store.copy_of(ALARM)
    if not isinstance(obj, dict):
        return Refuse(RefusalReason.NOT_LOADED, "the device reports no alarm block")
    alarm.apply(obj, settings, ctx.unit)
    return _set_field(["alarm"], "alarm", obj, folds=((ALARM, obj),))


@_guarded
def build_plan(stages: Sequence[Mapping[str, Any]], enabled: object,
               ctx: BuildContext) -> BuildResult:
    """``set_plan``. A device without a plan (read, absent) starts empty."""
    if not isinstance(stages, list | tuple):
        return _invalid("stages must be a list")
    need = _need(ctx, PLAN)
    if need:
        return need
    stored = ctx.store.copy_of(PLAN)
    new_plan = plan.build(stored if isinstance(stored, dict) else None, list(stages), enabled,
                          ctx.new_stage_id)
    return _set_field(["plan"], "plan", new_plan, folds=((PLAN, new_plan),),
                      plan_active=bool(new_plan.get("enabled")))


# ── Device management ───────────────────────────────────────────────────────


def build_sensor_heating(on: bool) -> Write:
    """Air-sensor self-clean: ``{"on": 0|1}``."""
    return Write("setSensorHeating", {"on": 1 if on else 0})


def build_reboot() -> Write:
    """``setDevRestart`` with empty params; never reset/restore (invariant 35)."""
    return Write("setDevRestart", {})


def encode_apply_bundle(settings: Mapping[str, Any]) -> str:
    """The ``apply_bundle`` command value service sent it."""
    return json.dumps(dict(settings or {}))
