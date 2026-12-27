"""Spider Farmer Bridge: Home Assistant integration (domain ``sf``).

Thin entry points. ``async_setup`` registers the services, the time-lapse API and the card route
once per HA process; ``async_setup_entry`` runs the setup-time migrations, builds the
:class:`~.runtime.SfRuntime` in ``entry.runtime_data`` and starts the hub and the TLS listener
(``ConfigEntryNotReady`` when the port can not be bound, so HA retries; the original code returned
False and left its timers behind). Any other failure during setup also stops
everything started so far before it is re-raised.
"""
from __future__ import annotations

import glob
import logging
import os
import shutil
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EVENT_CORE_CONFIG_UPDATE, EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, Event, HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryNotReady
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .const import (
    CONF_LISTEN_PORT,
    CONF_OUTLET_ENV,
    CONF_PRESERVE_ON_REMOVE,
    CONF_SMART_CONTROL,
    CONF_STRIP_SENSORS,
    CONF_UPSTREAM_HOST,
    CONF_UPSTREAM_PORT,
    CONF_UPSTREAM_TLS_NAME,
    DEFAULT_LISTEN_PORT,
    DEFAULT_UPSTREAM_HOST,
    DEFAULT_UPSTREAM_PORT,
    DEFAULT_UPSTREAM_TLS_NAME,
    DOMAIN,
    PLATFORMS,
    STARTUP_GRACE_SEC,
)
from .core.api import TempUnit, TimeZoneSpec
from .core.devices import system
from .core.hub import Hub
from .core.transport import tls
from .core.transport.server import TransportConfig, TransportServer
from .features import async_load_feature
from .features.blueprints import install_bundled_blueprints
from .ha import (
    firmware_notice,
    frontend,
    migrations,
    preserve,
    services,
    signin_notice,
    timelapse_api,
)
from .ha.diag import DiagLinkHandler
from .ha.options import async_options_updated, effective
from .runtime import SfConfigEntry, SfRuntime
from .variant import INSTALL_BLUEPRINTS

_LOGGER = logging.getLogger(__name__)
_DIR = os.path.dirname(__file__)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

# Flat modules and the ``proxy/`` package the pre-4.x releases shipped at the integration root
# that the modular layout replaced. HACS updates in place and does not delete files that were
# dropped between versions, so a one-time sweep removes them here. The current code never imports
# any of them, and a fresh install has none of them (the sweep is then a no-op).
_LEGACY_FILES = (
    "ai_climate.py", "ai_history.py", "ai_learn.py", "ai_readiness.py", "ai_store.py",
    "ai_thermal.py", "blueprints_install.py", "bus.py", "cert_manager.py", "diag.py",
    "entity.py", "entity_defs.py", "frontend.py", "migrate.py", "preserve.py",
    "smart_control.py", "tempunits.py", "timelapse.py", "timelapse_http.py",
)
_LEGACY_DIRS = ("proxy",)


def _remove_legacy_files() -> list[str]:
    """Executor job: delete the pre-4.x releases files the modular layout replaced, plus their
    compiled caches. Best-effort — a leftover that cannot be removed never blocks setup."""
    removed: list[str] = []
    cache = os.path.join(_DIR, "__pycache__")
    for name in _LEGACY_FILES:
        try:
            path = os.path.join(_DIR, name)
            if os.path.isfile(path):
                os.remove(path)
                removed.append(name)
            for pyc in glob.glob(os.path.join(cache, f"{name[:-3]}.*.pyc")):
                os.remove(pyc)
        except OSError:
            _LOGGER.debug("could not remove legacy file %s", name, exc_info=True)
    for name in _LEGACY_DIRS:
        path = os.path.join(_DIR, name)
        if os.path.isdir(path):
            shutil.rmtree(path, ignore_errors=True)
            removed.append(f"{name}/")
    return removed


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    removed = await hass.async_add_executor_job(_remove_legacy_files)
    if removed:
        _LOGGER.info("Removed %d leftover file(s) from a pre-4.x layout: %s",
                     len(removed), ", ".join(removed))
    services.async_register_services(hass)
    timelapse_api.async_register(hass)
    if getattr(hass, "http", None) is not None:
        await frontend.async_register_static(hass)     # /sf_bridge_frontend, once per process
    return True


