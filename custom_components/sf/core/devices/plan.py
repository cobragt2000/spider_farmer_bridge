"""Grow plan ``["plan"]``: parse, project the running stage, and build plan writes.

The plan arrives only with getConfigFile (invariant 14). Start/stop writes only
``["plan","enabled"]`` (invariant 26). While a plan runs, light edits go into the running stage,
but the card's mode activations do not (invariant 24).

Parse: original (``_plan_light``, ``_parse_plan``). Projection:.
Build: (``_apply_plan_light``, ``build_plan``) and 945-1003
(``_cmd_light_into_plan``).
"""
from __future__ import annotations

import contextlib
import copy
import json
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from ..api import PlanLight, PlanProgress, PlanStage, TempUnit
from .common import JsonDict, as_dict, first_dict, onoff
from .light import (
    PPFD_DIM_MIN,
    PPFD_LIMITS,
    PPFD_TARGET_MIN,
    THRESHOLD_FLOOR_F,
    apply_subfield,
    floor_ppfd,
    sync_periods,
)
from .target import decode as decode_target
from .units import abs_bound, c_to_disp

_LIGHT_MODE = {0: "Manual", 1: "Time Slot", 12: "PPFD"}
_LIGHT_MODE_TO = {"Manual": 0, "Time Slot": 1, "PPFD": 12}


def _hhmm(s: object) -> str:
    try:
        v = int(s)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        return "00:00"
    return f"{v // 3600:02d}:{(v % 3600) // 60:02d}"


def plan_light(block: object) -> PlanLight | None:
    """A stage's light1/light2 block -> card fields."""
    if not isinstance(block, dict):
        return None
    tp0 = first_dict(block.get("timePeriod"))
    pp0 = first_dict(block.get("ppfdPeriod"))
    try:
        mode = _LIGHT_MODE.get(block.get("modeType"), "Time Slot")  # type: ignore[arg-type]
    except TypeError:
        mode = "Time Slot"
    return PlanLight(
        mode=mode, go_dark=block.get("darkTemp") or 0, turn_off=block.get("offTemp") or 0,
        ts_start=_hhmm(tp0.get("startTime", 0)), ts_stop=_hhmm(tp0.get("endTime", 0)),
        ts_bri=int(tp0.get("brightness", 0) or 0), ts_fade=int(tp0.get("fadeTime", 0) or 0) // 60,
        ppfd_target=int(pp0.get("brightness", 0) or 0),
        ppfd_start=_hhmm(pp0.get("startTime", 0)), ppfd_stop=_hhmm(pp0.get("endTime", 0)),
        ppfd_fade=int(pp0.get("fadeTime", 0) or 0) // 60,
        ppfd_min=int(block.get("ppfdMinBrightness", 0) or 0),
        ppfd_max=int(block.get("ppfdMaxBrightness", 0) or 0),
    )


def plan_block(d: object) -> tuple[bool, JsonDict | None]:
    """(has a configFile, its plan block or None) from a getConfigFile ``data``."""
    cf = as_dict(d).get("configFile")
    if not isinstance(cf, dict):
        return False, None
    p = cf.get("plan")
    return True, p if isinstance(p, dict) else None


def parse(plan: object) -> tuple[bool, list[PlanStage]]:
    """(enabled, stages). Stages are parsed even when the plan is stopped (v3.19.151)."""
    if not isinstance(plan, dict):
        return False, []
    stages: list[PlanStage] = []
    for s in plan.get("stage") or []:
        if not isinstance(s, dict):
            continue
        t = as_dict(s.get("target"))
        tt, th, tc = as_dict(t.get("temp")), as_dict(t.get("humi")), as_dict(t.get("co2"))
        stages.append(PlanStage(
            stageId=s.get("stageId"), label=s.get("label") or "",
            start=s.get("startDate"), end=s.get("endDate"),
            temp_day=tt.get("targetDay"), temp_night=tt.get("targetNight"),
            temp_dz=tt.get("deadband"),
            humi_day=th.get("targetDay"), humi_night=th.get("targetNight"),
            humi_dz=th.get("deadband"),
            co2_day=tc.get("targetDay"), co2_night=tc.get("targetNight"), co2_dz=tc.get("deadband"),
            alarm=s.get("alarmDate"),
            light1=plan_light(s.get("light1")), light2=plan_light(s.get("light2")),
        ))
    return bool(plan.get("enabled")), stages


def progress_of(pl: Mapping[str, Any]) -> PlanProgress:
    """getDevSta ``plan`` block -> progress."""
    return PlanProgress(running=bool(pl.get("isPlanRun")), stageId=pl.get("stageId"),
                        totalDays=pl.get("planedTotalDays"), planted=pl.get("planedDays"),
                        remain=pl.get("planRemainDays"), progress=pl.get("planProgress"))


