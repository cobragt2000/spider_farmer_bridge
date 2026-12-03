"""The integration's services, registered once from ``async_setup``.

Same names, fields, defaults and admin flags (contract
``tests/contract/data/services.json``). Changes: every device write goes through the
command gate, so ``set_se_schedule``, ``set_outlet_schedule``, ``set_outlet_config``,
``set_alarm_settings`` and ``set_plan`` respect "Allow device control";
refusals and offline devices raise translated errors instead of passing silently; one resolver
maps targets to devices. Time-lapse and AI services delegate to the features.
"""
from __future__ import annotations

import json
import logging
import math
import re
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.service import async_register_admin_service

from ..const import (
    CONF_CARD_OPTIONS,
    CONF_OUTLET_ENV,
    CONF_SMART_CONTROL,
    CONF_STRIP_SENSORS,
    DOMAIN,
    TIMELAPSE_CAPTURE_WINDOWS,
)
from ..core.api import (
    Command,
    RebootDevice,
    SetSensorHeating,
    WriteAlarmSettings,
    WriteOutletConfig,
    WriteOutletSchedule,
    WritePlan,
    WriteSeSchedule,
)
from .gate import gate_error

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
_OUTLET_UID = re.compile(r"^ggs_([0-9a-f]+)_outlet_(\d+)(?:_|$)")
APPLY_MODULES = frozenset({"fan", "blower", "heater", "humidifier", "dehumidifier", "light",
                           "light2"})

SCHEDULE_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                              vol.Required("periods"): [dict]})
OUTLET_CONFIG_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                   vol.Required("mode"): cv.string,
                                   vol.Optional("config", default=dict): dict})
ALARM_SETTINGS_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                    vol.Required("settings"): dict})
APPLY_BUNDLE_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                  vol.Required("module"): cv.string,
                                  vol.Required("settings"): dict})
CARD_OPTION_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                 vol.Required("key"): cv.string,
                                 vol.Required("value"): cv.string})
SET_PLAN_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                              vol.Required("stages"): list,
                              vol.Optional("enabled", default=False): vol.Any(bool, int)})
SENSOR_HEATING_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                    vol.Required("on"): vol.Any(bool, int)})
REBOOT_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids})
STRIP_SENSOR_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                  vol.Required("source"): vol.In(["sf", "external"]),
                                  vol.Optional("temp_entity", default=""): cv.string,
                                  vol.Optional("humi_entity", default=""): cv.string})


def _finite_number(value: Any) -> Any:
    """A number (or numeric string) the control loops can use; stored as given."""
    if isinstance(value, bool):
        raise vol.Invalid("expected a number")
    try:
        number = float(value)
    except (TypeError, ValueError) as err:
        raise vol.Invalid("expected a number") from err
    if not math.isfinite(number):
        raise vol.Invalid("expected a finite number")
    return value


def _loop_settings(*numeric: str) -> vol.All:
    """``settings`` of the loop services: the numeric keys are checked (the original code stored anything, and one bad value stopped every loop), other keys pass as before."""
    return vol.All(dict, vol.Schema({vol.Optional(k): vol.Any(None, _finite_number)
                                     for k in numeric}, extra=vol.ALLOW_EXTRA))


SMART_SETTINGS = _loop_settings("target", "deadband", "escalate_after_s", "escalate_drop",
                                "ease_band", "min_on_s", "min_off_s")
OUTLET_ENV_SETTINGS = _loop_settings("deadband", "min_on_s", "min_off_s")
SMART_CONTROL_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                   vol.Required("enabled"): vol.Any(bool, int),
                                   vol.Optional("settings", default={}): SMART_SETTINGS})
OUTLET_ENV_SCHEMA = vol.Schema({vol.Required("entity_id"): cv.entity_ids,
                                vol.Required("enabled"): vol.Any(bool, int),
                                vol.Optional("mode", default="Temperature"): cv.string,
                                vol.Optional("direction", default="Cooling"): cv.string,
                                vol.Optional("settings", default={}): OUTLET_ENV_SETTINGS})
AI_DAYS_SCHEMA = vol.Schema({vol.Optional("days"): vol.Coerce(float)})
AI_PROFILE_SCHEMA = vol.Schema({vol.Optional("name"): cv.string,
                                vol.Optional("id"): vol.Coerce(int),
                                vol.Optional("panel"): cv.string,
                                vol.Optional("replace"): cv.boolean})
TL_ID_SCHEMA = vol.Schema({vol.Optional("tl_id"): cv.string})
TL_START_SCHEMA = vol.Schema({vol.Optional("tl_id"): cv.string,
                              vol.Optional("interval"): vol.Coerce(int)})
TL_INTERVAL_SCHEMA = vol.Schema({vol.Optional("tl_id"): cv.string,
                                 vol.Required("interval"): vol.Coerce(int)})
