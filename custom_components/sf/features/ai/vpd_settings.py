"""Parse a panel's card_options into VPD-control settings. Pure: dict in, config out.

Reuses classify.card_opt so prod ("ai_<name>") and the dev card ("dev_ai_<name>") share
one reader, exactly like the other AI-tab options. The card writes these keys via
sf.set_card_option; feature.py reads them back per panel for the control tick.

Keys (unprefixed): vpd_mode, vpd_target, vpd_leaf_offset, vpd_temp_target, vpd_rh_min,
vpd_rh_max, vpd_confidence, vpd_shadow, vpd_allow, and vpd_gains (a dict or JSON string
mapping "<device-key>:<metric>" -> {"value": float, "locked": bool}).
"""
from __future__ import annotations

import json
from collections.abc import Mapping
from typing import Any

from .classify import card_opt
from .control import VPD_MODES, VpdControlConfig, GainOverride


def _float(co: Mapping[str, Any] | None, name: str, default: float) -> float:
    try:
        v = card_opt(co, name)
        return default if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return default


def _opt_float(co: Mapping[str, Any] | None, name: str) -> float | None:
    v = card_opt(co, name)
    if v is None or v == "":
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _bool(co: Mapping[str, Any] | None, name: str, default: bool) -> bool:
    v = card_opt(co, name)
    if v is None or v == "":
        return default
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ("1", "true", "yes", "on")


def vpd_config(co: Mapping[str, Any] | None) -> VpdControlConfig:
    """Typed VPD-control config for a panel; defaults (mode "off") when unset."""
    mode = str(card_opt(co, "vpd_mode") or "off").strip().lower()
    if mode not in VPD_MODES:
        mode = "off"
    rh_min = _float(co, "vpd_rh_min", 0.0)
    rh_max = _float(co, "vpd_rh_max", 100.0)
    if rh_min > rh_max:                         # tolerate swapped bounds
        rh_min, rh_max = rh_max, rh_min
    conf = _float(co, "vpd_confidence", VpdControlConfig.confidence_threshold)
    return VpdControlConfig(
        mode=mode,
        target_vpd_kpa=_float(co, "vpd_target", VpdControlConfig.target_vpd_kpa),
        leaf_offset_c=_opt_float(co, "vpd_leaf_offset"),
        temp_target_c=_opt_float(co, "vpd_temp_target"),
        rh_min=max(0.0, rh_min),
        rh_max=min(100.0, rh_max),
        confidence_threshold=min(1.0, max(0.0, conf)),
        shadow=_bool(co, "vpd_shadow", True),
        allow=_bool(co, "vpd_allow", False),
    )


def gain_overrides(co: Mapping[str, Any] | None) -> dict[tuple[str, str], GainOverride]:
    """Parse vpd_gains ("<device>:<metric>" -> {value, locked}); dict or JSON string."""
    raw = card_opt(co, "vpd_gains")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except (ValueError, TypeError):
            raw = {}
    if not isinstance(raw, dict):
        return {}
    out: dict[tuple[str, str], GainOverride] = {}
    for key, spec in raw.items():
        # The metric is the LAST part: a power-strip outlet key has a colon itself
        # ("ac10:outlet_3:humidity").
        dev, sep, metric = str(key).rpartition(":")
        if not sep or not isinstance(spec, dict) or "value" not in spec:
            continue
        try:
            value = float(spec["value"])
        except (TypeError, ValueError):
            continue
        out[(dev, metric)] = GainOverride(value=value, locked=bool(spec.get("locked", False)))
    return out
