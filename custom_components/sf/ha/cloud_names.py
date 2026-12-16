"""Apply Spider Farmer cloud-account outlet names as HA entity name overrides.

A name the user has set in Home Assistant always wins. The cloud only names an
outlet whose registry name is unset, or is still the exact name the cloud itself
applied last time (tracked via the previously stored cloud names). A manual
rename is therefore never overwritten.
"""
from __future__ import annotations

import logging
from collections.abc import Mapping

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from ..const import DOMAIN

_LOGGER = logging.getLogger(__name__)
_SWITCH = "switch"


def _outlet_number(key: str) -> int | None:
    """``"O3"`` -> ``3``; anything else -> ``None``."""
    if len(key) >= 2 and key[0] == "O" and key[1:].isdigit():
        return int(key[1:])
    return None


def apply_cloud_outlet_names(
    hass: HomeAssistant,
    entry: ConfigEntry,
    names: Mapping[str, Mapping[str, str]] | None,
    previous: Mapping[str, Mapping[str, str]] | None = None,
) -> int:
    """Set outlet switch friendly names from ``names`` (``mac -> {"O1": name, ...}``).

    ``previous`` is the cloud names applied last time (same shape). An outlet whose
    current registry name is unset, equals the previous cloud name, or already equals
    the target is treated as cloud-managed and (re)named; any other name is the user's
    and is left untouched. Returns the number of entities renamed.
    """
    reg = er.async_get(hass)
    previous = previous or {}
    renamed = 0
    for mac, outlets in (names or {}).items():
        if not isinstance(outlets, Mapping):
            continue
        prev_outlets = previous.get(mac, {}) or {}
        for key, target in outlets.items():
            n = _outlet_number(key)
            if n is None or not isinstance(target, str) or not target.strip():
                continue
            target = target.strip()
            entity_id = reg.async_get_entity_id(_SWITCH, DOMAIN, f"ggs_{mac}_outlet_{n}")
            if entity_id is None:
                continue
            entry_obj = reg.async_get(entity_id)
            current = entry_obj.name if entry_obj else None
            if current in (None, prev_outlets.get(key), target):
                if current != target:
                    reg.async_update_entity(entity_id, name=target)
                    renamed += 1
            # else: a name the user set in HA — leave it (user precedence).
    # Revert names the cloud set before but no longer provides (e.g. after logout),
    # unless the user has since changed them.
    for mac, prev_outlets in previous.items():
        current_outlets = (names or {}).get(mac, {}) or {}
        for key, prev_name in prev_outlets.items():
            if key in current_outlets or not prev_name:
                continue
            n = _outlet_number(key)
            if n is None:
                continue
            entity_id = reg.async_get_entity_id(_SWITCH, DOMAIN, f"ggs_{mac}_outlet_{n}")
            if entity_id is None:
                continue
            entry_obj = reg.async_get(entity_id)
            if entry_obj and entry_obj.name == prev_name:
                reg.async_update_entity(entity_id, name=None)   # back to the default name
                renamed += 1
    if renamed:
        _LOGGER.debug("Applied %d cloud outlet name(s)", renamed)
    return renamed