def running_stage(stages: Sequence[PlanStage], stage_id: Any) -> PlanStage | None:
    """The stage with ``stage_id``, else the first one."""
    if not stages:
        return None
    return next((s for s in stages if s.get("stageId") == stage_id), stages[0])


def stage_states(stage: PlanStage, unit: TempUnit) -> dict[str, str]:
    """Env-target and light states of the running stage.

    For the HA plan feature: while a plan runs, these replace the base ``target`` and the
    standalone light schedule on the tiles (invariant 25).
    """
    tgt: JsonDict = {}
    for blk in ("temp", "humi", "co2"):
        sub: JsonDict = {}
        for src, dst in (("day", "targetDay"), ("night", "targetNight"), ("dz", "deadband")):
            v = stage.get(f"{blk}_{src}")
            if v is not None:
                sub[dst] = v
        if sub:
            tgt[blk] = sub
    out = decode_target(tgt, unit) if tgt else {}
    floor = abs_bound(THRESHOLD_FLOOR_F, unit)

    def thr(c: object) -> str:
        v = c_to_disp(c, unit)
        return str(v) if v is not None and v >= floor else "0"

    for key, num in (("light1", 1), ("light2", 2)):
        light = stage.get(key)
        if not isinstance(light, dict):
            continue
        base = f"light_{num}"
        t = int(light.get("ppfd_target", 0) or 0)
        lo = int(light.get("ppfd_min", 0) or 0)
        hi = int(light.get("ppfd_max", 0) or 0)
        if light.get("mode") == "PPFD":
            t = max(PPFD_TARGET_MIN, t)
            lo = min(100, max(PPFD_DIM_MIN, lo))
            hi = 100 if hi < lo else min(100, hi)
        out.update({
            f"{base}_go_dark": thr(light.get("go_dark") or 0),
            f"{base}_turn_off": thr(light.get("turn_off") or 0),
            f"{base}_schedule_start": str(light.get("ts_start", "00:00")),
            f"{base}_schedule_stop": str(light.get("ts_stop", "00:00")),
            f"{base}_schedule_brightness": str(int(light.get("ts_bri", 0) or 0)),
            f"{base}_fade": str(int(light.get("ts_fade", 0) or 0)),
            f"{base}_ppfd_target": str(t),
            f"{base}_ppfd_start": str(light.get("ppfd_start", "00:00")),
            f"{base}_ppfd_stop": str(light.get("ppfd_stop", "00:00")),
            f"{base}_ppfd_fade": str(int(light.get("ppfd_fade", 0) or 0)),
            f"{base}_ppfd_min": str(lo),
            f"{base}_ppfd_max": str(hi),
        })
    return out


# ── Encoding ────────────────────────────────────────────────────────────────


def _sec(hhmm: object) -> int | None:
    try:
        h, m = str(hhmm).split(":")
        return int(h) * 3600 + int(m) * 60
    except (ValueError, AttributeError):
        return None


def apply_plan_light(base_light: object, edit: object) -> Any:
    """Card light fields onto a stage's light block."""
    if not isinstance(edit, dict):
        return base_light
    bl = copy.deepcopy(base_light) if isinstance(base_light, dict) else {}
    mode = edit.get("mode")
    # Inside a plan the light is genuinely PPFD; "PPFD - Plan" / "Planting Plan" are the overview's
    # labels for it (as edit_running_light also maps). Without this, an unknown mode left modeType
    # untouched and disabled BOTH periods -> a modeType-12 block with no enabled period (the SF app
    # then shows the light's plan settings as an empty "no adaptor" box).
    if mode in ("PPFD - Plan", "Planting Plan"):
        mode = "PPFD"
    mt = _LIGHT_MODE_TO.get(mode) if isinstance(mode, str) else None
    if mt is not None:
        bl["modeType"] = mt
    if edit.get("go_dark") is not None:
        bl["darkTemp"] = edit["go_dark"]
    if edit.get("turn_off") is not None:
        bl["offTemp"] = edit["turn_off"]
    tp = bl.get("timePeriod")
    tp0 = dict(tp[0]) if isinstance(tp, list) and tp and isinstance(tp[0], dict) else {"weekmask": 127}
    for src, dst, conv in _PERIOD_EDITS:
        if src.startswith("ts_"):
            _edit(tp0, edit, src, dst, conv)
    tp0["enabled"] = 1 if mode == "Time Slot" else 0
    bl["timePeriod"] = [tp0]
    pp = bl.get("ppfdPeriod")
    pp0 = dict(pp[0]) if isinstance(pp, list) and pp and isinstance(pp[0], dict) else {"weekmask": 127}
    for src, dst, conv in _PERIOD_EDITS:
        if src.startswith("ppfd_"):
            _edit(pp0, edit, src, dst, conv)
    pp0["enabled"] = 1 if mode == "PPFD" else 0
    bl["ppfdPeriod"] = [pp0]
    if edit.get("ppfd_min") is not None:
        bl["ppfdMinBrightness"] = int(edit["ppfd_min"])
    if edit.get("ppfd_max") is not None:
        bl["ppfdMaxBrightness"] = int(edit["ppfd_max"])
    floor_ppfd(bl, any(edit.get(k) is not None for k in PPFD_LIMITS))
    return bl


