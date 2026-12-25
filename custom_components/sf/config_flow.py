"""Config flow and options flow (same steps, fields, errors and aborts as the original code)."""
from __future__ import annotations

import re
import time
from typing import Any

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import callback
from homeassistant.data_entry_flow import section
from homeassistant.helpers import selector
from homeassistant.helpers.translation import async_get_translations
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .const import (
    AI_EXTERNAL_ROLES,
    CONF_AI_LEARN,
    CONF_AI_PANELS,
    CONF_AI_RETENTION_DAYS,
    CONF_AI_STORE,
    CONF_AI_ZONES,
    CONF_ALLOW_CONTROL,
    CONF_BLOCK_CLOUD,
    CONF_BLUETOOTH,
    CONF_CLOUD_DEVICES,
    CONF_CLOUD_EMAIL,
    CONF_CLOUD_MQTT_PWD,
    CONF_CLOUD_MQTT_USER,
    CONF_CLOUD_NICK,
    CONF_CLOUD_OUTLET_NAMES,
    CONF_CLOUD_TOKEN,
    CONF_CLOUD_USER_ID,
    CONF_DEVICE_SLOTS,
    CONF_DIAG_DAYS,
    CONF_DIAG_PATH,
    CONF_DIAG_PER_BOOT,
    CONF_KEEP_OFFLINE,
    CONF_LISTEN_PORT,
    CONF_OFFLINE_TIMEOUT,
    CONF_PRESERVE_ON_REMOVE,
    CONF_SOIL_SLOTS,
    CONF_SOIL_TYPES,
    CONF_UPSTREAM_HOST,
    CONF_UPSTREAM_PORT,
    CONF_UPSTREAM_TLS_NAME,
    DEFAULT_AI_LEARN,
    DEFAULT_AI_RETENTION_DAYS,
    DEFAULT_AI_STORE,
    DEFAULT_DIAG_DAYS,
    DEFAULT_DIAG_PATH,
    DEFAULT_LISTEN_PORT,
    DEFAULT_OFFLINE_TIMEOUT,
    DEFAULT_UPSTREAM_HOST,
    DEFAULT_UPSTREAM_PORT,
    DEFAULT_UPSTREAM_TLS_NAME,
    DOMAIN,
    TITLE,
)
from .ha import flow_helpers as fh
from .ha.bluetooth import available as bluetooth_available
from .ha.bluetooth import controller_name
from .ha.bluetooth_flow import BluetoothAddSteps
from .ha.countdown import countdown_image, seconds_left
from .ha.descriptions import COMPONENT_LABELS
from .ha.slots import reconcile_registry
from .variant import UPSTREAM_EDITABLE
from .core.api import canonical_mac
from .sfcloud.exceptions import ApiError, AuthError, CannotConnect
from .sfcloud.outlet_names import outlet_device_type, parse_outlet_names
from .sfcloud.rest import SpiderFarmerApi

_NEW_ZONE = "\u2795 Add a new zone"   # option value; the label is translated


def _readonly_text() -> Any:
    try:
        return selector.TextSelector(selector.TextSelectorConfig(read_only=True))  # type: ignore[typeddict-unknown-key]
    except (vol.Invalid, TypeError, ValueError):
        return str


def _readonly_port() -> Any:
    try:
        return selector.NumberSelector(selector.NumberSelectorConfig(  # type: ignore[typeddict-unknown-key]
            min=1, max=65535, mode=selector.NumberSelectorMode.BOX, read_only=True))
    except (vol.Invalid, TypeError, ValueError):
        return vol.All(int, vol.Range(min=1, max=65535))


def _upstream_fields(current: dict[str, Any]) -> dict[Any, Any]:
    """The cloud leg: read-only, editable with a TLS name in a variant (variant.py)."""
    host = vol.Required(CONF_UPSTREAM_HOST,
                        default=current.get(CONF_UPSTREAM_HOST, DEFAULT_UPSTREAM_HOST))
    port = vol.Required(CONF_UPSTREAM_PORT,
                        default=current.get(CONF_UPSTREAM_PORT, DEFAULT_UPSTREAM_PORT))
    if not UPSTREAM_EDITABLE:
        return {host: _readonly_text(), port: _readonly_port()}
    return {host: str, port: vol.All(int, vol.Range(min=1, max=65535)),
            vol.Optional(CONF_UPSTREAM_TLS_NAME, default=current.get(
                CONF_UPSTREAM_TLS_NAME, DEFAULT_UPSTREAM_TLS_NAME)): str}