TL_EXPORT_SCHEMA = vol.Schema({vol.Optional("tl_id"): cv.string,
                               vol.Optional("session"): cv.string,
                               vol.Optional("fps"): vol.Coerce(int),
                               vol.Optional("name"): cv.string})
TL_REMOVE_SCHEMA = vol.Schema({vol.Required("tl_id"): cv.string,
                               vol.Optional("delete_images"): cv.boolean})
TL_CONFIGURE_SCHEMA = vol.Schema({
    vol.Optional("tl_id"): cv.string, vol.Optional("name"): cv.string,
    vol.Optional("label"): cv.string, vol.Optional("camera"): cv.string,
    vol.Optional("storage_dir"): cv.string, vol.Optional("interval"): vol.Coerce(int),
    vol.Optional("retention"): vol.Coerce(int), vol.Optional("enabled"): cv.boolean,
    vol.Optional("overlay"): cv.boolean, vol.Optional("overlay_burn"): cv.boolean,
    vol.Optional("overlay_panel"): cv.string,
    vol.Optional("overlay_fields"): vol.All(cv.ensure_list, [cv.string]),
    vol.Optional("overlay_color"): cv.string, vol.Optional("overlay_grouped"): cv.boolean,
    vol.Optional("overlay_pos"): dict, vol.Optional("overlay_orient"): cv.string,
    vol.Optional("overlay_labels"): cv.boolean, vol.Optional("overlay_font"): vol.Coerce(float),
    vol.Optional("align"): cv.boolean, vol.Optional("daily_at"): cv.string,
    vol.Optional("capture_window"): vol.In(TIMELAPSE_CAPTURE_WINDOWS),
})


# ── target resolution ──────────────────────────────────────────────────────


def loaded_runtime(hass: HomeAssistant, entry_id: str | None = None) -> SfRuntime | None:
    """The runtime of ``entry_id``, else of the (single) loaded entry."""
    entries = hass.config_entries.async_entries(DOMAIN)
    if entry_id:
        entries = sorted(entries, key=lambda e: e.entry_id != entry_id)
    for entry in entries:
        rt = getattr(entry, "runtime_data", None)
        if entry.state is ConfigEntryState.LOADED and rt is not None and not rt.stopped:
            return rt  # type: ignore[no-any-return]
    return None


def resolve(hass: HomeAssistant, call: ServiceCall, *, outlet: bool = False
            ) -> list[tuple[SfRuntime, str, int | None]]:
    """``entity_id`` -> (runtime, mac, outlet number). Outlet services accept the outlet
    switch itself (``ggs_{mac}_outlet_{n}``) or any of its sub-entities
    (``ggs_{mac}_outlet_{n}_*``)."""
    reg = er.async_get(hass)
    out: list[tuple[SfRuntime, str, int | None]] = []
    for eid in call.data.get("entity_id", []):
        ent = reg.async_get(eid)
        uid = ent.unique_id if ent is not None and ent.platform == DOMAIN else ""
        n: int | None = None
        if outlet:
            m = _OUTLET_UID.match(uid or "")
            if not m:
                _LOGGER.warning("%s: %s is not an outlet entity", call.service, eid)
                continue
            mac, n = m.group(1), int(m.group(2))
        elif uid and uid.startswith("ggs_"):
            mac = uid[4:].split("_", 1)[0]
        else:
            _LOGGER.warning("%s: %s is not a Spider Farmer entity", call.service, eid)
            continue
        rt = loaded_runtime(hass, ent.config_entry_id if ent else None)
        if rt is None:
            raise gate_error("proxy_not_running")
        out.append((rt, mac, n))
    return out


# ── device writes ─────────────────────────────────────────────────────────


async def _set_se_schedule(hass: HomeAssistant, call: ServiceCall) -> None:
    for rt, mac, _ in resolve(hass, call):
        await rt.gate.execute(WriteSeSchedule(mac, call.data.get("periods") or []))


async def _set_outlet_schedule(hass: HomeAssistant, call: ServiceCall) -> None:
    for rt, mac, n in resolve(hass, call, outlet=True):
        assert n is not None
        await rt.gate.execute(WriteOutletSchedule(mac, n, call.data.get("periods") or []))


async def _set_outlet_config(hass: HomeAssistant, call: ServiceCall) -> None:
    mode = str(call.data.get("mode") or "")
    for rt, mac, n in resolve(hass, call, outlet=True):
        assert n is not None
        await rt.gate.execute(WriteOutletConfig(mac, n, mode, call.data.get("config") or {}))


async def _set_alarm_settings(hass: HomeAssistant, call: ServiceCall) -> None:
    for rt, mac, _ in resolve(hass, call):
        await rt.gate.execute(WriteAlarmSettings(mac, call.data.get("settings") or {}))


