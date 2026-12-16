"""Cloud firmware-update polling (dua/getDeviceUpInfo).

Active only while a Spider Farmer account is signed in (CONF_CLOUD_TOKEN in the entry options).
It periodically asks the cloud whether newer firmware is offered for each known controller and
exposes the answer to the update entities. Report only: the integration never downloads or flashes
firmware (the vendor app does that).
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_time_interval

from ..const import CONF_CLOUD_TOKEN
from ..sfcloud.exceptions import ApiError, AuthError, CannotConnect
from ..sfcloud.models import FirmwareUpdate
from ..sfcloud.rest import SpiderFarmerApi

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

POLL_INTERVAL = timedelta(hours=12)


class _Missing:
    """Sentinel: this device has not been checked against the cloud yet."""


MISSING = _Missing()


class CloudFirmware:
    """Latest firmware offer per device MAC, refreshed from the cloud."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self._data: dict[str, FirmwareUpdate | None] = {}
        self._subs: set[Callable[[], None]] = set()
        self._unsub_timer: Callable[[], None] | None = None
        self._auth_failed = False
        self._refreshing = False
        self._again = False

    def result(self, mac: str) -> FirmwareUpdate | None | _Missing:
        return self._data.get(mac, MISSING)

    @property
    def configured(self) -> bool:
        return bool(self.rt.options.current().get(CONF_CLOUD_TOKEN))

    def subscribe(self, cb: Callable[[], None]) -> Callable[[], None]:
        self._subs.add(cb)

        def _unsub() -> None:
            self._subs.discard(cb)

        return _unsub

    @callback
    def _notify(self) -> None:
        for cb in list(self._subs):
            cb()

    @callback
    def start(self) -> None:
        if self._unsub_timer is None:
            self._unsub_timer = async_track_time_interval(
                self.hass, self._scheduled_refresh, POLL_INTERVAL)
        self._schedule_refresh("sf-cloud-fw-initial")

    def stop(self) -> None:
        if self._unsub_timer is not None:
            self._unsub_timer()
            self._unsub_timer = None

    @callback
    def account_changed(self) -> None:
        self._auth_failed = False
        if self.configured:
            self._schedule_refresh("sf-cloud-fw-login")
        elif self._data:
            self._data.clear()
            self._notify()

    @callback
    def _schedule_refresh(self, name: str) -> None:
        self.rt.entry.async_create_background_task(self.hass, self.async_refresh(), name)

    async def _scheduled_refresh(self, _now: Any) -> None:
        await self.async_refresh()

    async def async_refresh(self) -> None:
        if not self.configured or self._auth_failed:
            return
        if self._refreshing:
            self._again = True
            return
        self._refreshing = True
        try:
            while True:
                self._again = False
                await self._do_refresh()
                if not self._again:
                    break
        finally:
            self._refreshing = False

    async def _do_refresh(self) -> None:
        opts = self.rt.options.current()
        token = str(opts.get(CONF_CLOUD_TOKEN) or "")
        macs = self.rt.entities.registry_macs()
        if not token or not macs:
            return
        tz = str(self.hass.config.time_zone or "UTC")
        api = SpiderFarmerApi(async_get_clientsession(self.hass), token=token, timezone=tz)
        changed = False
        for mac in sorted(macs):
            try:
                info = await api.get_device_upgrade_info(mac.upper())
            except AuthError:
                self._auth_failed = True
                _LOGGER.warning(
                    "Spider Farmer cloud session is no longer valid; sign in again under "
                    "the integration options to resume firmware checks")
                break
            except (ApiError, CannotConnect) as err:
                _LOGGER.debug("firmware check failed for %s: %s", mac, err)
                continue
            prev = self._data.get(mac, MISSING)
            self._data[mac] = info
            if prev is MISSING or prev != info:
                changed = True
        if changed:
            self._notify()
