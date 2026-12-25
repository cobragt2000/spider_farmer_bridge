"""The Settings notice for a Spider Farmer sign-in the cloud no longer accepts."""
from __future__ import annotations

from typing import Any

import pytest
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import issue_registry as ir

from custom_components.sf.const import CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, DOMAIN
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.ha import services as services_mod
from custom_components.sf.ha import signin_notice
from custom_components.sf.sfcloud.exceptions import AuthError, CannotConnect
from custom_components.sf.sfcloud.models import FirmwareUpdate, PlantingTemplate
from tests.ha import kit

ACCOUNT = {CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1}


class _Api:
    """Accepts every token but the ones in ``refused``."""

    refused: set[str] = set()
    offline = False
    calls = 0

    def __init__(self, *_a: Any, token: str | None = None, **_k: Any) -> None:
        self.token = token

    async def get_template_list(self) -> list[PlantingTemplate]:
        _Api.calls += 1
        if _Api.offline:
            raise CannotConnect("timeout")
        if self.token in _Api.refused:
            raise AuthError("102", "The token is registered remotely.", "x")
        return []

    async def get_plant_system_list(self) -> list[PlantingTemplate]:
        return []

    async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
        return None


@pytest.fixture(autouse=True)
def _cloud(monkeypatch: Any) -> None:
    _Api.refused, _Api.offline, _Api.calls = set(), False, 0
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _Api)
    monkeypatch.setattr(services_mod, "SpiderFarmerApi", _Api)


def _shown(hass: Any) -> bool:
    return ir.async_get(hass).async_get_issue(DOMAIN, signin_notice.ISSUE_ID) is not None


async def test_shown_when_refused_and_gone_after_signing_in(hass: Any) -> None:
    entry = await kit.setup_entry(hass, options=ACCOUNT)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert not _shown(hass)

    _Api.refused = {"tok"}
    cloud = entry.runtime_data.cloud_fw
    await cloud.async_check_session()
    assert _shown(hass)
    calls = _Api.calls
    await cloud.async_check_session()
    assert _Api.calls == calls                                # a refused token is not tried again

    hass.config_entries.async_update_entry(entry, options={**ACCOUNT, CONF_CLOUD_TOKEN: "new"})
    await hass.async_block_till_done(wait_background_tasks=True)
    assert not _shown(hass)
    await kit.unload(hass, entry)


async def test_shown_right_after_a_restart(hass: Any) -> None:
    _Api.refused = {"tok"}
    entry = await kit.setup_entry(hass, options=ACCOUNT)      # no device has reported yet
    await hass.async_block_till_done(wait_background_tasks=True)
    assert _shown(hass)

    hass.config_entries.async_update_entry(entry, options={})  # signed out: nothing to remind of
    await hass.async_block_till_done(wait_background_tasks=True)
    assert not _shown(hass)
    await kit.unload(hass, entry)


async def test_not_shown_without_internet_or_account(hass: Any) -> None:
    _Api.offline = True
    entry = await kit.setup_entry(hass, options=ACCOUNT)
    await hass.async_block_till_done(wait_background_tasks=True)
    await entry.runtime_data.cloud_fw.async_check_session()
    assert _Api.calls and not _shown(hass)
    await kit.unload(hass, entry)


async def test_a_late_answer_about_the_old_token_is_ignored(hass: Any) -> None:
    entry = await kit.setup_entry(hass, options=ACCOUNT)
    await hass.async_block_till_done(wait_background_tasks=True)
    entry.runtime_data.cloud_fw.session_expired("replaced")
    assert not _shown(hass)
    await kit.unload(hass, entry)


async def test_shown_when_the_card_asks_for_templates(hass: Any) -> None:
    entry = await kit.setup_entry(hass, options=ACCOUNT)
    await hass.async_block_till_done(wait_background_tasks=True)
    _Api.refused = {"tok"}
    with pytest.raises(HomeAssistantError, match="expired"):
        await hass.services.async_call(DOMAIN, "list_cloud_profiles", {}, blocking=True,
                                       return_response=True)
    assert _shown(hass)
    await kit.unload(hass, entry)