async def _apply_bundle(hass: HomeAssistant, call: ServiceCall) -> None:
    module = str(call.data.get("module") or "")
    module = {"light_1": "light", "light_2": "light2"}.get(module, module)
    if module not in APPLY_MODULES:
        _LOGGER.warning("apply_bundle: unknown module %r", module)
        return
    payload = json.dumps(call.data.get("settings") or {})
    for rt, mac, _ in resolve(hass, call):
        await rt.gate.execute(Command(mac, module, "apply_bundle", payload))


async def _set_plan(hass: HomeAssistant, call: ServiceCall) -> None:
    enabled = bool(call.data.get("enabled", False))
    for rt, mac, _ in resolve(hass, call):
        await rt.gate.execute(WritePlan(mac, call.data.get("stages") or [], enabled))


async def _set_sensor_heating(hass: HomeAssistant, call: ServiceCall) -> None:
    on = bool(call.data.get("on"))
    for rt, mac, _ in resolve(hass, call):
        await rt.gate.execute(SetSensorHeating(mac, on),
                              disabled_key="control_disabled_cleaning")


async def _reboot_device(hass: HomeAssistant, call: ServiceCall) -> None:
    seen: set[str] = set()
    for rt, mac, _ in resolve(hass, call):
        if mac in seen:
            continue          # one reboot per controller
        seen.add(mac)
        await rt.gate.execute(RebootDevice(mac), disabled_key="control_disabled_reboot",
                              offline_key="device_offline_reboot")


# ── option writes ─────────────────────────────────────────────────────────


def _card_options(rt: SfRuntime, mac: str, values: dict[str, Any]) -> dict[str, Any]:
    cards = {**(rt.options.current().get(CONF_CARD_OPTIONS) or {})}
    cards[mac] = {**(cards.get(mac) or {}), **values}
    return cards


async def _set_card_option(hass: HomeAssistant, call: ServiceCall) -> None:
    key = str(call.data.get("key") or "")
    if not key:
        return
    for rt, mac, _ in resolve(hass, call):
        rt.options.update({CONF_CARD_OPTIONS: _card_options(rt, mac, {key: call.data.get("value")})},
                          runtime=False, now=True)
        rt.adapter.notify_device(mac)


async def _set_strip_sensor(hass: HomeAssistant, call: ServiceCall) -> None:
    source = str(call.data.get("source") or "sf")
    temp_e = str(call.data.get("temp_entity") or "")
    humi_e = str(call.data.get("humi_entity") or "")
    for rt, mac, _ in resolve(hass, call):
        strip = {**(rt.options.current().get(CONF_STRIP_SENSORS) or {})}
        if source == "external" and (temp_e or humi_e):
            strip[mac] = {"source": "external", "temp": temp_e, "humi": humi_e}
        else:
            strip.pop(mac, None)
        ext = source == "external"
        rt.options.update({CONF_STRIP_SENSORS: strip, CONF_CARD_OPTIONS: _card_options(
            rt, mac, {"temp_source": source, "ext_temp": temp_e if ext else "",
                      "ext_humi": humi_e if ext else ""})}, runtime=False, now=True)
        rt.adapter.notify_device(mac)


async def _set_smart_control(hass: HomeAssistant, call: ServiceCall) -> None:
    enabled = bool(call.data.get("enabled"))
    for rt, mac, _ in resolve(hass, call):
        sc = {**(rt.options.current().get(CONF_SMART_CONTROL) or {})}
        merged = {**(sc.get(mac) or {}), **(call.data.get("settings") or {}), "enabled": enabled}
        sc[mac] = merged
        rt.options.update({CONF_SMART_CONTROL: sc, CONF_CARD_OPTIONS: _card_options(
            rt, mac, {"smart": json.dumps(merged)})}, runtime=False, now=True)
        rt.adapter.notify_device(mac)


async def _set_outlet_env(hass: HomeAssistant, call: ServiceCall) -> None:
    enabled = bool(call.data.get("enabled"))
    mode = str(call.data.get("mode") or "Temperature")
    direction = str(call.data.get("direction") or "Cooling")
    for rt, mac, n in resolve(hass, call, outlet=True):
        oe = {**(rt.options.current().get(CONF_OUTLET_ENV) or {})}
        per = {**(oe.get(mac) or {})}
        key = str(n)
        if enabled:
            per[key] = {**(per.get(key) or {}), **(call.data.get("settings") or {}),
                        "enabled": True, "mode": mode, "dir": direction}
        else:
            per.pop(key, None)
            assert n is not None
            rt.outlet_env.release(mac, n)
        if per:
            oe[mac] = per
        else:
            oe.pop(mac, None)
        rt.options.update({CONF_OUTLET_ENV: oe}, runtime=False, now=True)


