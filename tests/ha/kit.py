"""Helpers for the HA-level tests: set up the rewrite and drive devices through the hub."""
from __future__ import annotations

import json
import os
import socket
import tempfile
from dataclasses import replace
from typing import Any

from homeassistant.core import HomeAssistant

try:  # Home Assistant 2026.11+
    from pytest_homeassistant.common import MockConfigEntry
except ImportError:  # older cores
    from pytest_homeassistant_custom_component.common import MockConfigEntry  # type: ignore[no-redef]

from custom_components.sf.const import DOMAIN
from custom_components.sf.core.wire import mqtt
from tests.core.hubkit import FakeLink


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def make_entry(*, options: dict[str, Any] | None = None, **data: Any) -> MockConfigEntry:
    return MockConfigEntry(
        domain=DOMAIN, title="Spider Farmer Bridge", unique_id=DOMAIN,
        data={"listen_port": free_port(), "upstream_host": "sf.mqtt.spider-farmer.com",
              "upstream_port": 8883, "allow_control": True, **data},
        options={"block_cloud": True, **(options or {})})


def isolate(hass: HomeAssistant) -> None:
    """A private /config per test. The old core's plugin has no ``hass_config_dir`` fixture and
    shares its testing_config folder, where the preserve snapshot would leak between tests."""
    if not os.path.basename(hass.config.config_dir).startswith("sf-test-"):
        hass.config.config_dir = tempfile.mkdtemp(prefix="sf-test-")


async def setup_entry(hass: HomeAssistant, entry: MockConfigEntry | None = None,
                      **kw: Any) -> MockConfigEntry:
    isolate(hass)
    entry = entry or make_entry(**kw)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def connect(entry: MockConfigEntry, client_id: str) -> FakeLink:
    """A device connection straight into the hub (no TLS)."""
    hub = entry.runtime_data.hub
    link = FakeLink(client_id)
    link.hub = hub
    hub.link_opened(link)
    return link


def frame(entry: MockConfigEntry, link: FakeLink, method: str, data: Any, **extra: Any) -> None:
    msg = {"method": method, "pid": link.client_id, "uid": "u1", "code": 200, "msg": "ok",
           "data": data, **extra}
    topic = f"SF/GGS/CB/API/UP/{link.client_id}"
    entry.runtime_data.hub.device_publish(
        link, mqtt.Publish(topic, json.dumps(msg).encode(), 0, False, False, None))


CB = "0A1B2C3D4E01"
CB_LC = "0a1b2c3d4e01"
STRIP = "0A1B2C3D4E04"
STRIP_LC = "0a1b2c3d4e04"
CB_FRAME: dict[str, Any] = {
    "sensor": {"temp": 24.5, "humi": 61.0, "co2": 850, "vpd": 1.1, "ppfd": 400},
    "light": {"mOnOff": 1, "mLevel": 80},
    "fan": {"mOnOff": 1, "mLevel": 7, "shakeLevel": 3, "natural": 0, "modeType": 0},
    "dehumidifier": {"mLevel": 1, "mOnOff": 0},
}
STRIP_FRAME: dict[str, Any] = {"outlet": {f"O{n}": {"mOnOff": 0, "on": 0} for n in range(1, 6)}}


def quiet(entry: MockConfigEntry, **timings: Any) -> None:
    """No connect poll during a test; short read-and-wait."""
    hub = entry.runtime_data.hub
    hub.timings = replace(hub.timings, initial_delay=3600.0, confirm_delay=0.01,
                          read_timeout=0.05, **timings)


async def device(hass: HomeAssistant, entry: MockConfigEntry, client_id: str = CB,
                 data: dict[str, Any] | None = None, frames: int = 3) -> FakeLink:
    """Connect a device and send ``frames`` getDevSta frames so it is detected."""
    quiet(entry)
    link = connect(entry, client_id)
    for _ in range(frames):
        frame(entry, link, "getDevSta", data if data is not None else CB_FRAME)
    await hass.async_block_till_done()
    return link


async def unload(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