def _minutes(v: Any) -> int:
    return int(v) * 60


_PERIOD_EDITS: tuple[tuple[str, str, Callable[[Any], int | None]], ...] = (
    ("ts_start", "startTime", _sec), ("ts_stop", "endTime", _sec), ("ts_bri", "brightness", int),
    ("ts_fade", "fadeTime", _minutes),
    ("ppfd_start", "startTime", _sec), ("ppfd_stop", "endTime", _sec),
    ("ppfd_target", "brightness", int), ("ppfd_fade", "fadeTime", _minutes),
)


def _edit(period: JsonDict, edit: Mapping[str, Any], src: str, dst: str,
          conv: Callable[[Any], int | None]) -> None:
    v = edit.get(src)
    if v is None:
        return
    out = conv(v)
    if out is not None:
        period[dst] = out


def build(stored: JsonDict | None, stages: Sequence[Mapping[str, Any]], enabled: object,
          new_stage_id: Callable[[int], int]) -> JsonDict:
    """Full plan from the card's stage list over the stored plan.

    Stages match stored ones by stageId; a new stage clones the first stored stage and gets
    ``new_stage_id(index)``. ``stored`` None means the device has no plan (read and absent).
    """
    cached = stored or {}
    existing: dict[Any, JsonDict] = {}
    tmpl: JsonDict | None = None
    for s in cached.get("stage") or []:
        if isinstance(s, dict):
            if s.get("stageId") is not None:
                existing[s["stageId"]] = s
            if tmpl is None:
                tmpl = s
    out: list[JsonDict] = []
    for st in stages:
        if not isinstance(st, dict):
            continue
        sid = st.get("stageId")
        known = sid is not None and sid in existing
        base: JsonDict = (copy.deepcopy(existing[sid]) if known
                          else copy.deepcopy(tmpl) if tmpl else {})
        if not known:
            base["stageId"] = new_stage_id(len(out))
        if st.get("label") is not None:
            base["label"] = str(st["label"])
        for k_in, k_out in (("start", "startDate"), ("end", "endDate"), ("alarm", "alarmDate")):
            if st.get(k_in) is not None:
                with contextlib.suppress(ValueError, TypeError):
                    base[k_out] = int(st[k_in])
        base.setdefault("color", 1)
        tgt: JsonDict = as_dict(base.get("target"))
        it = as_dict(st.get("target"))
        for metric in ("temp", "humi", "co2"):
            m = it.get(metric)
            if not isinstance(m, dict):
                continue
            blk = dict(tgt.get(metric) or {})
            for k_in, k_out in (("day", "targetDay"), ("night", "targetNight"), ("dz", "deadband")):
                if m.get(k_in) is not None:
                    blk[k_out] = m[k_in]
            tgt[metric] = blk
        day = as_dict(it.get("day"))        # the climate's day, kept from an app template
        day_start, day_end = _sec(day.get("start")), _sec(day.get("end"))
        if day_start is not None and day_end is not None:
            tgt["dayTime"] = {"startTime": day_start, "endTime": day_end}
        base["target"] = tgt
        for key in ("light1", "light2"):
            if isinstance(st.get(key), dict):
                base[key] = apply_plan_light(base.get(key), st[key])
        out.append(base)
    return {"enabled": onoff(enabled), "stage": out}