# ── optional features ─────────────────────────────────────────────────────


def _feature(hass: HomeAssistant, name: str) -> Any:
    rt = loaded_runtime(hass)
    feature = getattr(rt.features, name) if rt is not None else None
    if feature is None:
        raise gate_error("feature_unavailable", feature=name)
    return feature


async def _ai_learn(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "ai").async_learn(call.data.get("days"))


async def _ai_reseed(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "ai").async_reseed(call.data.get("days"))


async def _ai_save_profile(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "ai").async_save_profile(call.data.get("name"), call.data.get("panel"))


async def _ai_load_profile(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "ai").async_load_profile(
        call.data.get("name"), call.data.get("id"), call.data.get("panel"),
        bool(call.data.get("replace", False)))


async def _ai_delete_profile(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "ai").async_delete_profile(call.data.get("name"), call.data.get("id"))


async def _tl_start(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_start(call.data.get("tl_id"),
                                                  call.data.get("interval"))


async def _tl_stop(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_stop(call.data.get("tl_id"))


async def _tl_set_interval(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_set_interval(call.data.get("tl_id"),
                                                         int(call.data["interval"]))


async def _tl_export(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_export(
        call.data.get("tl_id"), call.data.get("session") or None, call.data.get("fps"),
        call.data.get("name") or None)


async def _tl_configure(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_configure(dict(call.data))


async def _tl_clear(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_clear(call.data.get("tl_id"))


async def _tl_remove(hass: HomeAssistant, call: ServiceCall) -> None:
    await _feature(hass, "timelapse").async_remove(call.data["tl_id"],
                                                   bool(call.data.get("delete_images")))


Handler = Callable[[HomeAssistant, ServiceCall], Awaitable[None]]

# name: (handler, schema, admin only) — admin flags.
SERVICES: dict[str, tuple[Handler, vol.Schema, bool]] = {
    "set_se_schedule": (_set_se_schedule, SCHEDULE_SCHEMA, False),
    "set_outlet_schedule": (_set_outlet_schedule, SCHEDULE_SCHEMA, False),
    "set_outlet_config": (_set_outlet_config, OUTLET_CONFIG_SCHEMA, False),
    "set_alarm_settings": (_set_alarm_settings, ALARM_SETTINGS_SCHEMA, False),
    "apply_bundle": (_apply_bundle, APPLY_BUNDLE_SCHEMA, False),
    "set_card_option": (_set_card_option, CARD_OPTION_SCHEMA, False),
    "reboot_device": (_reboot_device, REBOOT_SCHEMA, False),
    "set_plan": (_set_plan, SET_PLAN_SCHEMA, False),
    "set_sensor_heating": (_set_sensor_heating, SENSOR_HEATING_SCHEMA, False),
    "set_strip_sensor": (_set_strip_sensor, STRIP_SENSOR_SCHEMA, False),
    "set_smart_control": (_set_smart_control, SMART_CONTROL_SCHEMA, False),
    "set_outlet_env": (_set_outlet_env, OUTLET_ENV_SCHEMA, False),
    "ai_learn": (_ai_learn, AI_DAYS_SCHEMA, False),
    "ai_reseed": (_ai_reseed, AI_DAYS_SCHEMA, False),
    "ai_save_profile": (_ai_save_profile, AI_PROFILE_SCHEMA, False),
    "ai_load_profile": (_ai_load_profile, AI_PROFILE_SCHEMA, False),
    "ai_delete_profile": (_ai_delete_profile, AI_PROFILE_SCHEMA, False),
    "timelapse_start": (_tl_start, TL_START_SCHEMA, False),
    "timelapse_stop": (_tl_stop, TL_ID_SCHEMA, False),
    "timelapse_set_interval": (_tl_set_interval, TL_INTERVAL_SCHEMA, False),
    "timelapse_export": (_tl_export, TL_EXPORT_SCHEMA, False),
    "timelapse_configure": (_tl_configure, TL_CONFIGURE_SCHEMA, True),
    "timelapse_clear": (_tl_clear, TL_ID_SCHEMA, True),
    "timelapse_remove": (_tl_remove, TL_REMOVE_SCHEMA, True),
}


def async_register_services(hass: HomeAssistant) -> None:
    """Register every service once per HA process (from ``async_setup``)."""
    for name, (handler, schema, admin) in SERVICES.items():
        if hass.services.has_service(DOMAIN, name):
            continue

        async def _call(call: ServiceCall, _handler: Handler = handler) -> None:
            await _handler(hass, call)

        typed: Any = schema    # HA 2026.11 types schemas as probatio; voluptuous still works
        if admin:
            async_register_admin_service(hass, DOMAIN, name, _call, schema=typed)
        else:
            hass.services.async_register(DOMAIN, name, _call, schema=typed)