def _ssl_contexts() -> tuple[Any, Any]:
    """Executor job: the bundled device-facing chain and the cloud CA (invariant 1)."""
    server = tls.server_context(os.path.join(_DIR, "certs", "server.pem"),
                                os.path.join(_DIR, "certs", "server_key.pem"))
    upstream = tls.upstream_context(os.path.join(_DIR, "upstream_ca", "upstream_ca.pem"))
    return server, upstream


@callback
def _when_started(hass: HomeAssistant, entry: ConfigEntry, action: Any) -> None:
    """Run ``action`` once HA has started (now if it already has)."""
    if hass.state is CoreState.running:
        entry.async_create_background_task(hass, action(), "sf-started")
        return

    @callback
    def _started(_event: Event[Any]) -> None:
        entry.async_create_background_task(hass, action(), "sf-started")

    entry.async_on_unload(hass.bus.async_listen(EVENT_HOMEASSISTANT_STARTED, _started))


async def async_setup_entry(hass: HomeAssistant, entry: SfConfigEntry) -> bool:
    version = str((await async_get_integration(hass, DOMAIN)).version or "dev")
    await migrations.async_run(hass, entry, SfRuntime.ai_settings(effective(entry))[0])
    cfg = effective(entry)
    rt = SfRuntime(hass, entry, version)
    entry.runtime_data = rt
    await rt.diag.async_apply(cfg)
    if INSTALL_BLUEPRINTS:          # never in a variant (variant.py): it listens for sf_alarm
        notes = await hass.async_add_executor_job(install_bundled_blueprints, _DIR,
                                                  hass.config.config_dir)
        for note in notes:
            _LOGGER.info("Spider Farmer Bridge: blueprint %s", note)

    async def _timezone() -> TimeZoneSpec | None:
        name = str(hass.config.time_zone)
        return TimeZoneSpec(name, await hass.async_add_executor_job(system.posix_tz_string, name))

    hub = Hub(rt.adapter, rt.hub_settings(cfg), timezone=_timezone)
    rt.hub = hub
    server_ssl, upstream_ssl = await hass.async_add_executor_job(_ssl_contexts)
    links = DiagLinkHandler(hub, rt.diag)
    transport = TransportServer(links, transport_config(cfg),
                                server_ssl, upstream_ssl)
    hub.attach_transport(transport)
    await frontend.async_register_card(hass, version)
    # What exists before this setup creates anything: the preserve snapshot fills only entities
    # and devices created from here on.
    known = preserve.registry_keys(hass, entry.entry_id)
    try:
        # Mirror, smart control and env outlets are configured before the listener starts, so
        # the first device frames are decoded with them (original order).
        rt.mirror.apply(cfg.get(CONF_STRIP_SENSORS) or {})
        rt.control.apply_smart(cfg.get(CONF_SMART_CONTROL) or {})
        rt.outlet_env.apply(cfg.get(CONF_OUTLET_ENV) or {})
        try:
            await transport.start()
        except OSError as err:
            raise ConfigEntryNotReady(f"cannot bind port {transport_port(cfg)}: {err}") from err
        rt.transport = transport
        await _setup_after_bind(hass, entry, rt, version, known)
        await rt.bluetooth.async_start(links, cfg)
    except BaseException:
        # Stop everything started so far: the port, the hub, every timer and the diagnostic
        # log; otherwise each retry fails to bind.
        await _abort_setup(hass, rt)
        raise
    entry.async_on_unload(entry.add_update_listener(async_options_updated))

    @callback
    def _unit_changed(_event: Event) -> None:
        """Home Assistant was switched between °C and °F: the cards follow at once, so the number
        limits, targets and the conversion of commands must too."""
        if TempUnit.parse(hass.config.units.temperature_unit) is not rt.unit:
            hass.config_entries.async_schedule_reload(entry.entry_id)

    entry.async_on_unload(hass.bus.async_listen(EVENT_CORE_CONFIG_UPDATE, _unit_changed))
    return True


