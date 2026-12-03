"""The feature inside the real integration (baseline test_timelapse.py:1020)."""
from __future__ import annotations

import socket

import pytest

from custom_components.sf.const import CONF_TIMELAPSE_INSTANCES, DOMAIN, TL_CAMERA, TL_DIR

from ._support import MockConfigEntry


@pytest.fixture(autouse=True)
def _enable(enable_custom_integrations, socket_enabled):
    yield


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


async def test_status_sensor_follows_the_instances(hass, tmp_path):
    hass.config.config_dir = str(tmp_path / "config")
    (tmp_path / "config").mkdir()
    inst = {TL_CAMERA: "camera.tent", TL_DIR: str(tmp_path / "tent")}
    entry = MockConfigEntry(
        domain=DOMAIN, title="Spider Farmer Bridge", unique_id=DOMAIN,
        data={"listen_port": _free_port(), "upstream_host": "sf.mqtt.spider-farmer.com",
              "upstream_port": 8883, "allow_control": True},
        options={CONF_TIMELAPSE_INSTANCES: {"tent": inst}})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    ent_id = "sensor.sf_timelapse_tent"
    st = hass.states.get(ent_id)
    assert st is not None and st.state == "idle"
    assert st.attributes["storage_dir"] == str(tmp_path / "tent")

    hass.config_entries.async_update_entry(entry, options={**entry.options,
                                                            CONF_TIMELAPSE_INSTANCES: {}})
    await hass.async_block_till_done()
    assert hass.states.get(ent_id) is None

    hass.config_entries.async_update_entry(entry, options={**entry.options,
                                                            CONF_TIMELAPSE_INSTANCES: {"tent": inst}})
    await hass.async_block_till_done()
    assert hass.states.get(ent_id) is not None

    await hass.services.async_call(DOMAIN, "timelapse_configure",
                                   {"tl_id": "tent", "retention": 3}, blocking=True)
    assert entry.options[CONF_TIMELAPSE_INSTANCES]["tent"]["retention"] == 3
    assert hass.states.get(ent_id).attributes["retention_days"] == 3
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
