"""Home Assistant diagnostics download (new; the original code had none)."""
from __future__ import annotations

from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.core import HomeAssistant

from .const import (
    CONF_CARD_OPTIONS,
    CONF_CLOUD_EMAIL,
    CONF_CLOUD_MQTT_PWD,
    CONF_CLOUD_MQTT_USER,
    CONF_CLOUD_NICK,
    CONF_CLOUD_TOKEN,
    CONF_CLOUD_USER_ID,
    CONF_STRIP_SENSORS,
)
from .runtime import SfConfigEntry

# Credentials + account identifiers never belong in a diagnostics download. async_redact_data
# matches keys exactly, so each cloud key is listed (the generic words catch nested wifi creds).
_REDACT = {"uid", "ssid", "password", "token", "email",
           CONF_CLOUD_TOKEN, CONF_CLOUD_USER_ID, CONF_CLOUD_MQTT_USER, CONF_CLOUD_MQTT_PWD,
           CONF_CLOUD_NICK, CONF_CLOUD_EMAIL}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: SfConfigEntry
                                             ) -> dict[str, Any]:
    rt = entry.runtime_data
    options = dict(entry.options or {})
    options.pop(CONF_CARD_OPTIONS, None)          # large and cosmetic
    devices: dict[str, Any] = {}
    hub = rt.hub
    for mac, (name, model) in rt.entities.display.items():
        session = hub.sessions.get(mac) if hub is not None else None
        devices[mac] = {
            "name": name, "model": model, "online": rt.adapter.device_online(mac),
            "connected": session is not None,
            "type": session.device_type.value if session and session.device_type else None,
            "evidence": sorted(session.detector.evidence) if session else [],
            "plan_active": bool(session.plan.active) if session else None,
            "values": {k[1]: v for k, v in sorted(rt.adapter.states.items()) if k[0] == mac},
        }
    return {
        "entry": {"data": dict(entry.data), "options": async_redact_data(options, _REDACT),
                  "strip_sensors": options.get(CONF_STRIP_SENSORS)},
        "runtime": {"allow_control": rt.allow_control, "keep_offline": rt.keep_offline,
                    "unit": rt.unit.value, "entities": len(rt.entities.registered),
                    "pruned": sorted(rt.entities.pruned)},
        "devices": async_redact_data(devices, _REDACT),
    }
