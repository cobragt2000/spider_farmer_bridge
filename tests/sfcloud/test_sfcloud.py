"""Unit tests for the ported Spider Farmer cloud REST client (Half 1)."""
from __future__ import annotations

import base64

from custom_components.sf.sfcloud import crypto
from custom_components.sf.sfcloud.models import Device, LoginResult, topic_prefix
from custom_components.sf.sfcloud.outlet_names import outlet_device_type, parse_outlet_names


def test_crypto_round_trip() -> None:
    payload = {"a": 1, "b": "x", "n": [1, 2, 3]}
    assert crypto.decrypt(crypto.encrypt(payload)) == payload


def test_crypto_encrypt_is_base64() -> None:
    base64.b64decode(crypto.encrypt({"x": 1}))   # valid base64, no error


def test_login_result_from_api() -> None:
    r = LoginResult.from_api(
        {"token": "t", "userId": "42", "mqttName": "u", "mqttPwd": "p", "nickName": "N"})
    assert (r.token, r.user_id, r.mqtt_username, r.mqtt_password, r.nick_name) == (
        "t", 42, "u", "p", "N")


def test_device_from_api_and_topics() -> None:
    d = Device.from_api({"deviceSerialnum": "ABC", "productType": "SF-GGS-PS5",
                         "connectStatus": 1, "deviceInfo": "{\"k\": 1}"})
    assert d.serial == "ABC" and d.online is True and d.info == {"k": 1}
    assert d.up_topic == "SF/GGS/PS5/API/UP/ABC"
    assert d.down_topic == "SF/GGS/PS5/API/DOWN/ABC"
    assert topic_prefix("SF-GGS-PS5") == "SF/GGS/PS5"


def test_outlet_device_type_from_trailing_number() -> None:
    assert outlet_device_type("SF-GGS-PS5") == 5      # the one verified value
    assert outlet_device_type("SF-GGS-PS10") == 10
    assert outlet_device_type("SF-GGS-PS1") == 1
    assert outlet_device_type("SF-GGS-PRO") is None   # no trailing number -> skipped
    assert outlet_device_type("") is None


def test_parse_outlet_names_keeps_named_only() -> None:
    raw = {"chap1": "Fan", "chap2": "  ", "chap3": "Light", "chap4": None, "meta": "x"}
    assert parse_outlet_names(raw) == {"O1": "Fan", "O3": "Light"}
    assert parse_outlet_names("nope") == {}
    assert parse_outlet_names({}) == {}


def test_parse_outlet_names_handles_ten_outlets() -> None:
    raw = {f"chap{n}": f"Outlet {n}" for n in range(1, 11)}
    parsed = parse_outlet_names(raw)
    assert len(parsed) == 10 and parsed["O10"] == "Outlet 10"


# ---- firmware (dua/getDeviceUpInfo) ----------------------------------------
import asyncio

from custom_components.sf.sfcloud.models import FirmwareUpdate
from custom_components.sf.sfcloud.rest import SpiderFarmerApi


def test_firmware_update_from_api() -> None:
    fu = FirmwareUpdate.from_api({
        "deviceSerialnum": "ABC", "ver": "3.14", "len": "1609296",
        "md5": "EB35", "url": "http://host/SF-GGS-LC-1.7-0-1-2.bin",
        "updateInfo": "notes"})
    assert fu.serial == "ABC" and fu.version == "3.14" and fu.size == 1609296
    assert fu.url.endswith(".bin") and fu.md5 == "EB35" and fu.info == "notes"


def test_firmware_update_bad_len() -> None:
    fu = FirmwareUpdate.from_api({"ver": "1.0", "len": "nope"})
    assert fu.version == "1.0" and fu.size is None


def test_get_device_upgrade_info_available() -> None:
    api = SpiderFarmerApi(session=None, token="t")
    seen = []

    async def fake_call(path, payload=None, *, auth=True):
        seen.append((path, payload, auth))
        return {"deviceSerialnum": payload["deviceSerialnum"], "ver": "3.14",
                "url": "u", "md5": "m", "len": 10, "updateInfo": "i"}

    api.call = fake_call  # type: ignore[assignment]
    res = asyncio.run(api.get_device_upgrade_info("ABC"))
    assert res is not None and res.version == "3.14"
    assert seen == [("dua/getDeviceUpInfo/v2", {"deviceSerialnum": "ABC"}, True)]


def test_get_device_upgrade_info_up_to_date() -> None:
    api = SpiderFarmerApi(session=None, token="t")

    async def fake_call(path, payload=None, *, auth=True):
        return None

    api.call = fake_call  # type: ignore[assignment]
    assert asyncio.run(api.get_device_upgrade_info("ABC")) is None
