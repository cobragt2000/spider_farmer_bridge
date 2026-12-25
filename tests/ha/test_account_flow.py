"""Options 'account' step: email -> code -> login stores creds + pulled outlet names."""
from __future__ import annotations

from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType

from custom_components.sf import config_flow
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.sfcloud.models import Device, LoginResult

from .kit import setup_entry, unload


class _FakeApi:
    def __init__(self, *args: object, **kwargs: object) -> None:
        pass

    async def request_email_code(self, email: str) -> None:
        return None

    async def login(self, email: str, code: str) -> LoginResult:
        return LoginResult(token="T", user_id=42, mqtt_username="mu",
                           mqtt_password="mp", nick_name="Grower")

    async def get_all_devices(self, user_id: int) -> list[Device]:
        return [Device(serial="B8F8626508D1", name="Strip", product_type="SF-GGS-PS5",
                       hardware_version=None, online=True, room_id=1)]

    async def get_socket_names(self, serial: str, device_type: int) -> dict:
        return {"chap1": "Fan", "chap3": "Light"}

    async def get_template_list(self) -> list:
        return []      # the session check after signing in

    async def get_device_upgrade_info(self, serial: str) -> None:
        # the post-login firmware poll runs through the fake, not the network
        return None


async def test_account_login_stores_creds_and_names(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    with patch.object(config_flow, "SpiderFarmerApi", _FakeApi), \
         patch.object(cloud_mod, "SpiderFarmerApi", _FakeApi):
        flow = await hass.config_entries.options.async_init(entry.entry_id)
        menu = await hass.config_entries.options.async_configure(
            flow["flow_id"], {"next_step_id": "account"})
        assert menu["step_id"] == "account"
        step = await hass.config_entries.options.async_configure(
            flow["flow_id"], {"next_step_id": "account_signin"})
        assert step["step_id"] == "account_signin"
        code = await hass.config_entries.options.async_configure(
            step["flow_id"], {"email": "me@example.com"})
        assert code["step_id"] == "account_code"
        done = await hass.config_entries.options.async_configure(
            code["flow_id"], {"code": "123456"})
        await hass.async_block_till_done()
    assert done["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options["cloud_token"] == "T"
    assert entry.options["cloud_user_id"] == 42
    assert entry.options["cloud_nick_name"] == "Grower"
    assert entry.options["cloud_email"] == "me@example.com"
    assert entry.options["cloud_outlet_names"] == {"b8f8626508d1": {"O1": "Fan", "O3": "Light"}}
    await unload(hass, entry)
