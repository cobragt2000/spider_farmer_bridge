"""Settings notice (a Repairs issue) for newer controller firmware.

Home Assistant lists an update on its Settings page only when it can install it, and this
integration never flashes firmware. A Repairs issue is shown there without an automation. The
version is part of the issue id, so a notice the user ignored stays ignored for that version and
the next version is announced again.
"""
from __future__ import annotations

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir

from ..const import DOMAIN

_PREFIX = "firmware_update_"
LEARN_MORE = "https://github.com/cobragt2000/spider_farmer_bridge/wiki/Firmware-Compatibility"


@callback
def show(hass: HomeAssistant, mac: str, name: str, installed: str, latest: str) -> None:
    """Announce ``latest`` for this device, in place of any older version's notice."""
    issue_id = f"{_PREFIX}{mac}_{latest}"
    clear(hass, mac, keep=issue_id)
    ir.async_create_issue(
        hass, DOMAIN, issue_id, is_fixable=False, severity=ir.IssueSeverity.WARNING,
        learn_more_url=LEARN_MORE, translation_key="firmware_update",
        translation_placeholders={"name": name, "installed": installed, "latest": latest})


@callback
def clear(hass: HomeAssistant, mac: str | None = None, keep: str | None = None) -> None:
    """Remove the notices of one device, or of every device."""
    prefix = _PREFIX if mac is None else f"{_PREFIX}{mac}_"
    for domain, issue_id in list(ir.async_get(hass).issues):
        if domain == DOMAIN and issue_id.startswith(prefix) and issue_id != keep:
            ir.async_delete_issue(hass, DOMAIN, issue_id)
