"""binary_sensor platform of Spider Farmer Bridge; entity classes are in ha/platforms."""
from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .ha.platforms import async_setup_platform
from .runtime import SfConfigEntry


async def async_setup_entry(hass: HomeAssistant, entry: SfConfigEntry,
                            async_add_entities: AddEntitiesCallback) -> None:
    await async_setup_platform(hass, entry, async_add_entities, "binary_sensor")