def _base_schema(current: dict[str, Any], settings: bool = False) -> vol.Schema:
    """Fields shared by setup and the settings step, which has more of them."""
    fields: dict[Any, Any] = {
        vol.Required(CONF_LISTEN_PORT, default=current.get(CONF_LISTEN_PORT, DEFAULT_LISTEN_PORT)):
            vol.All(int, vol.Range(min=1, max=65535)),
        **_upstream_fields(current),
    }
    if settings:
        fields[vol.Required(CONF_BLUETOOTH, default=current.get(CONF_BLUETOOTH, False))] = bool
    fields[vol.Required(CONF_ALLOW_CONTROL, default=current.get(CONF_ALLOW_CONTROL, False))] = bool
    if settings:
        fields[vol.Required(CONF_AI_LEARN, default=bool(current.get(CONF_AI_LEARN,
                                                                   DEFAULT_AI_LEARN)))] = bool
        fields[vol.Required(CONF_AI_STORE, default=bool(current.get(CONF_AI_STORE,
                                                                   DEFAULT_AI_STORE)))] = bool
        fields[vol.Required(CONF_AI_RETENTION_DAYS, default=int(
            current.get(CONF_AI_RETENTION_DAYS, DEFAULT_AI_RETENTION_DAYS) or 0))] = \
            selector.NumberSelector(selector.NumberSelectorConfig(
                min=0, max=3650, step=1, unit_of_measurement="days",
                mode=selector.NumberSelectorMode.BOX))
    fields[vol.Required(CONF_KEEP_OFFLINE, default=current.get(CONF_KEEP_OFFLINE, True))] = bool
    return vol.Schema(fields)