def edit_running_light(stored: JsonDict, module: str, subfield: str, value: str, *,
                       stage_id: Any, unit: TempUnit) -> JsonDict | None:
    """A light config edit into the running stage.

    Returns the new plan, or None when the stored plan has no stages. Raises ValueError/TypeError
    on a bad value.
    """
    if not isinstance(stored.get("stage"), list) or not stored["stage"]:
        return None
    plan = copy.deepcopy(stored)
    stages = plan["stage"]
    stage = next((s for s in stages if isinstance(s, dict) and s.get("stageId") == stage_id), None)
    if stage is None:
        stage = stages[0]
    key = "light1" if module == "light" else "light2"
    block = stage.get(key)
    if not isinstance(block, dict):
        block = {"modeType": 0, "darkTemp": 0, "offTemp": 0,
                 "timePeriod": [{"enabled": 0, "weekmask": 127, "startTime": 0, "endTime": 0,
                                 "brightness": 0, "fadeTime": 0}],
                 "ppfdPeriod": [{"enabled": 0, "weekmask": 127, "startTime": 0, "endTime": 0,
                                 "brightness": 0, "fadeTime": 0}],
                 "ppfdMinBrightness": 0, "ppfdMaxBrightness": 0}
        stage[key] = block

    def one(k: str, v: Any) -> None:
        # In a plan the light is genuinely PPFD; "PPFD - Plan" maps to PPFD here.
        if k == "mode" and str(v) in ("PPFD - Plan", "Planting Plan"):
            v = "PPFD"
        apply_subfield(block, k, v, unit)

    if subfield == "apply_bundle":
        payload = json.loads(value)
        if not isinstance(payload, dict):
            raise ValueError("apply_bundle payload is not an object")
        for k, v in payload.items():
            one(str(k), v)
        limits = not PPFD_LIMITS.isdisjoint(payload)
    else:
        one(subfield, value)
        limits = subfield in PPFD_LIMITS
    # Enforce invariant 23 (only the period matching modeType is enabled) after the edit. Without
    # this, switching a Manual light into the plan (save & apply -> mode "PPFD - Plan") left modeType
    # at 12 with ppfdPeriod still disabled -> a PPFD light with no active period, which the SF app
    # renders as an empty "no light adaptor" box (the #1 plan-light corruption). sync_periods also
    # floors PPFD for a modeType-12 block.
    sync_periods(block, limits)
    return plan


def release_running_light(stored: JsonDict, module: str, *, stage_id: Any,
                          level: int | None = None, on: bool | None = None) -> JsonDict | None:
    """Opt one light out of the running plan: set the running stage's light to Manual (modeType 0)
    while KEEPING its stored PPFD settings (the ``ppfdPeriod`` data stays, only disabled, so the plan
    is not destroyed and the light can be put back on PPFD later). Optionally set the manual on/off
    and brightness. Returns the new plan, or None when the plan has no stages or no such light block.

    This is how a manual brightness change (an HA automation or a card tile) takes a light out of the
    plan's control without touching the rest of the plan (the other light, climate, dates, stages).
    """
    if not isinstance(stored.get("stage"), list) or not stored["stage"]:
        return None
    plan = copy.deepcopy(stored)
    stages = plan["stage"]
    stage = next((s for s in stages if isinstance(s, dict) and s.get("stageId") == stage_id), None)
    if stage is None:
        stage = stages[0]
    block = stage.get("light1" if module == "light" else "light2")
    if not isinstance(block, dict):
        return None
    block["modeType"] = 0
    if on is not None:
        block["mOnOff"] = 1 if on else 0
    if level is not None:
        block["mLevel"] = max(0, min(100, int(level)))
    sync_periods(block)        # modeType 0 -> both periods disabled; the PPFD data is preserved
    return plan


def template_to_stage(record: Mapping[str, Any]) -> PlanStage | None:
    """A cloud planting template (userPlanting / psd) -> a flat :class:`PlanStage`.

    A template is one device-shape stage split into three JSON strings
    (``stageLightJson`` / ``stageLightJson2`` / ``stageEnvironmentJson``). We rebuild the
    device stage and run it through :func:`parse`, so the result is identical to a stage read
    from the controller (same units, same light decoding). Returns None without a light block.
    Dates are left unset; the importer assigns ``start`` / ``end`` on apply.
    """
    def _obj(v: object) -> Any:
        if isinstance(v, str):
            try:
                return json.loads(v)
            except json.JSONDecodeError:
                return None
        return v if isinstance(v, dict) else None

    light1 = _obj(record.get("stageLightJson"))
    if light1 is None:
        return None
    light2 = _obj(record.get("stageLightJson2"))
    device_stage = {
        "stageId": None, "label": record.get("stageName") or "",
        "startDate": None, "endDate": None, "alarmDate": None, "color": 1,
        "light1": light1, "light2": light2 if light2 is not None else light1,
        "target": _obj(record.get("stageEnvironmentJson")) or {},
    }
    _, stages = parse({"enabled": 0, "stage": [device_stage]})
    return stages[0] if stages else None


