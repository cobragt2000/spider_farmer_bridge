"""Setup-time cleanups of stored data, each with the original code version that introduced it.

All of them are idempotent and run before the runtime exists, in the original order. The config entry stays ``VERSION`` 1: the original code has
no ``async_migrate_entry`` and an entry migrated to a higher major version would not load there.
"""
from __future__ import annotations

import logging
import os
import re
from collections.abc import Callable
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.storage import Store

from ..const import (
    CONF_CARD_OPTIONS,
    CONF_COMPONENTS,
    CONF_DEVICE_SLOTS,
    CONF_DIAG_LOG,
    CONF_DIAG_PATH,
    CONF_DIAG_PER_BOOT,
    CONF_SOIL_SLOTS,
    CONF_TIMELAPSE_CAMERA,
    CONF_TIMELAPSE_DIR,
    CONF_TIMELAPSE_ENABLED,
    CONF_TIMELAPSE_INSTANCES,
    CONF_TIMELAPSE_INTERVAL,
    CONF_TIMELAPSE_OVERLAY,
    CONF_TIMELAPSE_OVERLAY_BURN,
    CONF_TIMELAPSE_OVERLAY_FIELDS,
    CONF_TIMELAPSE_OVERLAY_PANEL,
    CONF_TIMELAPSE_RETENTION,
    DEFAULT_DIAG_PATH,
    DEFAULT_TIMELAPSE_DIR,
    DEFAULT_TIMELAPSE_INTERVAL,
    DEFAULT_TIMELAPSE_OVERLAY_FIELDS,
    DEFAULT_TIMELAPSE_RETENTION,
    FLAG_NAMING_SCHEME,
    FLAG_SOIL_CAL_SLOTS,
    LEGACY_DIAG_PATHS,
    OBJECT_PREFIX,
    TIMELAPSE_STORE_PREFIX,
    TL_CAMERA,
    TL_DIR,
    TL_ENABLED,
    TL_INTERVAL,
    TL_NAME,
    TL_OVERLAY,
    TL_OVERLAY_BURN,
    TL_OVERLAY_FIELDS,
    TL_OVERLAY_PANEL,
    TL_RETENTION,
    slug_timelapse_id,
)
from . import naming
from .entities import device_mac
from .slots import reconcile_registry, two_phase_rename

_LOGGER = logging.getLogger(__name__)
_OLD_LABELS = {"Control Box": "cb", "Power Strip 5": "ps5", "Power Strip 10": "ps10"}
_TYPE_LABELS = {"ps5": "Power Strip AC5", "ps10": "Power Strip AC10", "cb": "Display Panel"}
_SESSION_DIR = re.compile(r"^\d{8}-\d{6}$")


def _set(hass: HomeAssistant, entry: ConfigEntry, **changes: Any) -> None:
    hass.config_entries.async_update_entry(entry, options={**entry.options, **changes})


def _remove_matching(hass: HomeAssistant, entry: ConfigEntry,
                     match: Callable[[er.RegistryEntry], bool]) -> int:
    reg = er.async_get(hass)
    removed = 0
    for e in list(er.async_entries_for_config_entry(reg, entry.entry_id)):
        if match(e):
            reg.async_remove(e.entity_id)
            removed += 1
    return removed


