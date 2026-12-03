"""Shared helpers of the time-lapse tests (instance dicts, JPEGs, fake camera, options)."""
from __future__ import annotations

import os
from io import BytesIO
from typing import Any

from PIL import Image

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import MockConfigEntry, MockEntityPlatform
except ImportError:  # older cores: community plugin
    from pytest_homeassistant_custom_component.common import (  # type: ignore[no-redef]
        MockConfigEntry,
        MockEntityPlatform,
    )

from custom_components.sf.const import (
    CONF_TIMELAPSE_INSTANCES,
    TL_CAMERA,
    TL_DIR,
    TL_ENABLED,
    TL_INTERVAL,
    TL_NAME,
    TL_RETENTION,
)

__all__ = ["MockConfigEntry", "MockEntityPlatform"]

JPEG_MAGIC = b"\xff\xd8\xff\xe0jpeg"


def jpeg(w: int = 640, h: int = 360, color: tuple[int, int, int] = (10, 10, 10)) -> bytes:
    buf = BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "JPEG")
    return buf.getvalue()


def instance(root: Any, tl_id: str = "grow", *, camera: str = "camera.grow", enabled: bool = True,
             interval: int = 5, retention: int = 7, **extra: Any) -> dict[str, Any]:
    inst = {TL_NAME: extra.pop("name", tl_id), TL_CAMERA: camera, TL_DIR: str(root),
            TL_INTERVAL: interval, TL_RETENTION: retention, TL_ENABLED: enabled}
    inst.update(extra)
    return inst


class FakeCamera:
    """Injectable snapshot: returns ``content`` or raises ``error``; counts calls."""

    def __init__(self, content: bytes = JPEG_MAGIC) -> None:
        self.content = content
        self.error: Exception | None = None
        self.calls: list[str] = []

    async def __call__(self, _hass: Any, camera: str) -> bytes:
        self.calls.append(camera)
        if self.error is not None:
            raise self.error
        return self.content


class Options:
    """Stands in for ``rt.options``: ``current()`` and the instance writer."""

    def __init__(self, instances: dict[str, Any] | None = None) -> None:
        self.data: dict[str, Any] = {CONF_TIMELAPSE_INSTANCES: dict(instances or {})}
        self.writes = 0

    def __call__(self) -> dict[str, Any]:
        return self.data

    def write(self, insts: dict[str, Any]) -> None:
        self.writes += 1
        self.data = {**self.data, CONF_TIMELAPSE_INSTANCES: insts}


def frames_in(path: Any) -> list[str]:
    return sorted(f for f in os.listdir(path) if f.endswith(".jpg"))
