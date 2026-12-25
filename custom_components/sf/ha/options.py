"""Writes to ``entry.options`` and the options update listener.

The schema of ``entry.options`` is the original (contract), but the original code wrote it for every
runtime change (slot assignment, soil types, outlet-env adoption, card autosaves) and the update
listener then re-applied everything: control loops, mirrors, sessions.

- :class:`OptionsWriter` batches runtime writes into one ``async_update_entry`` per event-loop
  turn. Runtime writes are remembered as *seen*, so the listener does not re-apply them.
- :func:`async_options_updated` applies only the sections that changed; settings that decide what
  setup builds (port, upstream, adaptive climate) schedule a reload.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from .cloud_names import apply_cloud_outlet_names

from ..const import (
    CONF_ALLOW_CONTROL,
    CONF_BLOCK_CLOUD,
    CONF_BLUETOOTH,
    CONF_CLOUD_OUTLET_NAMES,
    CONF_CLOUD_TOKEN,
    CONF_CARD_OPTIONS,
    CONF_DIAG_DAYS,
    CONF_DIAG_PATH,
    CONF_DIAG_PER_BOOT,
    CONF_KEEP_OFFLINE,
    CONF_OFFLINE_TIMEOUT,
    CONF_OUTLET_ENV,
    CONF_SMART_CONTROL,
    CONF_STRIP_SENSORS,
    CONF_TIMELAPSE_INSTANCES,
    RELOAD_KEYS,
)

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
_DIAG_KEYS = (CONF_DIAG_PER_BOOT, CONF_DIAG_PATH, CONF_DIAG_DAYS)


class OptionsWriter:
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self._pending: dict[str, Any] = {}
        self._handle: asyncio.Handle | None = None
        self.seen: dict[str, Any] = dict(entry.options)

    def current(self) -> dict[str, Any]:
        """The options including writes not flushed yet."""
        return {**self.entry.options, **self._pending}

    def update(self, changes: Mapping[str, Any], *, runtime: bool = True,
               now: bool = False) -> None:
        """Merge ``changes``. ``runtime=False`` (services, flows): the listener applies them."""
        self._pending.update(changes)
        if not runtime:
            for key in changes:
                self.seen.pop(key, None)
                self.seen[key] = _Unseen
        if now:
            self.flush()
        elif self._handle is None:
            self._handle = self.hass.loop.call_soon(self.flush)

    @callback
    def flush(self) -> None:
        if self._handle is not None:
            self._handle.cancel()
            self._handle = None
        if not self._pending:
            return
        pending, self._pending = self._pending, {}
        new = {**self.entry.options, **pending}
        for key, value in pending.items():
            if self.seen.get(key) is not _Unseen:
                self.seen[key] = value
        if new != dict(self.entry.options):
            self.hass.config_entries.async_update_entry(self.entry, options=new)


class _UnseenType:
    pass


_Unseen = _UnseenType()


def effective(entry: ConfigEntry) -> dict[str, Any]:
    """``{**data, **options}``."""
    return {**entry.data, **entry.options}


async def async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Apply changed settings live, but only what changed."""
    rt: SfRuntime | None = getattr(entry, "runtime_data", None)
    if rt is None or rt.stopped:
        return
    new = dict(entry.options)
    seen = rt.options.seen
    changed = {k for k in set(new) | set(seen)
               if k not in seen or k not in new or new[k] != seen[k]}
    rt.options.seen = dict(new)
    cfg = effective(entry)
    if any(cfg.get(k) != rt.setup_config.get(k) for k in RELOAD_KEYS) or (
            rt.ai_settings(cfg) != rt.ai_settings(rt.setup_config)) or (
            rt.ai_panels(cfg) != rt.ai_panels(rt.setup_config)):
        hass.config_entries.async_schedule_reload(entry.entry_id)
        return
    if not changed:
        return
    if changed & set(_DIAG_KEYS):
        await rt.diag.async_apply(cfg)
    if changed & {CONF_ALLOW_CONTROL, CONF_BLOCK_CLOUD, CONF_OFFLINE_TIMEOUT}:
        rt.apply_hub_settings(cfg)
    if CONF_BLUETOOTH in changed:
        await rt.bluetooth.async_apply(cfg)
    if CONF_KEEP_OFFLINE in changed:
        keep = bool(cfg.get(CONF_KEEP_OFFLINE, True))
        if keep != rt.keep_offline:
            rt.keep_offline = keep
            if not keep:
                rt.entities.prune_offline_devices()
    if CONF_STRIP_SENSORS in changed:
        rt.mirror.apply(cfg.get(CONF_STRIP_SENSORS) or {})
    if CONF_SMART_CONTROL in changed:
        rt.control.apply_smart(cfg.get(CONF_SMART_CONTROL) or {})
    if CONF_OUTLET_ENV in changed or CONF_STRIP_SENSORS in changed:
        rt.outlet_env.apply(cfg.get(CONF_OUTLET_ENV) or {})
    if CONF_CARD_OPTIONS in changed:
        rt.adapter.notify_all()
    if CONF_TIMELAPSE_INSTANCES in changed and rt.features.timelapse is not None:
        rt.features.timelapse.options_changed()
    if CONF_CLOUD_OUTLET_NAMES in changed:
        apply_cloud_outlet_names(hass, entry, new.get(CONF_CLOUD_OUTLET_NAMES) or {},
                                 previous=seen.get(CONF_CLOUD_OUTLET_NAMES) or {})
    if CONF_CLOUD_TOKEN in changed:
        rt.cloud_fw.account_changed()
        rt.discovery.sync_cloud_entities()
