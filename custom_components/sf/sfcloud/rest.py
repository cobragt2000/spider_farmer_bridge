"""Async REST client for api.spider-farmer.com."""

from __future__ import annotations

import json
import logging
import secrets
import time
from datetime import UTC, datetime
from typing import Any

import aiohttp

from . import crypto
from .exceptions import ApiError, AuthError, CannotConnect
from .models import Device, FirmwareUpdate, LoginResult, PlantingTemplate

_LOGGER = logging.getLogger(__name__)

DEFAULT_BASE_URL = "https://api.spider-farmer.com"
APP_VERSION = "2.5.2"
SUCCESS_CODE = "000"
# "102": "The token is registered remotely." – another login (e.g. the app) replaced it.
AUTH_ERROR_CODES: frozenset[str] = frozenset({"102"})

_HISTORY_FMT = "%Y-%m-%d %H:%M:%S"


class SpiderFarmerApi:
    """Thin wrapper around the encrypted REST API."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        token: str | None = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        timezone: str = "Europe/Berlin",
        language: str = "English",
    ) -> None:
        self._session = session
        self.token = token
        self._base_url = base_url.rstrip("/")
        self._timezone = timezone
        self._language = language

    def _systemdata(self, auth: bool) -> str:
        data: dict[str, Any] = {
            "reqId": secrets.randbelow(999_999_999) + 1,
            "appVersion": APP_VERSION,
            "osType": "Android",
            "osVersion": "14",
            "deviceType": "home-assistant",
            "deviceId": "home-assistant",
            "netType": "wifi",
            "timestamp": int(time.time()),
            "wifiName": "unknown_data",
            "timezone": self._timezone,
            "language": self._language,
        }
        if auth and self.token:
            data["token"] = self.token
        return json.dumps(data, separators=(",", ":"))

    async def call_raw(self, path: str, payload: Any = None, *, auth: bool = True) -> Any:
        """POST to `/api/android/<path>` and return the decrypted response envelope."""
        url = f"{self._base_url}/api/android/{path.lstrip('/')}"
        headers = {
            "content-type": "application/json",
            "user-agent": "Dart/3.5 (dart:io)",
            "systemdata": self._systemdata(auth),
        }
        try:
            async with self._session.post(
                url,
                data=crypto.encrypt(payload or {}),
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as resp:
                text = await resp.text()
        except (aiohttp.ClientError, TimeoutError) as err:
            raise CannotConnect(f"{path}: {err}") from err

        try:
            return crypto.decrypt(text)
        except ValueError:
            # Error pages come back unencrypted.
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                raise CannotConnect(f"{path}: HTTP {resp.status}: invalid response") from None

    async def call(self, path: str, payload: Any = None, *, auth: bool = True) -> Any:
        """Like `call_raw`, but checks the result code and returns `data`."""
        envelope = await self.call_raw(path, payload, auth=auth)
        if not isinstance(envelope, dict):
            raise ApiError(None, "Invalid response envelope", path)
        code = envelope.get("code")
        if code != SUCCESS_CODE:
            _LOGGER.debug("API error on %s: code=%s", path, code)
            err_cls = AuthError if code in AUTH_ERROR_CODES else ApiError
            raise err_cls(code, envelope.get("msg"), path)
        return envelope.get("data")

    # ---- auth --------------------------------------------------------------

    async def request_email_code(self, email: str, *, is_login: int = 1) -> None:
        """Ask the backend to e-mail a one-time code.

        is_login: 1 = sign-in code (existing account), 2 = registration code (new account).
        """
        await self.call(
            "ulogin/getEmailCode/v2", {"email": email, "isLogin": is_login}, auth=False
        )

    async def login(self, email: str, otp_code: str) -> LoginResult:
        """Log in with the e-mailed code; stores and returns the session."""
        data = await self.call(
            "ulogin/mailLogin/v2",
            {"email": email, "loginMethod": 2, "otpCode": otp_code},
            auth=False,
        )
        result = LoginResult.from_api(data)
        self.token = result.token
        return result

    async def login_with_password(self, email: str, password: str) -> LoginResult:
        """Log in with an account password (loginMethod 1); stores and returns the session."""
        data = await self.call(
            "ulogin/mailLogin/v2",
            {"email": email, "loginMethod": 1, "password": password},
            auth=False,
        )
        result = LoginResult.from_api(data)
        self.token = result.token
        return result

    async def register(self, email: str, otp_code: str, password: str) -> None:
        """Create a new Spider Farmer account (email + registration code + password).

        Mirrors the SF app's sign-up. The new account starts with no devices — adding
        devices still happens in the SF app (BLE / Wi-Fi provisioning), so the user signs
        in afterwards and (optionally) migrates devices to it.
        """
        await self.call(
            "ulogin/mailRegister/v2",
            {"email": email, "emailOtpCode": otp_code, "firstPassword": password},
            auth=False,
        )

    async def change_password(self, email: str, old_password: str, new_password: str) -> None:
        """Change an account's password (self-authenticating via the old password)."""
        await self.call(
            "ulogin/updatePassword/v2",
            {"email": email, "oldPassword": old_password, "newPassword": new_password},
            auth=False,
        )

    async def reset_password(self, email: str, otp_code: str, new_password: str) -> None:
        """Reset a forgotten password with an e-mailed code (no current password needed).

        Request the code first via `request_email_code(email, is_login=2)` — the app uses the
        same code-request for sign-up and reset.
        """
        await self.call(
            "ulogin/forgotPassword/v2",
            {"email": email, "otpCode": otp_code, "password": new_password},
            auth=False,
        )

    async def get_region(self) -> dict[str, Any]:
        return await self.call("ulogin/getBelongingUrlInfo/v2", {})

    # ---- devices -----------------------------------------------------------

    async def get_rooms(self) -> list[dict[str, Any]]:
        return await self.call("udm/getUserRooms/v2", {}) or []

    async def get_devices(self, user_id: int, room_id: int) -> list[Device]:
        data = await self.call(
            "udm/getDeviceList/v2", {"belonginRoomId": room_id, "userId": user_id}
        )
        return [Device.from_api(d, room_id) for d in data or []]

    async def get_all_devices(self, user_id: int) -> list[Device]:
        """Devices across all rooms."""
        devices: dict[str, Device] = {}
        for room in await self.get_rooms():
            # TODO(M1): confirm the room id key in getUserRooms.
            room_id = room.get("id")
            if room_id is None:
                continue
            for device in await self.get_devices(user_id, room_id):
                devices.setdefault(device.serial, device)
        return list(devices.values())

    async def get_socket_names(self, serial: str, device_type: int) -> Any:
        """Read cloud outlet aliases; deviceType is required for a non-null result."""
        return await self.call(
            "udm/getSocketCustomizeName/v2",
            {"deviceType": device_type, "deviceSerialnum": serial},
        )

    async def set_socket_name(self, serial: str, device_type: int, outlet: int, name: str) -> None:
        """Write one alias only, preserving the other outlet names."""
        if not 1 <= outlet <= 10:
            raise ValueError("Outlet number must be between 1 and 10")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Outlet name must not be blank")
        await self.call(
            "udm/setSocketCustomizeName/v2",
            {"deviceType": device_type, "deviceSerialnum": serial, f"chap{outlet}": name},
        )

    # ---- firmware -----------------------------------------------------------

    async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
        """Latest firmware offered for a device, or None when it is up to date.

        dua/getDeviceUpInfo returns data: null when no newer firmware is
        available and a {ver,url,md5,len,updateInfo} object when one is.
        """
        data = await self.call("dua/getDeviceUpInfo/v2", {"deviceSerialnum": serial})
        if not data:
            return None
        return FirmwareUpdate.from_api(data)

    # ---- planting profiles (templates) --------------------------------------

    async def get_template_list(self) -> list[PlantingTemplate]:
        """The account's saved planting profiles (id/name/is_industry only)."""
        data = await self.call("userPlanting/getTemplateList/v2", {})
        return [PlantingTemplate.from_api(t) for t in data or [] if isinstance(t, dict)]

    async def get_template_info(self, template_id: int) -> PlantingTemplate | None:
        """Full detail (incl. the env/light JSON) of one saved profile."""
        data = await self.call(
            "userPlanting/getTemplateInfo/v2", {"plantingTemplateId": template_id}
        )
        return PlantingTemplate.from_api(data) if isinstance(data, dict) else None

    async def add_template(self, record: dict[str, str]) -> None:
        """Save a new planting profile (stageName + the three stringified-JSON blocks)."""
        await self.call("userPlanting/addOrEditTemplate/v2", record)

    async def get_plant_system_list(self) -> list[PlantingTemplate]:
        """Spider Farmer's built-in preset profiles (full detail)."""
        data = await self.call("psd/getPlantSysTemList/v2", {})
        return [PlantingTemplate.from_api(t) for t in data or [] if isinstance(t, dict)]

    # ---- history -----------------------------------------------------------

    async def get_sensor_history(
        self, serial: str, start: datetime, end: datetime, period: str = "day"
    ) -> list[dict[str, Any]]:
        """Sensor samples (5-minute resolution for `period="day"`).

        The API works in UTC (request range and `addTime`, format
        `MM-DD-YYYY HH:MM:SS`); naive datetimes are treated as UTC. Values are strings.
        """
        start, end = (
            (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).astimezone(UTC) for dt in (start, end)
        )
        data = await self.call(
            "dr/getDeviceTHPData/v2",
            {
                "deviceSerialnum": serial,
                "type": period,
                "startDate": start.strftime(_HISTORY_FMT),
                "endDate": end.strftime(_HISTORY_FMT),
            },
        )
        return data or []
