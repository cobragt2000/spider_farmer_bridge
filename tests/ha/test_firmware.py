"""Cloud firmware-update feature: the poller and the update entity."""
from __future__ import annotations

from typing import Any

from custom_components.sf.const import CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID
from custom_components.sf.ha import cloud as cloud_mod
from custom_components.sf.sfcloud.models import FirmwareUpdate, PlantingTemplate
from tests.ha import kit


class _FakeApi:
    """Stands in for SpiderFarmerApi; scripted per serial."""

    offers: dict[str, FirmwareUpdate | None] = {}
    calls: list[str] = []

    def __init__(self, *_a: Any, token: str | None = None, **_k: Any) -> None:
        self.token = token

    async def get_template_list(self) -> list[PlantingTemplate]:
        return []

    async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
        _FakeApi.calls.append(serial)
        return _FakeApi.offers.get(serial)


def _update_entity_id(hass: Any) -> str:
    ids = hass.states.async_entity_ids("update")
    sf = [e for e in ids if "firmware" in e]
    assert sf, f"no firmware update entity; update ids={ids}"
    return sf[0]


async def test_update_entity_reports_available(hass: Any, monkeypatch: Any) -> None:
    _FakeApi.calls = []
    _FakeApi.offers = {kit.CB.upper(): FirmwareUpdate(serial=kit.CB.upper(), version="9.9",
                                                      info="A new version is available.")}
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _FakeApi)

    entry = await kit.setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    link = await kit.device(hass, entry)                     # CB controller
    kit.frame(entry, link, "getSysSta", {"sys": {"ver": "3.14"}})
    await hass.async_block_till_done()
    await entry.runtime_data.cloud_fw.async_refresh()
    await hass.async_block_till_done()

    eid = _update_entity_id(hass)
    st = hass.states.get(eid)
    assert st.state == "on"                                   # update available
    assert st.attributes["installed_version"] == "3.14"
    assert st.attributes["latest_version"] == "9.9"
    assert kit.CB.upper() in _FakeApi.calls                   # serial is upper-cased
    await kit.unload(hass, entry)


async def test_update_entity_up_to_date(hass: Any, monkeypatch: Any) -> None:
    _FakeApi.offers = {kit.CB.upper(): None}                  # cloud says: up to date
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _FakeApi)

    entry = await kit.setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    link = await kit.device(hass, entry)
    kit.frame(entry, link, "getSysSta", {"sys": {"ver": "3.14"}})
    await hass.async_block_till_done()
    await entry.runtime_data.cloud_fw.async_refresh()
    await hass.async_block_till_done()

    st = hass.states.get(_update_entity_id(hass))
    assert st.state == "off"
    assert st.attributes["installed_version"] == "3.14"
    assert st.attributes["latest_version"] == "3.14"
    await kit.unload(hass, entry)


def _firmware_update_ids(hass: Any) -> list[str]:
    return [e for e in hass.states.async_entity_ids("update") if "firmware" in e]


async def test_no_account_no_update_entity(hass: Any, monkeypatch: Any) -> None:
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _FakeApi)
    entry = await kit.setup_entry(hass)                       # no cloud token
    link = await kit.device(hass, entry)
    kit.frame(entry, link, "getSysSta", {"sys": {"ver": "3.14"}})
    await hass.async_block_till_done()

    assert _firmware_update_ids(hass) == []                   # not created without an account
    assert not entry.runtime_data.cloud_fw.configured
    await kit.unload(hass, entry)


async def test_update_entity_follows_account(hass: Any, monkeypatch: Any) -> None:
    _FakeApi.offers = {}
    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _FakeApi)
    entry = await kit.setup_entry(hass)                       # start signed out
    link = await kit.device(hass, entry)
    kit.frame(entry, link, "getSysSta", {"sys": {"ver": "3.14"}})
    await hass.async_block_till_done()
    assert _firmware_update_ids(hass) == []

    # sign in -> the update entity appears
    hass.config_entries.async_update_entry(
        entry, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    await hass.async_block_till_done()
    assert _firmware_update_ids(hass)

    # sign out -> it is removed again
    hass.config_entries.async_update_entry(entry, options={})
    await hass.async_block_till_done()
    assert _firmware_update_ids(hass) == []
    await kit.unload(hass, entry)


async def test_auth_error_stops_polling(hass: Any, monkeypatch: Any) -> None:
    from custom_components.sf.sfcloud.exceptions import AuthError

    class _AuthFailApi(_FakeApi):
        async def get_device_upgrade_info(self, serial: str) -> FirmwareUpdate | None:
            raise AuthError("102", "token registered remotely", "dua/getDeviceUpInfo/v2")

    monkeypatch.setattr(cloud_mod, "SpiderFarmerApi", _AuthFailApi)
    entry = await kit.setup_entry(hass, options={CONF_CLOUD_TOKEN: "tok", CONF_CLOUD_USER_ID: 1})
    await kit.device(hass, entry)
    cf = entry.runtime_data.cloud_fw
    await cf.async_refresh()
    await hass.async_block_till_done()
    assert cf._auth_failed is True
    st = hass.states.get(_update_entity_id(hass))
    assert st.attributes["latest_version"] is None            # nothing recorded
    await kit.unload(hass, entry)
