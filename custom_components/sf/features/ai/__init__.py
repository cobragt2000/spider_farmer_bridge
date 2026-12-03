"""Adaptive climate ("AI"): observe-only learning of how each tent's devices move the climate.

Entry point for the HA layer (``features.async_load_feature(hass, rt, "ai")``)::

    feature = await async_setup_feature(hass, rt) # -> AdaptiveClimate (features.AiFeature)

It opens ``/config/sf/ai_store.db`` when ``ai_store`` is on, starts the learning/capture/purge
timers and publishes each panel's result as the hub field ``ai_confidence`` through
``rt.adapter.publish(mac, "ai_confidence", <json>)``; the HA layer's ``SfAiSensor`` turns it into
``sensor.sf_<slot>_ai_confidence``. Services delegate to ``async_learn``, ``async_reseed``,
``async_save_profile``, ``async_load_profile``, ``async_delete_profile``; ``async_unload`` stops
everything. It never sends a device command.

Modules: ``model`` (rate-model fit, honest uncertainty), ``thermal`` (two-store heat model),
``readiness`` (step responses, multi-horizon self-test), ``series`` (history and effort
encoding), ``classify`` (inputs), ``learn`` (result shape, heat model glue, combined confidence),
``window`` (sliding-window fit), ``store`` (SQLite schema v3), ``source`` (registry + hub state),
``passes`` (per-panel passes), ``feature`` (lifecycle, hourly timer, services).
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from .feature import AdaptiveClimate, async_create

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from ...runtime import SfRuntime


async def async_setup_feature(hass: HomeAssistant, rt: SfRuntime) -> AdaptiveClimate:
    return await async_create(hass, rt)


__all__ = ["AdaptiveClimate", "async_setup_feature"]