def template_to_write_stage(record: Mapping[str, Any]) -> JsonDict | None:
    """A cloud planting template -> a stage in the shape :func:`build` consumes.

    ``build`` expects a nested ``target`` (``temp``/``humi``/``co2`` with ``day``/``night``/``dz``)
    and card-field ``light1``/``light2``. The template's env JSON is already nested
    (``targetDay``/``targetNight``/``deadband``); the light JSON is the device block, decoded to
    card fields via :func:`plan_light`. Returns None without a light block. Dates are left unset;
    ``build`` assigns a new ``stageId`` and the importer sets ``start``/``end`` later.
    """
    def _obj(v: object) -> Any:
        if isinstance(v, str):
            try:
                return json.loads(v)
            except json.JSONDecodeError:
                return None
        return v if isinstance(v, dict) else None

    light1 = _obj(record.get("stageLightJson"))
    if light1 is None:
        return None
    light2 = _obj(record.get("stageLightJson2"))
    env = as_dict(_obj(record.get("stageEnvironmentJson")))

    def blk(metric: str) -> JsonDict:
        m = as_dict(env.get(metric))
        return {"day": m.get("targetDay"), "night": m.get("targetNight"), "dz": m.get("deadband")}

    return {
        "stageId": None, "label": record.get("stageName") or "",
        "target": {"temp": blk("temp"), "humi": blk("humi"), "co2": blk("co2")},
        "light1": plan_light(light1),
        "light2": plan_light(light2 if light2 is not None else light1),
    }


#: Filled in when a stage leaves them out: the app's template always carries every value.
_TEMPLATE_DEFAULTS = {"temp": {"deadband": 2}, "humi": {"deadband": 5},
                      "co2": {"targetDay": 500, "targetNight": 500, "deadband": 100}}


def template_day(environment_json: object) -> dict[str, str] | None:
    """The climate day of a template (``dayTime``) as ``{"start": "08:00", "end": "20:00"}``."""
    try:
        day = as_dict(json.loads(str(environment_json))).get("dayTime")
    except json.JSONDecodeError:
        return None
    if not isinstance(day, dict) or day.get("startTime") is None or day.get("endTime") is None:
        return None
    return {"start": _hhmm(day["startTime"]), "end": _hhmm(day["endTime"])}


def stage_to_template(name: str, stage: Mapping[str, Any]) -> dict[str, str]:
    """A stage in :func:`build`'s shape -> a cloud planting template (the reverse of
    :func:`template_to_stage`), as ``userPlanting/addOrEditTemplate`` takes it.

    Raises ValueError when a temperature or humidity target is missing.
    """
    built = build(None, [stage], 0, lambda _i: 0)["stage"]
    device = built[0] if built else {}
    target = as_dict(device.get("target"))
    env: JsonDict = {}
    for metric, defaults in _TEMPLATE_DEFAULTS.items():
        blk = {**defaults, **as_dict(target.get(metric))}
        missing = [k for k in ("targetDay", "targetNight") if blk.get(k) is None]
        if missing:
            raise ValueError(metric)
        env[metric] = {k: float(blk[k]) for k in ("targetDay", "targetNight", "deadband")}
    light1 = as_dict(device.get("light1")) or apply_plan_light(None, {"mode": "Manual"})
    light2 = as_dict(device.get("light2")) or copy.deepcopy(light1)
    for light in (light1, light2):
        light.setdefault("modeType", 0)
        light.setdefault("darkTemp", 0)
        light.setdefault("offTemp", 0)
        light.setdefault("mOnOff", 0)
        light.setdefault("mLevel", PPFD_DIM_MIN)
        light.setdefault("ppfdMinBrightness", PPFD_DIM_MIN)
        light.setdefault("ppfdMaxBrightness", 100)
        for key in ("timePeriod", "ppfdPeriod"):
            for period in light[key]:
                for field in ("startTime", "endTime", "brightness", "fadeTime"):
                    period.setdefault(field, 0)
    # Without a day of its own, it is the time the light is on (as in the app's own presets).
    on = next((p for lt in (light1, light2) for k in ("ppfdPeriod", "timePeriod") for p in lt[k]
               if p.get("enabled") and p["startTime"] != p["endTime"]),
              {"startTime": 5 * 3600, "endTime": 23 * 3600})
    env = {"dayTime": target.get("dayTime")
           or {"startTime": on["startTime"], "endTime": on["endTime"]}, **env}

    def dump(v: JsonDict) -> str:
        return json.dumps(v, separators=(",", ":"))

    return {"stageName": name, "stageLightJson": dump(light1), "stageLightJson2": dump(light2),
            "stageEnvironmentJson": dump(env)}
