"""Data models for the Spider Farmer cloud API."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class LoginResult:
    """Credentials returned by `ulogin/mailLogin`."""

    token: str
    user_id: int
    mqtt_username: str
    mqtt_password: str
    nick_name: str | None = None

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> LoginResult:
        return cls(
            token=data["token"],
            user_id=int(data["userId"]),
            mqtt_username=data["mqttName"],
            mqtt_password=data["mqttPwd"],
            nick_name=data.get("nickName"),
        )


def topic_prefix(product_type: str) -> str:
    """MQTT topic prefix for a product type, e.g. "SF-GGS-PS5" -> "SF/GGS/PS5"."""
    return product_type.replace("-", "/")


@dataclass(slots=True)
class Device:
    """A device from `udm/getDeviceList`."""

    serial: str
    name: str
    product_type: str
    hardware_version: str | None
    online: bool
    room_id: int | None
    info: dict[str, Any] = field(default_factory=dict)
    raw: dict[str, Any] = field(default_factory=dict, repr=False)

    @classmethod
    def from_api(cls, data: dict[str, Any], room_id: int | None = None) -> Device:
        info = data.get("deviceInfo") or {}
        if isinstance(info, str):  # arrives as a JSON string
            try:
                info = json.loads(info)
            except json.JSONDecodeError:
                info = {}
        return cls(
            serial=data["deviceSerialnum"],
            name=data.get("deviceName") or data["deviceSerialnum"],
            product_type=data.get("productType") or "",
            hardware_version=data.get("hardwareVersion"),
            online=data.get("connectStatus") == 1,
            room_id=room_id,
            info=info,
            raw=data,
        )

    @property
    def up_topic(self) -> str:
        return f"{topic_prefix(self.product_type)}/API/UP/{self.serial}"

    @property
    def down_topic(self) -> str:
        return f"{topic_prefix(self.product_type)}/API/DOWN/{self.serial}"


@dataclass(slots=True)
class FirmwareUpdate:
    """Latest firmware the cloud offers for a device (dua/getDeviceUpInfo)."""

    serial: str
    version: str
    url: str | None = None
    md5: str | None = None
    size: int | None = None
    info: str | None = None

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> FirmwareUpdate:
        raw_size = data.get("len")
        try:
            size = int(raw_size) if raw_size is not None else None
        except (TypeError, ValueError):
            size = None
        return cls(
            serial=str(data.get("deviceSerialnum") or ""),
            version=str(data.get("ver") or ""),
            url=data.get("url"),
            md5=data.get("md5"),
            size=size,
            info=data.get("updateInfo"),
        )


@dataclass(slots=True)
class PlantingTemplate:
    """A saved planting profile ("template") from userPlanting/* or psd/getPlantSysTemList.

    A template is ONE grow-plan stage: a name plus three stringified-JSON blobs
    (light1, light2 and environment) in the device's own plan shapes. List responses
    carry only id/name/is_industry; detail and preset responses carry the JSON too.
    """

    id: int
    name: str
    is_industry: bool | None = None
    plan_type: int | None = None
    environment_json: str | None = None
    light_json: str | None = None
    light2_json: str | None = None

    @property
    def has_detail(self) -> bool:
        """True when the env/light JSON is present (detail or preset responses)."""
        return self.light_json is not None

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> PlantingTemplate:
        ind = data.get("isIndustry")
        return cls(
            id=int(data["id"]),
            name=data.get("stageName") or "",
            is_industry=None if ind is None else bool(ind),
            plan_type=data.get("planType"),
            environment_json=data.get("stageEnvironmentJson"),
            light_json=data.get("stageLightJson"),
            light2_json=data.get("stageLightJson2"),
        )