class SfBridgeConfigFlow(BluetoothAddSteps, config_entries.ConfigFlow, domain=DOMAIN):
    """Single step; the certificates are bundled."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None
                              ) -> config_entries.ConfigFlowResult:
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title=TITLE, data=user_input)
        return self.async_show_form(step_id="user", data_schema=_base_schema({}),
                                    description_placeholders={"port": str(DEFAULT_LISTEN_PORT)})

    async def async_step_integration_discovery(self, info: dict[str, Any]
                                               ) -> config_entries.ConfigFlowResult:
        """A controller nearby that is not set up yet (ha/bluetooth.py): offer to give it its Wi-Fi.

        Ends without an entry of its own, the device joins the bridge's; "ignore" keeps one, which
        Home Assistant uses to not offer the device again.
        """
        mac = str(info["mac"])
        await self.async_set_unique_id(mac)
        self._abort_if_unique_id_configured()
        self.ble_only = mac
        name = controller_name(mac, int(info["product"]))
        self.context["title_placeholders"] = {"name": name}
        return await self.async_step_bluetooth_add()

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> SfBridgeOptionsFlow:
        return SfBridgeOptionsFlow(config_entry)


_CLOUD_KEYS = (CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, CONF_CLOUD_MQTT_USER,
               CONF_CLOUD_MQTT_PWD, CONF_CLOUD_NICK, CONF_CLOUD_EMAIL, CONF_CLOUD_DEVICES,
               CONF_CLOUD_OUTLET_NAMES)


class SfBridgeOptionsFlow(BluetoothAddSteps, config_entries.OptionsFlow):
    def __init__(self, config_entry: ConfigEntry) -> None:
        self._entry = config_entry
        self._zone_edit_id: str | None = None
        self._zone_pending: dict[str, Any] | None = None
        self._account_email: str | None = None
        self._code_sent_at: float | None = None
        self._account_password: str | None = None

    async def _texts(self, category: str, prefix: str, english: dict[str, str]
                     ) -> dict[str, str]:
        """Labels in HA's language with English fallback."""
        try:
            tr = await async_get_translations(self.hass, self.hass.config.language, category,
                                              {DOMAIN})
        except Exception:  # pragma: no cover
            tr = {}
        return {k: tr.get(f"component.{DOMAIN}.{prefix}.{k}") or v for k, v in english.items()}

    def _done(self) -> config_entries.ConfigFlowResult:
        return self.async_create_entry(title="", data=dict(self._entry.options or {}))

    def _update(self, **changes: Any) -> None:
        self.hass.config_entries.async_update_entry(
            self._entry, options={**(self._entry.options or {}), **changes})

    async def async_step_init(self, user_input: dict[str, Any] | None = None
                              ) -> config_entries.ConfigFlowResult:
        # Labels passed inline (translated, English fallback): immune to HA's translation cache,
        # which reloads custom-integration strings only at startup.
        return self.async_show_menu(step_id="init", menu_options=await self._texts(
            "options", "options.step.init.menu_options", {
                "settings": "Settings (ports, control, diagnostic log)",
                "account": "Spider Farmer account (sign in, create, change/reset password)",
                "mappings": "Device mappings (logical slots for entity IDs)",
                "components": "Device accessories (Light 2 / Fan per device)",
                "ai_zones": "Adaptive climate zones (group controllers for one grow)",
                "ai_panels": "Adaptive climate panels (choose which controllers the AI learns)",
                "migrate": "Migrate device (replace hardware, keep history)",
                "replace_soil": "Replace soil probe (swap hardware, keep history)",
                "bluetooth_add": "Add a device over Bluetooth (without the app)",
            }))

    # ── settings ───────────────────────────────────────────────────────────

    async def async_step_settings(self, user_input: dict[str, Any] | None = None
                                  ) -> config_entries.ConfigFlowResult:
        current = {**self._entry.data, **(self._entry.options or {})}
        errors: dict[str, str] = {}
        if user_input is not None and user_input.get(CONF_BLUETOOTH) and not (
                current.get(CONF_BLUETOOTH) or bluetooth_available(self.hass)):
            errors[CONF_BLUETOOTH] = "no_bluetooth"      # switched on, but nothing to connect with
            current = {**current, **user_input}
        elif user_input is not None:
            # Merge: other steps own keys in the same options.
            return self.async_create_entry(title="", data={**(self._entry.options or {}),
                                                           **user_input})
        schema = _base_schema(current, settings=True).extend({
            vol.Required(CONF_BLOCK_CLOUD, default=current.get(CONF_BLOCK_CLOUD, False)): bool,
            vol.Required(CONF_PRESERVE_ON_REMOVE,
                         default=current.get(CONF_PRESERVE_ON_REMOVE, True)): bool,
            vol.Required(CONF_DIAG_PER_BOOT, default=current.get(CONF_DIAG_PER_BOOT, False)): bool,
            vol.Required(CONF_DIAG_PATH, default=current.get(CONF_DIAG_PATH, DEFAULT_DIAG_PATH)):
                str,
            vol.Required(CONF_DIAG_DAYS, default=current.get(CONF_DIAG_DAYS, DEFAULT_DIAG_DAYS)):
                vol.In(list(range(1, 31))),
            vol.Required(CONF_OFFLINE_TIMEOUT,
                         default=current.get(CONF_OFFLINE_TIMEOUT, DEFAULT_OFFLINE_TIMEOUT)):
                selector.NumberSelector(selector.NumberSelectorConfig(
                    min=0, max=600, step=5, unit_of_measurement="s",
                    mode=selector.NumberSelectorMode.BOX)),
        })
        return self.async_show_form(step_id="settings", data_schema=schema, errors=errors)

    # ── adaptive-climate zones ────────────────────

    # ── Spider Farmer cloud account (Half 1: REST login + outlet-name pull) ──
    async def _finish_login(self, api: SpiderFarmerApi, login: Any, email: str = ""
                            ) -> config_entries.ConfigFlowResult:
        """Store the session + pull outlet names (shared by code and password sign-in)."""
        devices = await api.get_all_devices(login.user_id)
        names = await self._pull_names(api, devices)
        opts = self._entry.options or {}
        return self.async_create_entry(title="", data={**opts,
            CONF_CLOUD_TOKEN: login.token,
            CONF_CLOUD_USER_ID: login.user_id,
            CONF_CLOUD_MQTT_USER: login.mqtt_username,
            CONF_CLOUD_MQTT_PWD: login.mqtt_password,
            CONF_CLOUD_NICK: login.nick_name,
            CONF_CLOUD_EMAIL: email,
            CONF_CLOUD_DEVICES: [{"deviceSerialnum": d.serial,
                                  "productType": d.product_type}
                                 for d in devices],
            CONF_CLOUD_OUTLET_NAMES: names})

    async def async_step_account(self, user_input: dict[str, Any] | None = None
                                 ) -> config_entries.ConfigFlowResult:
        """Submenu grouping every Spider Farmer account action."""
        opts = self._entry.options or {}
        who = opts.get(CONF_CLOUD_EMAIL) or opts.get(CONF_CLOUD_NICK)
        signin = (f"Sign in / out (signed in as {who})" if opts.get(CONF_CLOUD_TOKEN) and who else
                  "Sign in / out (signed in)" if opts.get(CONF_CLOUD_TOKEN) else
                  "Sign in (not signed in)")
        return self.async_show_menu(step_id="account", menu_options=await self._texts(
            "options", "options.step.account.menu_options", {
                "account_signin": signin,
                "account_create": "Create a new account",
                "account_password": "Change password",
                "account_reset": "Reset a forgotten password",
            }))

    async def async_step_account_signin(self, user_input: dict[str, Any] | None = None
                                        ) -> config_entries.ConfigFlowResult:
        opts = self._entry.options or {}
        errors: dict[str, str] = {}
        if user_input is not None:
            if user_input.get("logout") and opts.get(CONF_CLOUD_TOKEN):
                return self.async_create_entry(title="", data={
                    k: v for k, v in opts.items() if k not in _CLOUD_KEYS})
            email = str(user_input.get("email", "")).strip()
            password = str(user_input.get("password", ""))
            if not email:
                errors["base"] = "account_email_required"
            elif password:
                # Password sign-in (loginMethod 1) — no email code needed.
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    login = await api.login_with_password(email, password)
                    return await self._finish_login(api, login, email)
                except AuthError:
                    errors["base"] = "account_invalid_auth"
                except (CannotConnect, ApiError):
                    errors["base"] = "account_cannot_connect"
            else:
                # No password: fall back to an e-mailed one-time code.
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.request_email_code(email)
                except (CannotConnect, ApiError):
                    errors["base"] = "account_cannot_connect"
                else:
                    self._account_email = email
                    self._code_sent_at = time.monotonic()
                    return await self.async_step_account_code()
        who = opts.get(CONF_CLOUD_EMAIL) or opts.get(CONF_CLOUD_NICK)
        fields: dict[Any, Any] = {
            vol.Required("email", default=self._account_email
                         or opts.get(CONF_CLOUD_EMAIL) or ""): str,
            vol.Optional("password", default=""): str}
        if opts.get(CONF_CLOUD_TOKEN):
            fields[vol.Optional("logout", default=False)] = bool
        status = (f"Signed in as {who}." if who and opts.get(CONF_CLOUD_TOKEN) else
                  "Signed in." if opts.get(CONF_CLOUD_TOKEN) else "Not signed in.")
        return self.async_show_form(step_id="account_signin", data_schema=vol.Schema(fields),
                                    errors=errors,
                                    description_placeholders={"status": status})

    def _code_timer(self) -> dict[str, str]:
        """The countdown shown with every form that asks for an e-mailed code."""
        return {"timer": countdown_image(seconds_left(self._code_sent_at))}

    async def async_step_account_code(self, user_input: dict[str, Any] | None = None
                                      ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            code = str(user_input.get("code", "")).strip()
            if not code:
                errors["base"] = "account_code_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    login = await api.login(self._account_email or "", code)
                    return await self._finish_login(api, login, self._account_email or "")
                except ApiError:   # the server answered: it refused the code
                    errors["base"] = "account_invalid_auth"
                except CannotConnect:
                    errors["base"] = "account_cannot_connect"
        return self.async_show_form(
            step_id="account_code", data_schema=vol.Schema({vol.Required("code"): str}),
            errors=errors, description_placeholders=self._code_timer())

    # ── create a new Spider Farmer account (same as the app's sign-up) ──
    async def async_step_account_create(self, user_input: dict[str, Any] | None = None
                                        ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            email = str(user_input.get("email", "")).strip()
            password = str(user_input.get("password", ""))
            if not email:
                errors["base"] = "account_email_required"
            elif not password:
                errors["base"] = "account_password_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.request_email_code(email, is_login=2)
                except (CannotConnect, ApiError):
                    errors["base"] = "account_cannot_connect"
                else:
                    self._account_email = email
                    self._account_password = password
                    self._code_sent_at = time.monotonic()
                    return await self.async_step_account_create_code()
        return self.async_show_form(
            step_id="account_create",
            data_schema=vol.Schema({
                vol.Required("email", default=self._account_email or ""): str,
                vol.Required("password"): str}),
            errors=errors)

    async def async_step_account_create_code(self, user_input: dict[str, Any] | None = None
                                             ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            code = str(user_input.get("code", "")).strip()
            if not code:
                errors["base"] = "account_code_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.register(self._account_email or "", code,
                                       self._account_password or "")
                except AuthError:
                    errors["base"] = "account_invalid_auth"
                except (CannotConnect, ApiError):
                    errors["base"] = "account_create_failed"
                else:
                    self._account_password = None
                    return self.async_abort(reason="account_created")
        return self.async_show_form(
            step_id="account_create_code",
            data_schema=vol.Schema({vol.Required("code"): str}),
            errors=errors, description_placeholders=self._code_timer())

    # ── change an account's password (same as the app) ──
    async def async_step_account_password(self, user_input: dict[str, Any] | None = None
                                          ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            email = str(user_input.get("email", "")).strip()
            old = str(user_input.get("old_password", ""))
            new = str(user_input.get("new_password", ""))
            if not email:
                errors["base"] = "account_email_required"
            elif not old or not new:
                errors["base"] = "account_password_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.change_password(email, old, new)
                except AuthError:
                    errors["base"] = "account_invalid_auth"
                except (CannotConnect, ApiError):
                    errors["base"] = "account_password_failed"
                else:
                    return self.async_abort(reason="account_password_changed")
        return self.async_show_form(
            step_id="account_password",
            data_schema=vol.Schema({
                vol.Required("email", default=self._account_email or ""): str,
                vol.Required("old_password"): str,
                vol.Required("new_password"): str}),
            errors=errors)

    # ── reset a forgotten password with an e-mailed code (same as the app) ──
    async def async_step_account_reset(self, user_input: dict[str, Any] | None = None
                                       ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            email = str(user_input.get("email", "")).strip()
            if not email:
                errors["base"] = "account_email_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.request_email_code(email, is_login=2)
                except (CannotConnect, ApiError):
                    errors["base"] = "account_cannot_connect"
                else:
                    self._account_email = email
                    self._code_sent_at = time.monotonic()
                    return await self.async_step_account_reset_code()
        return self.async_show_form(
            step_id="account_reset",
            data_schema=vol.Schema({
                vol.Required("email", default=self._account_email or ""): str}),
            errors=errors)

    async def async_step_account_reset_code(self, user_input: dict[str, Any] | None = None
                                            ) -> config_entries.ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            code = str(user_input.get("code", "")).strip()
            new = str(user_input.get("new_password", ""))
            if not code:
                errors["base"] = "account_code_required"
            elif not new:
                errors["base"] = "account_password_required"
            else:
                api = SpiderFarmerApi(async_get_clientsession(self.hass))
                try:
                    await api.reset_password(self._account_email or "", code, new)
                except AuthError:
                    errors["base"] = "account_invalid_auth"
                except (CannotConnect, ApiError):
                    errors["base"] = "account_reset_failed"
                else:
                    return self.async_abort(reason="account_password_changed")
        return self.async_show_form(
            step_id="account_reset_code",
            data_schema=vol.Schema({
                vol.Required("code"): str,
                vol.Required("new_password"): str}),
            errors=errors, description_placeholders=self._code_timer())

    async def _pull_names(self, api: SpiderFarmerApi, devices: list[Any]
                          ) -> dict[str, dict[str, str]]:
        """Read cloud outlet aliases for every device that has them."""
        names: dict[str, dict[str, str]] = {}
        for dev in devices:
            device_type = outlet_device_type(dev.product_type)
            if device_type is None:
                continue
            try:
                raw = await api.get_socket_names(dev.serial, device_type)
            except (CannotConnect, ApiError):
                continue
            parsed = parse_outlet_names(raw)
            if parsed:
                names[canonical_mac(dev.serial)] = parsed
        return names

    def _controller_slots(self) -> list[str]:
        slots = (self._entry.options or {}).get(CONF_DEVICE_SLOTS, {}) or {}
        present = fh.present_macs(self.hass, self._entry)
        return sorted({s for m, s in slots.items() if m in present})

    async def async_step_ai_zones(self, user_input: dict[str, Any] | None = None
                                  ) -> config_entries.ConfigFlowResult:
        zones = list((self._entry.options or {}).get(CONF_AI_ZONES) or [])
        if user_input is not None:
            choice = user_input["zone"]
            self._zone_edit_id = None if choice == _NEW_ZONE else choice
            return await self.async_step_ai_zone_edit()
        w = await self._texts("selector", "selector.ai_zone.options", {
            "new": _NEW_ZONE, "sensor": "sensor", "devices": "devices", "external": "external",
            "none": "No zones yet — each controller learns on its own."})
        options = [selector.SelectOptionDict(
            value=z["id"], label=f'{z.get("name", z["id"])}  ({w["sensor"]}: '
                                 f'{z.get("sensor_panel", "?")})') for z in zones]
        options.append(selector.SelectOptionDict(value=_NEW_ZONE, label=w["new"]))
        schema = vol.Schema({vol.Required("zone", default=_NEW_ZONE): selector.SelectSelector(
            selector.SelectSelectorConfig(options=options))})
        summary = "\n".join(
            f'• {z.get("name", z["id"])}: {w["sensor"]} {z.get("sensor_panel")}, '
            f'+{w["devices"]} {", ".join(z.get("device_panels") or []) or "—"}, '
            f'{len(z.get("external") or [])} {w["external"]}' for z in zones) or w["none"]
        return self.async_show_form(step_id="ai_zones", data_schema=schema,
                                    description_placeholders={"zones": summary})

    async def async_step_ai_zone_edit(self, user_input: dict[str, Any] | None = None
                                      ) -> config_entries.ConfigFlowResult:
        zones = list((self._entry.options or {}).get(CONF_AI_ZONES) or [])
        editing = self._zone_edit_id
        cur = next((z for z in zones if z["id"] == editing), None) if editing else None
        slots = self._controller_slots()
        errors: dict[str, str] = {}
        if user_input is not None:
            if user_input.get("delete") and cur is not None:
                self._update(**{CONF_AI_ZONES: [z for z in zones if z["id"] != editing]})
                return self._done()
            name = (user_input.get("name") or "").strip()
            sensor = user_input.get("sensor_panel")
            dev = [p for p in (user_input.get("device_panels") or []) if p != sensor]
            ext_ids = list(user_input.get("external") or [])
            if not name:
                errors["base"] = "zone_no_name"
            elif not sensor:
                errors["base"] = "zone_no_sensor"
            else:
                zid = editing or re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "zone"
                self._zone_pending = {"id": zid, "name": name, "sensor_panel": sensor,
                                      "device_panels": dev, "external_ids": ext_ids}
                if ext_ids:   # assign each external device a role (contract:config:ai_zone_roles)
                    return await self.async_step_ai_zone_roles()
                return self._save_zone([])
        slot_opts = [selector.SelectOptionDict(value=s, label=s) for s in slots]
        fields: dict[Any, Any] = {
            vol.Required("name", default=(cur or {}).get("name", "")): str,
            vol.Required("sensor_panel", default=(cur or {}).get(
                "sensor_panel", slots[0] if slots else "")):
                selector.SelectSelector(selector.SelectSelectorConfig(options=slot_opts)),
            vol.Optional("device_panels", default=(cur or {}).get("device_panels", [])):
                selector.SelectSelector(selector.SelectSelectorConfig(options=slot_opts,
                                                                      multiple=True)),
            # this build: also power sensors (W) as inputs of the heat model (
            # "Adaptive climate: power sensors as inputs"); the stored shape is unchanged
            vol.Optional("external", default=[e["entity_id"] for e in
                                              (cur or {}).get("external", [])]):
                selector.EntitySelector(selector.EntitySelectorConfig(
                    filter=[{"domain": ["switch", "input_boolean", "light", "fan"]},
                            {"domain": "sensor", "device_class": "power"}],
                    multiple=True)),
        }
        if cur is not None:
            fields[vol.Optional("delete", default=False)] = bool
        return self.async_show_form(step_id="ai_zone_edit", data_schema=vol.Schema(fields),
                                    errors=errors)

    def _save_zone(self, external: list[dict[str, Any]]) -> config_entries.ConfigFlowResult:
        """Write the pending zone (from ai_zone_edit) with its external device roles resolved."""
        p = self._zone_pending or {}
        self._zone_pending = None
        zones = list((self._entry.options or {}).get(CONF_AI_ZONES) or [])
        zid = p.get("id", "zone")
        new_zone = {"id": zid, "name": p.get("name", zid), "sensor_panel": p.get("sensor_panel"),
                    "device_panels": p.get("device_panels", []), "external": external}
        zones = [new_zone if z["id"] == zid else z for z in zones]
        if not any(z["id"] == zid for z in zones):
            zones.append(new_zone)
        self._update(**{CONF_AI_ZONES: zones})
        return self._done()

    async def async_step_ai_zone_roles(self, user_input: dict[str, Any] | None = None
                                       ) -> config_entries.ConfigFlowResult:
        """Give each external (non-SF) HA device in the zone a climate role — heater, humidifier,
        dehumidifier, cooler/AC, fan or light — so the learner and heat model know what it does
        (contract:config:ai_zone_roles). Stored shape unchanged: external = [{entity_id, role}]."""
        p = self._zone_pending or {}
        ext_ids = list(p.get("external_ids") or [])
        if not ext_ids:
            return self._save_zone([])
        zones = list((self._entry.options or {}).get(CONF_AI_ZONES) or [])
        cur = next((z for z in zones if z["id"] == p.get("id")), None)
        prev = {e["entity_id"]: e.get("role", "other") for e in (cur or {}).get("external", [])}
        if user_input is not None:
            external = [{"entity_id": eid, "role": user_input.get(eid, "other")} for eid in ext_ids]
            return self._save_zone(external)
        label = {"heater": "Heater", "humidifier": "Humidifier", "dehumidifier": "Dehumidifier",
                 "cooler": "Cooler / A/C", "fan": "Fan", "light": "Light", "other": "Other"}
        role_opts = [selector.SelectOptionDict(value=r, label=label.get(r, r.title()))
                     for r in AI_EXTERNAL_ROLES]
        fields: dict[Any, Any] = {
            vol.Required(eid, default=prev.get(eid, "other")):
                selector.SelectSelector(selector.SelectSelectorConfig(options=role_opts))
            for eid in ext_ids
        }
        return self.async_show_form(step_id="ai_zone_roles", data_schema=vol.Schema(fields),
                                    description_placeholders={"zone": str(p.get("name", ""))})

    # ── adaptive-climate panel opt-in (contract:config:ai_panels) ──────────
    async def async_step_ai_panels(self, user_input: dict[str, Any] | None = None
                                   ) -> config_entries.ConfigFlowResult:
        """Choose which controllers the AI captures/learns. Empty = every controller."""
        slots = self._controller_slots()
        current = [str(s) for s in ((self._entry.options or {}).get(CONF_AI_PANELS) or [])]
        if user_input is not None:
            self._update(**{CONF_AI_PANELS: [s for s in (user_input.get("panels") or [])
                                             if s in slots]})
            return self._done()
        slot_opts = [selector.SelectOptionDict(value=s, label=s) for s in slots]
        schema = vol.Schema({
            vol.Optional("panels", default=[s for s in current if s in slots]):
                selector.SelectSelector(selector.SelectSelectorConfig(
                    options=slot_opts, multiple=True)),
        })
        return self.async_show_form(step_id="ai_panels", data_schema=schema)

    # ── accessories ───────────────────────────────────

    async def async_step_components(self, user_input: dict[str, Any] | None = None
                                    ) -> config_entries.ConfigFlowResult:
        labels = await self._texts("selector", "selector.accessory.options",
                                   dict(COMPONENT_LABELS))
        names = fh.device_names(self.hass, self._entry)
        groups: list[tuple[str, str, list[str]]] = []
        used: dict[str, str] = {}
        for mac in fh.toggle_macs(self.hass, self._entry):
            blocks = fh.device_toggle_blocks(self.hass, self._entry, mac)
            if not blocks:
                continue
            key = names.get(mac, mac)
            if key in used:
                key = f"{key} ({mac[-4:]})"
            used[key] = mac
            groups.append((mac, key, blocks))
        if not groups:
            return self.async_abort(reason="no_components")
        if user_input is not None:
            decisions: dict[tuple[str, str], bool] = {}
            for mac, key, blocks in groups:
                selected = set((user_input.get(key) or {}).get("accessories") or [])
                for b in blocks:
                    decisions[(mac, b)] = b in selected
            fh.apply_component_decisions(self.hass, self._entry, decisions)
            return self._done()

        def _picker(blocks: list[str]) -> selector.SelectSelector:
            return selector.SelectSelector(selector.SelectSelectorConfig(
                options=[selector.SelectOptionDict(value=b, label=labels.get(b, b))
                         for b in blocks], multiple=True,
                mode=selector.SelectSelectorMode.LIST))

        schema: dict[Any, Any] = {}
        for mac, key, blocks in groups:
            default = [b for b in blocks if fh.component_enabled(self._entry, mac, b)]
            schema[vol.Required(key)] = section(
                vol.Schema({vol.Optional("accessories", default=default): _picker(blocks)}),
                {"collapsed": True})
        return self.async_show_form(step_id="components", data_schema=vol.Schema(schema))

    # ── slots ─────────────────────────────────────────

    async def async_step_mappings(  # noqa: PLR0915 - one form
            self, user_input: dict[str, Any] | None = None) -> config_entries.ConfigFlowResult:
        opts = self._entry.options or {}
        slots = dict(opts.get(CONF_DEVICE_SLOTS, {}))
        soil_slots = dict(opts.get(CONF_SOIL_SLOTS, {}))
        soil_cb = fh.soil_hosts(self.hass, self._entry)
        names = fh.device_names(self.hass, self._entry)

        def scoped(serial: str, soil_slot: str) -> str:
            cb = soil_cb.get(serial, "")
            return f"{cb}_{soil_slot}" if cb else soil_slot

        errors: dict[str, str] = {}
        if user_input is not None:
            new_dev, new_soil, retired = {}, {}, []
            prefix_error = False
            for key, raw in user_input.items():
                v = str(raw).strip().lower()
                if not key.startswith("soil:"):
                    new_dev[key] = v
                    continue
                serial = key[5:]
                own = soil_cb.get(serial, "")
                if own and v.startswith(f"{own}_"):
                    v = v[len(own) + 1:]
                elif any(cb != own and v.startswith(f"{cb}_") for cb in set(slots.values())):
                    prefix_error = True
                if v:
                    new_soil[serial] = v
                else:
                    retired.append(serial)
            per_cb: dict[str, list[str]] = {}
            for serial, v in new_soil.items():
                per_cb.setdefault(soil_cb.get(serial, "?"), []).append(v)
            values = list(new_dev.values()) + list(new_soil.values())
            if prefix_error:
                errors["base"] = "wrong_cb_prefix"
            elif (any(not re.fullmatch(r"[a-z0-9_]+", v) for v in values)
                  or any(v == "" for v in new_dev.values())):
                errors["base"] = "bad_slot"
            elif (len(set(new_dev.values())) != len(new_dev)
                  or any(len(vs) != len(set(vs)) for vs in per_cb.values())):
                errors["base"] = "duplicate_slot"
            else:
                merged = {k: v for k, v in {**soil_slots, **new_soil}.items() if k not in retired}
                all_slots = {**slots, **new_dev}
                self._update(**{CONF_DEVICE_SLOTS: all_slots, CONF_SOIL_SLOTS: merged})
                if (rt := fh.runtime_of(self._entry)) is not None:
                    for serial in retired:
                        rt.soil.retire_soil(serial)
                reconcile_registry(self.hass, self._entry.entry_id, all_slots, merged)
                self.hass.config_entries.async_schedule_reload(self._entry.entry_id)
                return self._done()
        present = set(names)
        visible = {m: s for m, s in slots.items() if m in present}
        visible_soil = {s: v for s, v in soil_slots.items() if s.lower() in soil_cb}
        if not visible and not visible_soil:
            return self.async_abort(reason="no_devices")
        fields: dict[Any, Any] = {vol.Required(mac, default=slot): str
                                  for mac, slot in sorted(visible.items(), key=lambda kv: kv[1])}
        soil_sorted = sorted(visible_soil.items(), key=lambda kv: scoped(kv[0], kv[1]))
        for serial, slot in soil_sorted:
            fields[vol.Optional(f"soil:{serial}", default=scoped(serial, slot))] = str
        types = dict(opts.get(CONF_SOIL_TYPES, {}))
        lines = "\n".join(f"{slot}  =  {names.get(mac, 'unknown device')}  ({mac})"
                          for mac, slot in sorted(visible.items(), key=lambda kv: kv[1]))
        lines += "\n" + "\n".join(
            f"{scoped(serial, slot)}  =  "
            f"{'[' + types[serial.lower()] + '] ' if types.get(serial.lower()) else ''}"
            f"Soil probe {serial}" for serial, slot in soil_sorted)
        return self.async_show_form(step_id="mappings", data_schema=vol.Schema(fields),
                                    errors=errors, description_placeholders={"mappings": lines})

    async def async_step_replace_soil(self, user_input: dict[str, Any] | None = None
                                      ) -> config_entries.ConfigFlowResult:
        """The new probe takes the old probe's slot."""
        opts = self._entry.options or {}
        soil_slots = dict(opts.get(CONF_SOIL_SLOTS, {}))
        soil_types = dict(opts.get(CONF_SOIL_TYPES, {}))
        slots = dict(opts.get(CONF_DEVICE_SLOTS, {}))
        soil_cb = fh.soil_hosts(self.hass, self._entry)

        def label(serial: str) -> str:
            kind = soil_types.get(serial.lower())
            cb = soil_cb.get(serial.lower(), "")
            sl = soil_slots.get(serial, "?")
            return f"{'[' + kind + '] ' if kind else ''}{f'{cb}_{sl}' if cb else sl} — {serial}"

        errors: dict[str, str] = {}
        if user_input is not None:
            old_s, new_s = user_input["old_probe"], user_input["new_probe"]
            if old_s == new_s:
                errors["base"] = "same_probe"
            elif soil_cb.get(old_s.lower()) != soil_cb.get(new_s.lower()):
                errors["base"] = "different_cb"
            else:
                old_slot = soil_slots.get(old_s)
                soil_slots[new_s] = old_slot
                soil_slots.pop(old_s, None)
                soil_types.pop(old_s.lower(), None)
                self._update(**{CONF_SOIL_SLOTS: soil_slots, CONF_SOIL_TYPES: soil_types})
                if (rt := fh.runtime_of(self._entry)) is not None:
                    rt.soil.retire_soil(old_s)
                    if old_slot:
                        rt.slots.soil_cache[new_s] = old_slot
                reconcile_registry(self.hass, self._entry.entry_id, slots, soil_slots)
                self.hass.config_entries.async_schedule_reload(self._entry.entry_id)
                return self._done()
        if len(soil_slots) < 2:
            return self.async_abort(reason="need_two_probes")
        options = [selector.SelectOptionDict(value=s, label=label(s))
                   for s in sorted(soil_slots, key=label)]
        pick = selector.SelectSelector(selector.SelectSelectorConfig(options=options))
        return self.async_show_form(step_id="replace_soil", data_schema=vol.Schema({
            vol.Required("old_probe"): pick, vol.Required("new_probe"): pick}),
            errors=errors, description_placeholders={})

    async def async_step_migrate(self, user_input: dict[str, Any] | None = None
                                 ) -> config_entries.ConfigFlowResult:
        """Replace hardware, keep entity ids and history."""
        errors: dict[str, str] = {}
        if user_input is not None:
            old_id, new_id = user_input["old_device"], user_input["new_device"]
            if old_id == new_id:
                errors["base"] = "same_device"
            else:
                migrated, problems = fh.migrate_device(self.hass, self._entry, old_id, new_id)
                if any("type mismatch" in p for p in problems):
                    errors["base"] = "type_mismatch"
                elif problems:
                    errors["base"] = "migration_failed"
                elif migrated == 0:
                    errors["base"] = "nothing_to_migrate"
                else:
                    self.hass.config_entries.async_schedule_reload(self._entry.entry_id)
                    return self._done()
        pick = selector.DeviceSelector(selector.DeviceSelectorConfig(integration=DOMAIN))
        return self.async_show_form(step_id="migrate", data_schema=vol.Schema({
            vol.Required("old_device"): pick, vol.Required("new_device"): pick}), errors=errors)
