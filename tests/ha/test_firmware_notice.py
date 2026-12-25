"""The Settings notice (Repairs issue) for newer controller firmware."""
from __future__ import annotations

from typing import Any

import pytest
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir

from custom_components.sf.const import CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, DOMAIN
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.sfcloud.models import FirmwareUpdate, PlantingTemplate
from tests.ha import kit

ACCOUNT = {CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1}


class _Api:
    offer: str | None = None

    def __init__(self, *_a: Any, **_k: Any) -> None:
        pass

    async def get_template_list(self) -> list[PlantingTemplate]:
        return []

    async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
        return FirmwareUpdate(serial=serial, version=_Api.offer, info="") if _Api.offer else None


@pytest.fixture(autouse=True)
def _cloud(monkeypatch: Any) -> None:
    _Api.offer = "3.23"
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _Api)


def _issues(hass: Any) -> list[Any]:
    return [i for (dom, iid), i in ir.async_get(hass).issues.items()
            if dom == DOMAIN and iid.startswith("firmware_update_") and i.active]


async def _version(hass: Any, entry: Any, link: Any, ver: str) -> None:
    kit.frame(entry, link, "getSysSta", {"sys": {"ver": ver}})
    await hass.async_block_till_done()


async def _check(hass: Any, entry: Any, offer: str | None) -> None:
    _Api.offer = offer
    await entry.runtime_data.cloud_fw.async_refresh()
    await hass.async_block_till_done()


async def _start(hass: Any) -> tuple[Any, Any]:
    entry = await kit.setup_entry(hass, options=dict(ACCOUNT))
    link = await kit.device(hass, entry)
    await _version(hass, entry, link, "3.20")
    await _check(hass, entry, _Api.offer)
    return entry, link


def _entity_id(hass: Any) -> str:
    return next(e for e in hass.states.async_entity_ids("update") if "firmware" in e)


async def test_notice_appears_and_clears_after_the_update(hass: Any) -> None:
    entry, link = await _start(hass)
    (issue,) = _issues(hass)
    assert issue.translation_key == "firmware_update"
    assert issue.is_fixable is False
    ph = issue.translation_placeholders
    assert (ph["installed"], ph["latest"]) == ("3.20", "3.23")
    assert ph["name"]
    # The device reports the new firmware; the cloud answer is still the cached one.
    await _version(hass, entry, link, "3.23")
    assert _issues(hass) == []
    await kit.unload(hass, entry)


async def test_no_notice_when_up_to_date_or_older_offer(hass: Any) -> None:
    _Api.offer = None
    entry, _ = await _start(hass)
    assert _issues(hass) == []
    await _check(hass, entry, "3.14")
    assert _issues(hass) == []
    await kit.unload(hass, entry)


async def test_uses_the_name_given_by_the_user(hass: Any) -> None:
    entry, link = await _start(hass)
    reg = dr.async_get(hass)
    dev = reg.async_get(er.async_get(hass).async_get(_entity_id(hass)).device_id)
    reg.async_update_device(dev.id, name_by_user="Main tent")
    await _version(hass, entry, link, "3.21")
    (issue,) = _issues(hass)
    assert issue.translation_placeholders["name"] == "Main tent"
    await kit.unload(hass, entry)


async def test_ignored_survives_reload_but_newer_version_is_announced(hass: Any) -> None:
    entry, link = await _start(hass)
    (issue,) = _issues(hass)
    ir.async_ignore_issue(hass, DOMAIN, issue.issue_id, True)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    link = await kit.device(hass, entry)
    await _version(hass, entry, link, "3.20")
    await _check(hass, entry, "3.23")
    (issue,) = _issues(hass)
    assert issue.dismissed_version is not None
    await _check(hass, entry, "3.24")
    (issue,) = _issues(hass)                       # the 3.23 one is gone, not stacked
    assert issue.translation_placeholders["latest"] == "3.24"
    assert issue.dismissed_version is None
    await kit.unload(hass, entry)


async def test_skipping_the_version_clears_the_notice(hass: Any) -> None:
    entry, _ = await _start(hass)
    target = {"entity_id": _entity_id(hass)}
    await hass.services.async_call("update", "skip", target, blocking=True)
    await hass.async_block_till_done()
    assert _issues(hass) == []
    await hass.services.async_call("update", "clear_skipped", target, blocking=True)
    await hass.async_block_till_done()
    assert len(_issues(hass)) == 1
    await kit.unload(hass, entry)


async def test_sign_out_clears_the_notice(hass: Any) -> None:
    entry, _ = await _start(hass)
    assert len(_issues(hass)) == 1
    hass.config_entries.async_update_entry(entry, options={})
    await hass.async_block_till_done()
    assert _issues(hass) == []
    await kit.unload(hass, entry)


async def test_disabling_the_entity_clears_the_notice(hass: Any) -> None:
    entry, _ = await _start(hass)
    er.async_get(hass).async_update_entity(
        _entity_id(hass), disabled_by=er.RegistryEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _issues(hass) == []
    await kit.unload(hass, entry)


async def test_removing_the_integration_clears_the_notice(hass: Any) -> None:
    entry, _ = await _start(hass)
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _issues(hass) == []
