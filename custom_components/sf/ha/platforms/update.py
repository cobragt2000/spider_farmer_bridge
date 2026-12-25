"""The firmware update entity.

Installed version comes from the controller itself (fw_version from getSysSta);
the latest version comes from the Spider Farmer cloud and is known only while an account
is signed in (see ha/cloud.py). Report only — flashing is left to the vendor app, so
no INSTALL feature is offered. HA therefore leaves the entity off its Settings page; a Repairs
notice (ha/firmware_notice.py) shows an available update there instead.
"""
from __future__ import annotations

from typing import Any

from homeassistant.components.update import (
    UpdateDeviceClass,
    UpdateEntity,
    UpdateEntityFeature,
)
from homeassistant.const import STATE_OFF, STATE_ON
from homeassistant.core import State, callback
from homeassistant.helpers import entity_registry as er

from .. import firmware_notice
from ..cloud import MISSING
from ..entity import SfEntity


class SfFirmwareUpdate(SfEntity, UpdateEntity):
    """Cloud-reported controller firmware status (report only)."""

    _attr_supported_features = UpdateEntityFeature(0)
    _attr_device_class = UpdateDeviceClass.FIRMWARE

    def __init__(self, rt: Any, d: Any) -> None:
        super().__init__(rt, d)
        self._attr_installed_version: str | None = None
        self._attr_latest_version: str | None = None
        self._attr_release_summary: str | None = None

    @property
    def state_keys(self) -> tuple[str, ...]:
        return ("fw_version",)

    @callback
    def _handle(self, key: str, value: str) -> None:
        if key == "fw_version":
            self._attr_installed_version = (value or "").strip() or None
            self._apply_latest()

    @callback
    def _restore(self, last: State) -> None:
        # installed_version is read live from the device; nothing to restore.
        return

    def _apply_latest(self) -> None:
        result = self.rt.cloud_fw.result(self.d.mac)
        if result is MISSING:
            self._attr_latest_version = None            # not checked (no account)
            self._attr_release_summary = None
        elif result is None:
            self._attr_latest_version = self._attr_installed_version   # up to date
            self._attr_release_summary = None
        else:
            self._attr_latest_version = result.version or None
            summary = (result.info or "").strip()
            self._attr_release_summary = summary[:255] or None

    @callback
    def _async_write_ha_state(self) -> None:
        """Every state write, HA's own "Skip" included, also brings the Settings notice in line."""
        super()._async_write_ha_state()
        self._sync_notice()

    def _sync_notice(self) -> None:
        installed, latest = self._attr_installed_version, self._attr_latest_version
        if self.state == STATE_ON and installed and latest:
            dev = self.device_entry
            name = (dev.name_by_user or dev.name) if dev is not None else None
            firmware_notice.show(self.hass, self.d.mac, name or self.d.device.name,
                                 installed, latest)
        elif self.state == STATE_OFF or not self.rt.cloud_fw.configured:
            firmware_notice.clear(self.hass, self.d.mac)
        # Otherwise not known yet (just started): an existing notice is left as it is.

    async def async_will_remove_from_hass(self) -> None:
        await super().async_will_remove_from_hass()
        reg = er.async_get(self.hass).async_get(self.entity_id)
        if reg is None or reg.disabled_by or self.rt.entry.disabled_by:
            firmware_notice.clear(self.hass, self.d.mac)    # a plain reload keeps it

    @callback
    def _cloud_changed(self) -> None:
        self._apply_latest()
        if self.hass is not None:
            self.async_write_ha_state()

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self._apply_latest()
        self.async_on_remove(self.rt.cloud_fw.subscribe(self._cloud_changed))
        cloud = self.rt.cloud_fw
        if cloud.configured and cloud.result(self.d.mac) is MISSING:
            self.rt.entry.async_create_background_task(
                self.hass, cloud.async_refresh(), "sf-cloud-fw-entity")
        self.async_write_ha_state()


def make_update(rt: Any, d: Any) -> SfFirmwareUpdate:
    return SfFirmwareUpdate(rt, d)
