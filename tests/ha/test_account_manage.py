"""Options account management: password sign-in, create account, change + reset password.

Built from the 2026-12-17 captures: ulogin/mailLogin (loginMethod 1 = password),
ulogin/mailRegister, ulogin/updatePassword, ulogin/forgotPassword, getEmailCode isLogin=2.
All of these hang off the "Spider Farmer account" submenu (async_step_account).
"""
from __future__ import annotations

from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType

from custom_components.sf import config_flow
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.sfcloud.models import Device, LoginResult
from custom_components.sf.sfcloud.rest import SpiderFarmerApi

from .kit import setup_entry, unload


class _FakeApi:
    """Records the account calls the flow makes."""

    def __init__(self, *args: object, **kwargs: object) -> None:
        self.email_code_calls: list[tuple[str, int]] = []
        self.register_calls: list[tuple[str, str, str]] = []
        self.change_calls: list[tuple[str, str, str]] = []
        self.reset_calls: list[tuple[str, str, str]] = []
        self.pw_login_calls: list[tuple[str, str]] = []

    async def request_email_code(self, email: str, *, is_login: int = 1) -> None:
        self.email_code_calls.append((email, is_login))

    async def register(self, email: str, code: str, password: str) -> None:
        self.register_calls.append((email, code, password))

    async def change_password(self, email: str, old: str, new: str) -> None:
        self.change_calls.append((email, old, new))

    async def reset_password(self, email: str, code: str, new: str) -> None:
        self.reset_calls.append((email, code, new))

    async def login_with_password(self, email: str, password: str) -> LoginResult:
        self.pw_login_calls.append((email, password))
        return LoginResult(token="PWT", user_id=7, mqtt_username="mu",
                           mqtt_password="mp", nick_name="PwGrower")

    async def get_all_devices(self, user_id: int) -> list[Device]:
        return [Device(serial="B8F8626508D1", name="Strip", product_type="SF-GGS-PS5",
                       hardware_version=None, online=True, room_id=1)]

    async def get_socket_names(self, serial: str, device_type: int) -> dict:
        return {"chap1": "Fan"}

    async def get_template_list(self) -> list:
        return []      # the session check after signing in

    async def get_device_upgrade_info(self, serial: str) -> None:
        return None


async def _open_account(hass: HomeAssistant, entry, action: str) -> dict:
    """Open options → Spider Farmer account submenu → pick `action`; return that step."""
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    menu = await hass.config_entries.options.async_configure(
        flow["flow_id"], {"next_step_id": "account"})
    assert menu["step_id"] == "account"
    step = await hass.config_entries.options.async_configure(
        flow["flow_id"], {"next_step_id": action})
    assert step["step_id"] == action
    return step


async def test_rest_account_methods_payloads() -> None:
    """Each account method hits the right endpoint, anonymously, with the captured fields."""
    api = SpiderFarmerApi(session=None)  # type: ignore[arg-type]
    calls: list[tuple[str, object, bool]] = []

    async def fake_call(path: str, payload: object = None, *, auth: bool = True) -> object:
        calls.append((path, payload, auth))
        return {"token": "T", "userId": 1, "mqttName": "m", "mqttPwd": "p"}

    api.call = fake_call  # type: ignore[assignment]
    await api.request_email_code("a@b.com", is_login=2)
    await api.register("a@b.com", "111", "Pw1!")
    await api.change_password("a@b.com", "old", "new")
    await api.reset_password("a@b.com", "222", "new")
    await api.login_with_password("a@b.com", "Pw1!")

    assert calls[0] == ("ulogin/getEmailCode/v2", {"email": "a@b.com", "isLogin": 2}, False)
    assert calls[1] == ("ulogin/mailRegister/v2",
                        {"email": "a@b.com", "emailOtpCode": "111", "firstPassword": "Pw1!"}, False)
    assert calls[2] == ("ulogin/updatePassword/v2",
                        {"email": "a@b.com", "oldPassword": "old", "newPassword": "new"}, False)
    assert calls[3] == ("ulogin/forgotPassword/v2",
                        {"email": "a@b.com", "otpCode": "222", "password": "new"}, False)
    assert calls[4] == ("ulogin/mailLogin/v2",
                        {"email": "a@b.com", "loginMethod": 1, "password": "Pw1!"}, False)


async def test_password_signin_stores_creds(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake), \
         patch.object(cloud_mod, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_signin")
        done = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "me@example.com", "password": "Secret1!"})
        await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert fake.pw_login_calls == [("me@example.com", "Secret1!")]
    assert fake.email_code_calls == []  # password path must NOT email a code
    assert entry.options["cloud_token"] == "PWT"
    assert entry.options["cloud_nick_name"] == "PwGrower"
    assert entry.options["cloud_email"] == "me@example.com"  # the account we signed in as
    await unload(hass, entry)


async def test_blank_password_falls_back_to_code(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_signin")
        code = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "me@example.com", "password": ""})
        assert code["step_id"] == "account_code"
    assert fake.email_code_calls == [("me@example.com", 1)]  # login code
    assert fake.pw_login_calls == []
    await unload(hass, entry)


async def test_create_account_flow(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_create")
        code = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "new@example.com", "password": "Pw1!"})
        assert code["step_id"] == "account_create_code"
        done = await hass.config_entries.options.async_configure(
            code["flow_id"], {"code": "654321"})
        await hass.async_block_till_done()
    assert done["type"] == FlowResultType.ABORT
    assert done["reason"] == "account_created"
    assert fake.email_code_calls == [("new@example.com", 2)]
    assert fake.register_calls == [("new@example.com", "654321", "Pw1!")]
    assert "cloud_token" not in (entry.options or {})
    await unload(hass, entry)


async def test_change_password_flow(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_password")
        done = await hass.config_entries.options.async_configure(
            step["flow_id"],
            {"email": "me@example.com", "old_password": "old", "new_password": "new"})
        await hass.async_block_till_done()
    assert done["type"] == FlowResultType.ABORT
    assert done["reason"] == "account_password_changed"
    assert fake.change_calls == [("me@example.com", "old", "new")]
    await unload(hass, entry)


async def test_reset_password_flow(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_reset")
        code = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "me@example.com"})
        assert code["step_id"] == "account_reset_code"
        done = await hass.config_entries.options.async_configure(
            code["flow_id"], {"code": "777888", "new_password": "fresh"})
        await hass.async_block_till_done()
    assert done["type"] == FlowResultType.ABORT
    assert done["reason"] == "account_password_changed"
    assert fake.email_code_calls == [("me@example.com", 2)]  # reset uses isLogin=2
    assert fake.reset_calls == [("me@example.com", "777888", "fresh")]
    await unload(hass, entry)


async def test_create_account_requires_password(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    fake = _FakeApi()
    with patch.object(config_flow, "SpiderFarmerApi", lambda *a, **k: fake):
        step = await _open_account(hass, entry, "account_create")
        again = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "new@example.com", "password": ""})
        assert again["step_id"] == "account_create"
        assert again["errors"] == {"base": "account_password_required"}
    assert fake.email_code_calls == []
    await unload(hass, entry)
