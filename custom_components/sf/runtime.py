"""Everything one config entry owns, kept in ``entry.runtime_data``.

The original code spread this over ``hass.data[DOMAIN][entry_id]`` (bus, proxy, server, tasks), a 45-dict
``SfBus`` and module globals (``tempunits._UNIT``, the ``DIAG`` singleton). Here one object holds
the hub, the transport and the HA-side managers, starts them in order and stops all of them on
unload, so nothing survives a reload.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    CONF_AI_LEARN,
    CONF_AI_PANELS,
    CONF_AI_RETENTION_DAYS,
    CONF_AI_STORE,
    CONF_AI_ZONES,
    CONF_ALLOW_CONTROL,
    CONF_BLOCK_CLOUD,
    CONF_COMPONENTS,
    CONF_KEEP_OFFLINE,
    CONF_OFFLINE_TIMEOUT,
    DEFAULT_AI_LEARN,
    DEFAULT_AI_RETENTION_DAYS,
    DEFAULT_AI_STORE,
    DEFAULT_OFFLINE_TIMEOUT,
)
from .core.api import HubSettings, TempUnit
from .features.mirror import ExternalMirror
from .features.outlet_env import OutletEnv
from .features.plan import PlanProjection
from .features.smart_control.loop import ControlLoop
from .ha.adapter import SfAdapter
from .ha.bluetooth import BluetoothBackup
from .ha.cloud import CloudFirmware
from .ha.descriptions import TOGGLEABLE_BLOCKS
from .ha.diag import DiagLog
from .ha.discovery import Discovery
from .ha.entities import EntityManager
from .ha.events import LogEvents
from .ha.gate import CommandGate
from .ha.options import OptionsWriter, effective
from .ha.outlets import OutletManager
from .ha.slots import SlotManager
from .ha.soil import SoilManager

if TYPE_CHECKING:
    from .core.hub import Hub
    from .core.transport.server import TransportServer
    from .features import AiFeature, TimelapseFeature

_LOGGER = logging.getLogger(__name__)

type SfConfigEntry = ConfigEntry[SfRuntime]


@dataclass
class Features:
    timelapse: TimelapseFeature | None = None
    ai: AiFeature | None = None


class SfRuntime:
    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, version: str) -> None:
        self.hass = hass
        self.entry = entry
        self.version = version
        cfg = effective(entry)
        self.setup_config = cfg
        self.unit = TempUnit.parse(getattr(hass.config.units, "temperature_unit", "°F"))
        self.allow_control = bool(cfg.get(CONF_ALLOW_CONTROL, False))
        self.keep_offline = bool(cfg.get(CONF_KEEP_OFFLINE, True))
        self.ai_enabled = self.ai_settings(cfg)[0]
        self.stopped = False
        self.hub: Hub | None = None
        self.transport: TransportServer | None = None
        self.features = Features()
        self.options = OptionsWriter(hass, entry)
        self.diag = DiagLog(hass, version)
        self.adapter = SfAdapter(hass, self)
        self.entities = EntityManager(hass, self)
        self.slots = SlotManager(hass, self)
        self.discovery = Discovery(hass, self)
        self.outlets = OutletManager(hass, self)
        self.soil = SoilManager(hass, self)
        self.logs = LogEvents(hass, self)
        self.plan = PlanProjection(hass, self)
        self.mirror = ExternalMirror(hass, self)
        self.outlet_env = OutletEnv(hass, self)
        self.control = ControlLoop(hass, self)
        self.gate = CommandGate(self)
        self.cloud_fw = CloudFirmware(hass, self)
        self.bluetooth = BluetoothBackup(hass, self)

    @staticmethod
    def ai_settings(cfg: dict[str, Any]) -> tuple[bool, bool, float, list[Any]]:
        """(enabled, store, retention, zones) as setup uses them."""
        enabled = bool(cfg.get(CONF_AI_LEARN, DEFAULT_AI_LEARN))
        store = enabled and bool(cfg.get(CONF_AI_STORE, DEFAULT_AI_STORE))
        retention = (float(cfg.get(CONF_AI_RETENTION_DAYS, DEFAULT_AI_RETENTION_DAYS) or 0)
                     if store else 0.0)
        zones = list(cfg.get(CONF_AI_ZONES) or []) if enabled else []
        return enabled, store, retention, zones

    @staticmethod
    def ai_panels(cfg: dict[str, Any]) -> list[str]:
        """Allow-list of controller slots the AI captures/learns (contract:config:ai_panels).

        Empty = every qualifying controller (original behaviour). Only while AI is on. Kept
        separate from ``ai_settings`` so its 4-tuple shape (and the callers that unpack it) are
        unchanged; the options reload gate compares this alongside ``ai_settings``.
        """
        if not bool(cfg.get(CONF_AI_LEARN, DEFAULT_AI_LEARN)):
            return []
        return [str(s) for s in (cfg.get(CONF_AI_PANELS) or [])]

    def hub_settings(self, cfg: dict[str, Any]) -> HubSettings:
        return HubSettings(
            allow_control=bool(cfg.get(CONF_ALLOW_CONTROL, False)),
            block_cloud=bool(cfg.get(CONF_BLOCK_CLOUD, False)),
            offline_timeout=float(cfg.get(CONF_OFFLINE_TIMEOUT, DEFAULT_OFFLINE_TIMEOUT) or 0),
            temp_unit=self.unit)

    def apply_hub_settings(self, cfg: dict[str, Any]) -> None:
        """Control switch, offline timeout, cloud blocking applied live."""
        self.allow_control = bool(cfg.get(CONF_ALLOW_CONTROL, False))
        if self.hub is not None:
            self.hub.update_settings(self.hub_settings(cfg))

    def toggles(self, mac: str) -> dict[str, bool]:
        """Decided accessory toggles of one device."""
        comps = (self.options.current().get(CONF_COMPONENTS) or {}).get(mac) or {}
        return {b: bool(comps[b]) for b in TOGGLEABLE_BLOCKS if b in comps}

    async def async_stop(self) -> None:
        """Stop everything this entry started (original, without leaks)."""
        self.stopped = True
        self.cloud_fw.stop()
        self.control.stop()
        self.mirror.stop()
        self.adapter.stop()
        self.soil.stop()
        for feature in (self.features.timelapse, self.features.ai):
            if feature is not None:
                try:
                    await feature.async_unload()
                except Exception:
                    _LOGGER.exception("feature unload failed")
        await self.bluetooth.async_stop()
        if self.transport is not None:
            await self.transport.stop()
        if self.hub is not None:
            await self.hub.stop()
        self.options.flush()
        self.entities.stop()