def diag_path(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.x: legacy diagnostic-log paths inside custom_components move to /config/sf/logs."""
    if entry.options.get(CONF_DIAG_PATH) in LEGACY_DIAG_PATHS:
        _set(hass, entry, **{CONF_DIAG_PATH: DEFAULT_DIAG_PATH})


def diag_toggle(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.90: ``diagnostic_log`` became ``diagnostic_log_per_boot``."""
    if CONF_DIAG_LOG in entry.options:
        opts = dict(entry.options)
        opts[CONF_DIAG_PER_BOOT] = bool(opts.pop(CONF_DIAG_LOG, False))
        hass.config_entries.async_update_entry(entry, options=opts)


def naming_scheme(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """cb/ps slots -> dp/ac and device labels."""
    if entry.options.get(FLAG_NAMING_SCHEME):
        return
    old = dict(entry.options.get(CONF_DEVICE_SLOTS, {}))
    new = {mac: naming.remap_legacy_slot(s) for mac, s in old.items()}
    dev_reg = dr.async_get(hass)
    for device in dr.async_entries_for_config_entry(dev_reg, entry.entry_id):
        dtype = _OLD_LABELS.get(device.model or "")
        mac = device_mac(device)
        if not dtype or not mac:
            continue
        model = _TYPE_LABELS[dtype]
        updates: dict[str, Any] = {"model": model}
        if not device.name_by_user:
            updates["name"] = f"SF {model} {mac[-4:].upper()}"
        dev_reg.async_update_device(device.id, **updates)
    _set(hass, entry, **{CONF_DEVICE_SLOTS: new, FLAG_NAMING_SCHEME: True})
    if new != old:
        reconcile_registry(hass, entry.entry_id, new,
                           dict(entry.options.get(CONF_SOIL_SLOTS, {})))


def soil_avg_ids(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Soil averages at their own device's slot id."""
    slots = dict(entry.options.get(CONF_DEVICE_SLOTS, {}))
    if not slots:
        return
    uid_re = re.compile(r"^ggs_([0-9a-f]+)_soil_avg_(temperature|moisture|ec)$")
    planned = []
    for e in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
        m = uid_re.match(e.unique_id or "")
        if m and (slot := slots.get(m.group(1))):
            want = f"sensor.{OBJECT_PREFIX}{slot}_soil_avg_{m.group(2)}"
            if e.entity_id != want:
                planned.append((e.entity_id, want))
    two_phase_rename(hass, planned, f"{OBJECT_PREFIX}soilavgtmp")


def soil_cal_phantoms(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.18.3: phantom ``*_cal_temperature`` sensors removed, real cal sensors re-homed."""
    slots = dict(entry.options.get(CONF_DEVICE_SLOTS, {}))
    soil = dict(entry.options.get(CONF_SOIL_SLOTS, {}))
    phantom = re.compile(r"^ggs_([0-9a-f]+)_soil_(.+)_cal_temperature$")
    cal = re.compile(r"^ggs_([0-9a-f]+)_soil_(.+)_cal_(moisture|ec)$")
    _remove_matching(hass, entry, lambda e: e.domain == "sensor"
                     and bool(phantom.match(e.unique_id or "")))
    planned = []
    for e in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
        m = cal.match(e.unique_id or "") if e.domain == "sensor" else None
        if m and (cb := slots.get(m.group(1))) and (ss := soil.get(m.group(2).lower())):
            want = f"sensor.{OBJECT_PREFIX}{cb}_{ss}_cal_{m.group(3)}"
            if e.entity_id != want:
                planned.append((e.entity_id, want))
    two_phase_rename(hass, planned, f"{OBJECT_PREFIX}calmigtmp")


def cal_to_editable(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.0: read-only calibration sensors replaced by number/select entities."""
    cal_re = re.compile(r"^ggs_[0-9a-f]+_(cal_air_temp|cal_air_humidity|cal_ppfd|cal_co2|"
                        r"soil_.+_cal_(temp|moisture|ec)|soil_.+_substrate)$")
    _remove_matching(hass, entry, lambda e: e.domain == "sensor"
                     and bool(cal_re.match(e.unique_id or "")))


def display_off_number(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.416: Display Off is a number again; drop the select-domain ghost."""
    uid_re = re.compile(r"^ggs_[0-9a-f]+_display_off$")
    _remove_matching(hass, entry, lambda e: e.domain != "number"
                     and bool(uid_re.match(e.unique_id or "")))


def remove_oplog(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.392: the Operations sensor is no longer created."""
    uid_re = re.compile(r"^ggs_[0-9a-f]+_oplog$")
    _remove_matching(hass, entry, lambda e: e.domain == "sensor"
                     and bool(uid_re.match(e.unique_id or "")))


def remove_dehumidifier_gear(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.419: the Dehumidifier Gear select duplicated Dehumidifier Level."""
    uid_re = re.compile(r"^ggs_[0-9a-f]+_dehumidifier_gear$")
    _remove_matching(hass, entry, lambda e: e.domain == "select"
                     and bool(uid_re.match(e.unique_id or "")))


def soil_cal_slots(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.103: one reconcile for soil calibration ids stranded by a dp swap."""
    if entry.options.get(FLAG_SOIL_CAL_SLOTS):
        return
    slots = dict(entry.options.get(CONF_DEVICE_SLOTS, {}))
    if slots:
        try:
            reconcile_registry(hass, entry.entry_id, slots,
                               dict(entry.options.get(CONF_SOIL_SLOTS, {})))
        except Exception:  # never block setup on a repair pass
            _LOGGER.exception("soil-cal slot reconcile failed (continuing)")
    _set(hass, entry, **{FLAG_SOIL_CAL_SLOTS: True})


def seed_components(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.88: a card-side "Hide Light 2" becomes the accessory decision."""
    comps = {m: dict(v) for m, v in entry.options.get(CONF_COMPONENTS, {}).items()}
    before = {m: dict(v) for m, v in comps.items()}
    for mac, opt in entry.options.get(CONF_CARD_OPTIONS, {}).items():
        if "hide_light2" in (opt or {}):
            hidden = str(opt["hide_light2"]) in ("1", "true", "True", "on")
            comps.setdefault(mac, {})["light2"] = not hidden
    if comps != before:
        _set(hass, entry, **{CONF_COMPONENTS: comps})


def remove_ai_confidence(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.20.1: no AI Confidence sensor while adaptive climate is off."""
    uid_re = re.compile(r"^ggs_[0-9a-f]+_ai_confidence$")
    _remove_matching(hass, entry, lambda e: e.domain == "sensor"
                     and bool(uid_re.match(e.unique_id or "")))


def remove_apply_entities(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """pre-3.19.40 ``ggs_*_apply`` write channels."""
    _remove_matching(hass, entry, lambda e: (e.unique_id or "").startswith("ggs_")
                     and (e.unique_id or "").endswith("_apply"))


async def timelapse_options(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.362: the single time-lapse options become one instance."""
    opts = dict(entry.options)
    if CONF_TIMELAPSE_INSTANCES in opts:
        return
    merged = {**entry.data, **opts}
    cam = merged.get(CONF_TIMELAPSE_CAMERA)
    if not (cam or merged.get(CONF_TIMELAPSE_DIR) or merged.get(CONF_TIMELAPSE_ENABLED)):
        _set(hass, entry, **{CONF_TIMELAPSE_INSTANCES: {}})
        return
    tl_id = slug_timelapse_id(cam or "timelapse")
    name = ""
    if cam:
        st = hass.states.get(cam)
        name = (st.attributes.get("friendly_name") if st else "") or cam.split(".")[-1]
    inst = {
        TL_NAME: name or tl_id, TL_CAMERA: cam or "",
        TL_DIR: merged.get(CONF_TIMELAPSE_DIR) or DEFAULT_TIMELAPSE_DIR,
        TL_INTERVAL: int(merged.get(CONF_TIMELAPSE_INTERVAL, DEFAULT_TIMELAPSE_INTERVAL)),
        TL_RETENTION: int(merged.get(CONF_TIMELAPSE_RETENTION, DEFAULT_TIMELAPSE_RETENTION)),
        TL_ENABLED: bool(merged.get(CONF_TIMELAPSE_ENABLED, False)),
        TL_OVERLAY: bool(merged.get(CONF_TIMELAPSE_OVERLAY, False)),
        TL_OVERLAY_BURN: bool(merged.get(CONF_TIMELAPSE_OVERLAY_BURN, False)),
        TL_OVERLAY_PANEL: merged.get(CONF_TIMELAPSE_OVERLAY_PANEL, "") or "",
        TL_OVERLAY_FIELDS: list(merged.get(CONF_TIMELAPSE_OVERLAY_FIELDS,
                                           DEFAULT_TIMELAPSE_OVERLAY_FIELDS)),
    }
    _set(hass, entry, **{CONF_TIMELAPSE_INSTANCES: {tl_id: inst}})
    try:
        data = await Store[Any](hass, 1, f"{TIMELAPSE_STORE_PREFIX}{entry.entry_id}").async_load()
        if data:
            await Store[Any](hass, 1, f"{TIMELAPSE_STORE_PREFIX}{entry.entry_id}_{tl_id}"
                             ).async_save(data)
    except Exception:  # resume is best effort
        _LOGGER.debug("legacy time-lapse store not copied", exc_info=True)


def _has_sessions(root: str) -> bool:
    try:
        return any(_SESSION_DIR.match(n) and os.path.isdir(os.path.join(root, n))
                   for n in os.listdir(root))
    except OSError:
        return False


async def timelapse_dirs(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """3.19.365: an empty instance leaves the shared root for its own folder."""
    insts = dict(entry.options.get(CONF_TIMELAPSE_INSTANCES) or {})
    shared = DEFAULT_TIMELAPSE_DIR.rstrip("/")
    changed = False
    for tl_id, inst in list(insts.items()):
        if str(inst.get(TL_DIR) or "").replace("\\", "/").rstrip("/") != shared:
            continue
        if await hass.async_add_executor_job(_has_sessions, DEFAULT_TIMELAPSE_DIR):
            continue
        insts[tl_id] = {**inst, TL_DIR: f"{DEFAULT_TIMELAPSE_DIR}/{tl_id}"}
        changed = True
    if changed:
        _set(hass, entry, **{CONF_TIMELAPSE_INSTANCES: insts})


# (original version, cleanup) in the order setup runs them.
MIGRATIONS: tuple[tuple[str, Callable[[HomeAssistant, ConfigEntry], None]], ...] = (
    ("3.19.x", diag_path), ("3.19.90", diag_toggle), ("3.1.x", naming_scheme),
    ("3.11.x", soil_avg_ids), ("3.18.3", soil_cal_phantoms), ("3.19.0", cal_to_editable),
    ("3.19.416", display_off_number), ("3.19.392", remove_oplog),
    ("3.19.419", remove_dehumidifier_gear), ("3.19.103", soil_cal_slots),
    ("3.19.88", seed_components),
)


async def async_run(hass: HomeAssistant, entry: ConfigEntry, ai_enabled: bool) -> None:
    for version, fn in MIGRATIONS:
        try:
            fn(hass, entry)
        except Exception:  # a cleanup must never block setup
            _LOGGER.exception("migration %s (%s) failed", fn.__name__, version)
    if not ai_enabled:
        remove_ai_confidence(hass, entry)
    await timelapse_options(hass, entry)
    await timelapse_dirs(hass, entry)
    remove_apply_entities(hass, entry)
