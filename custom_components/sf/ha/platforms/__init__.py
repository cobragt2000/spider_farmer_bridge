"""Entity classes per platform and the shared ``async_setup_entry`` of the root platform modules."""
from __future__ import annotations

from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .light_fan import make_fan, make_light
from .number import make_number, make_select
from .sensor import make_sensor
from .update import make_update
from .simple import make_binary_sensor, make_button, make_switch, make_text

if TYPE_CHECKING:
    from ...runtime import SfConfigEntry
    from ..descriptions import SfEntityDescription

FACTORIES: dict[str, Callable[[Any, Any], Any]] = {
    "sensor": make_sensor, "binary_sensor": make_binary_sensor, "switch": make_switch,
    "number": make_number, "select": make_select, "text": make_text, "light": make_light,
    "fan": make_fan, "button": make_button, "update": make_update,
}


async def async_setup_platform(hass: HomeAssistant, entry: SfConfigEntry,
                               async_add_entities: AddEntitiesCallback, platform: str) -> None:
    """Register this platform's adder with the entry's entity manager (bus.platform_ready)."""
    rt = entry.runtime_data
    make = FACTORIES[platform]

    @callback
    def _add(defs: list[SfEntityDescription]) -> None:
        async_add_entities([make(rt, d) for d in defs])

    rt.entities.platform_ready(platform, _add)
    if platform == "sensor" and rt.features.timelapse is not None:
        rt.features.timelapse.setup_sensors(async_add_entities)
