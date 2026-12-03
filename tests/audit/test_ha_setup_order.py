"""AUDIT (HA layer): device frames processed before the env-outlet/mirror configuration is applied.

The baseline applied ``strip_sensors``, ``smart_control`` and ``outlet_env`` (__init__.py:369-373)
before it started the device server (:421). The rewrite starts the listener and the hub first
(``__init__.py`` transport.start / hub.start) and applies them only after the features are loaded
and the platforms are forwarded, so a frame that arrives in between is decoded without them.
"""
from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from tests.ha.conftest import _enable, hass_config_dir  # noqa: F401 - fixtures
from tests.ha.kit import STRIP, STRIP_FRAME, STRIP_LC, device, frame, isolate, make_entry, unload

ADOPTED = {"enabled": True, "mode": "Temperature", "_auto": True, "dir": "Heating"}


async def test_frames_during_setup_see_the_env_outlet_configuration(
        hass: HomeAssistant, monkeypatch: Any) -> None:
    """AUDIT-H9: mirror/env-outlet settings are applied before the listener starts."""
    hass.states.async_set("sensor.ext_t", "20.0", {"unit_of_measurement": "°C"})
    isolate(hass)
    entry = make_entry(options={
        "strip_sensors": {STRIP_LC: {"source": "external", "temp": "sensor.ext_t"}},
        "outlet_env": {STRIP_LC: {"3": ADOPTED}}})
    entry.add_to_hass(hass)
    forward = hass.config_entries.async_forward_entry_setups

    async def forward_with_a_reconnect(*args: Any, **kwargs: Any) -> Any:
        # A device that reconnects while the platforms are being set up (e.g. after a reload).
        link = await device(hass, entry, STRIP, STRIP_FRAME)
        frame(entry, link, "getConfigField", {"outlet": {"O3": {"modeType": 0, "mOnOff": 1}}})
        return await forward(*args, **kwargs)

    monkeypatch.setattr(hass.config_entries, "async_forward_entry_setups",
                        forward_with_a_reconnect)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("select.sf_ac5_outlet_3_mode").state == "Temperature"
    assert hass.states.get("select.sf_ac5_outlet_3_temp_device") is not None, (
        "the Temperature-mode entities of the env outlet were removed")
    await unload(hass, entry)
