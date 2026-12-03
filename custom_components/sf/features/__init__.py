"""Optional features and the small interface the HA layer uses to reach them.

Smart control, outlet environment modes, the external sensor mirror and the grow-plan projection
are part of the bridge and live in this package. Time-lapse and adaptive climate ("AI") are
optional features with their own modules (``features/timelapse``, ``features/ai``). The HA layer
registers their services, websocket commands and HTTP view (the contract) and delegates through
the protocols below. A feature module exposes ``async_setup_feature(hass, rt) -> <Feature>``;
when it is missing the delegates raise a translated ``feature_unavailable`` error.

Features talk to the bridge only through the runtime: ``rt.adapter.cached(mac, field)`` for the
values the hub decoded (the original ``ggs/ha/{mac}/{field}/state`` strings),
``rt.adapter.publish(mac, field, value)`` to feed an entity (e.g. ``ai_confidence``),
``rt.slots``/``rt.entities.display`` for slots and device names, ``rt.options`` for batched option
writes and ``rt.gate`` for any device command. Adaptive climate is set up only while
``ai_learn`` is on.
"""
from __future__ import annotations

import importlib
import logging
from collections.abc import Callable, Mapping, Sequence
from typing import TYPE_CHECKING, Any, Protocol

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)


class TimelapseFeature(Protocol):
    """Camera time-lapse instances (the original code, timelapse_http.py)."""

    async def async_start(self, tl_id: str | None, interval: int | None) -> None: ...
    async def async_stop(self, tl_id: str | None) -> None: ...
    async def async_set_interval(self, tl_id: str | None, interval: int) -> None: ...
    async def async_export(self, tl_id: str | None, session: str | None, fps: int | None,
                           name: str | None) -> None: ...
    async def async_configure(self, data: Mapping[str, Any]) -> None: ...
    async def async_clear(self, tl_id: str | None) -> None: ...
    async def async_remove(self, tl_id: str, delete_images: bool) -> None: ...
    # websocket sf/timelapse/* and the frame view
    def ws_list(self) -> Any: ...
    async def async_ws_sessions(self, tl_id: str | None) -> Any: ...
    async def async_ws_frames(self, tl_id: str | None, session: str | None) -> Any: ...
    async def async_ws_export_url(self, tl_id: str | None, session: str | None,
                                  name: str | None) -> Any: ...
    async def async_frame_file(self, entry_id: str, tl_id: str, session: str,
                               name: str) -> str | None: ...
    # status sensors sensor.sf_timelapse_<slug>
    def setup_sensors(self, add_entities: Callable[[Sequence[Any]], None]) -> None: ...
    async def async_start_all(self) -> None: ...
    def options_changed(self) -> None: ...
    async def async_unload(self) -> None: ...


class AiFeature(Protocol):
    """Adaptive climate learning."""

    async def async_learn(self, days: float | None) -> None: ...
    async def async_reseed(self, days: float | None) -> None: ...
    async def async_save_profile(self, name: str | None, panel: str | None) -> None: ...
    async def async_load_profile(self, name: str | None, profile_id: int | None,
                                 panel: str | None, replace: bool) -> None: ...
    async def async_delete_profile(self, name: str | None, profile_id: int | None) -> None: ...
    async def async_unload(self) -> None: ...


async def async_load_feature(hass: HomeAssistant, rt: SfRuntime, name: str) -> Any:
    """Import ``features.<name>`` and set it up; None when the module does not exist yet."""
    try:
        # Off the event loop: the first import of a feature (numpy for the AI) blocks for a while,
        # HA flags it as "blocking call to import_module inside the event loop" (live 21.11.2026).
        module = await hass.async_add_import_executor_job(importlib.import_module, f"{__name__}.{name}")
    except ModuleNotFoundError as err:
        if err.name and err.name.endswith(f"features.{name}"):
            return None
        raise
    setup = getattr(module, "async_setup_feature", None)
    if setup is None:
        return None
    try:
        return await setup(hass, rt)
    except Exception:  # an optional feature must never block the bridge
        _LOGGER.exception("Setting up the %s feature failed; continuing without it", name)
        return None
