"""The form "add a device over Bluetooth", for Configure and for a discovered device."""
from __future__ import annotations

import asyncio
from typing import TYPE_CHECKING, Any

import voluptuous as vol
from homeassistant.config_entries import ConfigFlowResult
from homeassistant.helpers import selector

from ..core.bluetooth.setup import SetupError, valid_password, valid_ssid
from . import bluetooth
from .services import loaded_runtime

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntryBaseFlow
else:
    ConfigEntryBaseFlow = object


class BluetoothAddSteps(ConfigEntryBaseFlow):
    """Mixin for a config or options flow."""

    ble_only: str | None = None        # the one device a discovery is about
    _ble_task: asyncio.Task[bool | None] | None = None
    _ble_no_wifi = False
    _ble_error = ""
    _ble_ssid = ""

    async def async_step_bluetooth_add(self, user_input: dict[str, Any] | None = None
                                       ) -> ConfigFlowResult:
        """Give a device in reach its Wi-Fi, or use it over Bluetooth only."""
        rt = loaded_runtime(self.hass)
        if self._ble_task is None:
            if rt is None or not bluetooth.available(self.hass):
                return self.async_abort(reason="no_bluetooth")
            if self.ble_only and rt.bluetooth.on_wifi(self.ble_only):
                return self.async_abort(reason="bluetooth_added")
            reach = rt.bluetooth.reach()
            if not reach and not self.ble_only:
                return self.async_abort(reason="bluetooth_none_found")
            errors: dict[str, str] = {"base": self._ble_error} if self._ble_error else {}
            self._ble_error = ""
            if user_input is not None:
                mac = self.ble_only or user_input["device"]
                self._ble_no_wifi = no_wifi = bool(user_input.get("no_wifi"))
                self._ble_ssid = ssid = str(user_input.get("ssid") or "")
                password = str(user_input.get("password") or "")
                errors = {}
                if not no_wifi and not valid_ssid(ssid):
                    errors["ssid"] = "bad_ssid"
                if not no_wifi and not valid_password(password):
                    errors["password"] = "bad_password"  # noqa: S105 - a text key
                if mac not in reach:
                    errors["base"] = "ble_no_connection"
                if not errors:
                    self._ble_task = self.hass.async_create_task(
                        rt.bluetooth.add_bluetooth_only(reach[mac]) if no_wifi
                        else rt.bluetooth.add_to_wifi(reach[mac], ssid, password),
                        eager_start=False)
            if self._ble_task is None:
                return self._ble_form(rt, reach, errors, user_input or {})
        if not self._ble_task.done():
            return self.async_show_progress(step_id="bluetooth_add",
                                            progress_action="bluetooth_connecting"
                                            if self._ble_no_wifi else "bluetooth_joining",
                                            progress_task=self._ble_task)
        return self.async_show_progress_done(next_step_id="bluetooth_result")

    def _ble_form(self, rt: Any, reach: dict[str, bluetooth.Seen], errors: dict[str, str],
                  given: dict[str, Any]) -> ConfigFlowResult:
        fields: dict[Any, Any] = {}
        placeholders: dict[str, str] = {}
        if self.ble_only:
            placeholders = dict(self.context.get("title_placeholders") or {})
        else:
            options = [selector.SelectOptionDict(value=mac, label=self._ble_name(rt, seen))
                       for mac, seen in reach.items()]
            options.sort(key=lambda o: o["label"])
            fields[vol.Required("device", default=given.get("device", options[0]["value"]))] = (
                selector.SelectSelector(selector.SelectSelectorConfig(options=options)))
        # "new-password": with "off" Chrome fills in the login saved for this Home Assistant
        fields[vol.Optional("ssid", description={"suggested_value": self._ble_ssid})] = selector.TextSelector(
            selector.TextSelectorConfig(autocomplete="off"))
        fields[vol.Optional("password")] = selector.TextSelector(selector.TextSelectorConfig(
            type=selector.TextSelectorType.PASSWORD, autocomplete="new-password"))
        fields[vol.Required("no_wifi", default=self._ble_no_wifi)] = selector.BooleanSelector()
        return self.async_show_form(step_id="bluetooth_add", data_schema=vol.Schema(fields),
                                    errors=errors, description_placeholders=placeholders)

    @staticmethod
    def _ble_name(rt: Any, seen: bluetooth.Seen) -> str:
        """The name it has in Home Assistant, also while it is offline."""
        mac = seen.advert.mac
        device = rt.entities.dev_by_ident(f"ggs_{mac}")
        name = (device.name_by_user or device.name) if device is not None else None
        return name or bluetooth.controller_name(mac, seen.advert.product)

    async def async_step_bluetooth_result(self, user_input: dict[str, Any] | None = None
                                          ) -> ConfigFlowResult:
        task, self._ble_task = self._ble_task, None
        assert task is not None
        try:
            on_bridge = await task
        except SetupError as err:
            self._ble_error = f"ble_{err.reason}"
            return await self.async_step_bluetooth_add()
        if self._ble_no_wifi:
            return self.async_abort(reason="bluetooth_only_added")
        return self.async_abort(reason="bluetooth_added" if on_bridge else "bluetooth_joined")