async def _abort_setup(hass: HomeAssistant, rt: SfRuntime) -> None:
    await rt.async_stop()
    await hass.async_add_executor_job(rt.diag.shutdown)


async def _setup_after_bind(hass: HomeAssistant, entry: SfConfigEntry, rt: SfRuntime,
                            version: str, known: tuple[set[str], set[str]]) -> None:
    assert rt.hub is not None
    await rt.hub.start()
    rt.features.timelapse = await async_load_feature(hass, rt, "timelapse")
    if rt.ai_enabled:
        rt.features.ai = await async_load_feature(hass, rt, "ai")

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    rt.entities.restore_registered()
    rt.cloud_fw.start()
    rt.adapter.start_grace(STARTUP_GRACE_SEC)

    async def _recheck_cards() -> None:
        await frontend.async_register_card(hass, version)
        if rt.features.timelapse is not None:
            await rt.features.timelapse.async_start_all()

    _when_started(hass, entry, _recheck_cards)
    snap = await hass.async_add_executor_job(preserve.load_snapshot,
                                             preserve.snapshot_path(hass))
    if snap:
        entry.async_on_unload(preserve.Preserver(hass, entry.entry_id, snap, known).start())


def transport_port(cfg: dict[str, Any]) -> int:
    return int(cfg.get(CONF_LISTEN_PORT, DEFAULT_LISTEN_PORT))


def transport_config(cfg: dict[str, Any]) -> TransportConfig:
    """Listener and cloud leg from the entry. ``upstream_tls_name`` (optional, empty = the host):
    the certificate name of an upstream reached by address, e.g. the original integration on
    127.0.0.1 presenting the cloud's certificate (docs/PARALLEL-TEST.md)."""
    tls_name = str(cfg.get(CONF_UPSTREAM_TLS_NAME, DEFAULT_UPSTREAM_TLS_NAME) or "").strip()
    return TransportConfig(listen_port=transport_port(cfg),
                           upstream_host=str(cfg.get(CONF_UPSTREAM_HOST, DEFAULT_UPSTREAM_HOST)),
                           upstream_port=int(cfg.get(CONF_UPSTREAM_PORT, DEFAULT_UPSTREAM_PORT)),
                           upstream_tls_name=tls_name or None)


async def async_unload_entry(hass: HomeAssistant, entry: SfConfigEntry) -> bool:
    rt = entry.runtime_data
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    await rt.async_stop()
    if effective(entry).get(CONF_PRESERVE_ON_REMOVE, True):
        data = preserve.build_snapshot(hass, entry.entry_id)
        await hass.async_add_executor_job(preserve.write_snapshot,
                                          preserve.snapshot_path(hass), data)
    await hass.async_add_executor_job(rt.diag.shutdown)
    return ok


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Keep or clean up customisations and recorder data."""
    firmware_notice.clear(hass)
    signin_notice.clear(hass)
    await preserve.async_handle_removal(hass, bool(effective(entry).get(CONF_PRESERVE_ON_REMOVE,
                                                                        True)))


async def async_remove_config_entry_device(hass: HomeAssistant, entry: SfConfigEntry,
                                           device_entry: dr.DeviceEntry) -> bool:
    """Allow deleting a device."""
    rt: SfRuntime | None = getattr(entry, "runtime_data", None)
    for domain, ident in device_entry.identifiers:
        if domain != DOMAIN or not ident.startswith("ggs_") or rt is None:
            continue
        mac = ident[4:].split("_", 1)[0]
        severed = rt.hub.close_session(mac) if rt.hub is not None else False
        if ident == f"ggs_{mac}":
            rt.bluetooth.forget(mac)
        rt.entities.forget_device(mac)
        if not severed:
            rt.entities.purge_device_options({mac})
    return True
