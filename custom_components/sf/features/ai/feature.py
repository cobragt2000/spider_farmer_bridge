"""The adaptive-climate feature of one entry: store, timers and the five ``sf.ai_*`` services.

Port of the AI parts of original (setup, timers) and (services).
Kept: first pass 20 s after setup; with the store on, capture every 5 s and a purge 10 s after
setup and daily when the retention is positive; the services log a warning (no error) when the
store is off, exactly.

Changed ("Adaptive climate: hourly refit"): the learning pass runs hourly instead of
every 15 s (skipped right after a forced pass). The tent's fast time constant is ~25 min, so a
15-s refit cost ~100x the CPU for nothing (F7); the services still force a pass.

Changed ("Adaptive climate"): old ``.storage/sf_ai_model_*`` files (written until
3.20.51, never read since) are deleted once at setup; ``ai_learn(days)`` keeps its window
(passes.py). Everything the original code hung on the bus object belongs to this object and ends with
the entry.
"""
from __future__ import annotations

import glob
import logging
import os
import time
from collections.abc import Sequence
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.util import dt as dt_util

from ...const import AI_STORE_FILE, DOMAIN, SF_DIR
from .passes import CAPTURE_POLL_S, FAST_REFIT_S, Learner
from .source import HubView
from .store import AiStore

if TYPE_CHECKING:
    from ...runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

LIVE_S = FAST_REFIT_S   # tick period; per-panel refit cadence (hourly, or ~5 min on the
#                         "I want it now" learn level) is gated inside Learner.learn_all
CONTROL_POLL_S = 2.0    # observe-only shadow-plan recompute cadence (live Control refresh),
#                         decoupled from the model refit and from the 5-s store capture
FIRST_PASS_S = 20.0     #
FIRST_PURGE_S = 10.0    #
PURGE_EVERY = timedelta(hours=24)
VACUUM_SHARE = 0.25     # VACUUM after a purge that removed at least this share of the rows


def remove_old_model_files(storage_dir: str) -> int:
    """Delete the original ``.storage/sf_ai_model_<slot>`` caches (never read since 3.20.52).

    A variant (variant.py) only looks for its own domain's files: the original running beside it
    (3.19.x) still reads and writes ``sf_ai_model_*``.
    """
    n = 0
    for path in glob.glob(os.path.join(storage_dir, f"{DOMAIN}_ai_model_*")):
        try:
            os.remove(path)
            n += 1
        except OSError:
            pass
    return n


class AdaptiveClimate:
    """Implements :class:`~custom_components.sf.features.AiFeature`."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime, store: AiStore | None,
                 zones: list[Any], retention_days: float,
                 panels: Sequence[str] = ()) -> None:
        self.hass = hass
        self.rt = rt
        self.store = store
        self.retention_days = retention_days
        self.view = HubView(hass, rt)
        self.learner = Learner(hass, self.view, store, zones, self._publish, panels)
        self._unsubs: list[CALLBACK_TYPE] = []

    @callback
    def _publish(self, mac: str, payload: str) -> None:
        self.rt.adapter.publish(mac, "ai_confidence", payload)

    def _spawn(self, coro: Any, name: str) -> None:
        self.rt.entry.async_create_background_task(self.hass, coro, name)

    # ── lifecycle ──────────────────────────────────────────────────────────

    def start(self) -> None:
        """Timers of original, owned by this feature."""

        @callback
        def _tick(_now: Any = None) -> None:
            now = time.monotonic()
            last = self.learner.last_fit_mono
            if last and (now - last) < LIVE_S / 2:
                return                  # a forced pass (service) ran less than half a period ago
            self.learner.last_fit_mono = now
            self._spawn(self.learner.learn_all(), "sf-ai-learn")

        self._unsubs.append(async_call_later(self.hass, FIRST_PASS_S, _tick))
        self._unsubs.append(async_track_time_interval(self.hass, _tick,
                                                      timedelta(seconds=LIVE_S)))

        @callback
        def _control(_now: Any = None) -> None:
            self._spawn(self.learner.control_live(), "sf-ai-control")

        self._unsubs.append(async_track_time_interval(self.hass, _control,
                                                      timedelta(seconds=CONTROL_POLL_S)))
        if self.store is None:
            return

        @callback
        def _capture(_now: Any = None) -> None:
            self._spawn(self.learner.capture(), "sf-ai-capture")

        self._unsubs.append(async_track_time_interval(self.hass, _capture,
                                                      timedelta(seconds=CAPTURE_POLL_S)))
        if self.retention_days > 0:

            @callback
            def _purge(_now: Any = None) -> None:
                self._spawn(self.async_purge(), "sf-ai-purge")

            self._unsubs.append(async_call_later(self.hass, FIRST_PURGE_S, _purge))
            self._unsubs.append(async_track_time_interval(self.hass, _purge, PURGE_EVERY))

    async def async_purge(self) -> int:
        """Drop rows older than the retention."""
        store = self.store
        if store is None or store.closed or self.retention_days <= 0:
            return 0
        before = dt_util.utcnow().timestamp() - self.retention_days * 86400.0

        def _purge() -> int:
            rows = int(store.stats()["rows"])
            removed = store.purge(before)
            if rows and removed >= VACUUM_SHARE * rows:
                store.vacuum()          # M2: a first purge of a big store also frees the disk
            return removed

        return int(await self.hass.async_add_executor_job(_purge))

    async def async_unload(self) -> None:
        self.learner.closed = True
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        if self.store is not None:
            await self.hass.async_add_executor_job(self.store.close)

    # ── services ──────────────────────────

    async def async_learn(self, days: float | None) -> None:
        """Fire and forget, so the card's button never hangs."""
        self._spawn(self.learner.learn_all(float(days or 0) or None, now=True),
                    "sf-ai-learn-service")

    async def async_reseed(self, days: float | None) -> None:
        """Wipe every panel's samples; profiles are kept.
        ``days`` is accepted and ignored."""
        if self.store is None:
            _LOGGER.warning("sf.ai_reseed: the durable AI store is off — enable it in the "
                            "integration options first")
            return
        self._spawn(self._reseed(), "sf-ai-reseed")

    async def _reseed(self) -> None:
        store = self.store
        assert store is not None
        removed = 0
        try:
            removed = await self.hass.async_add_executor_job(store.reset, None)
        except Exception:
            _LOGGER.exception("sf ai_clean: store reset failed")
        self.learner.forget_capture_state()
        _LOGGER.info("sf ai_clean: wiped %s rows — starting over; saved profiles kept", removed)
        await self.learner.learn_all(force=True)

    async def async_save_profile(self, name: str | None, panel: str | None) -> None:
        store = self.store
        if store is None:
            _LOGGER.warning("sf.ai_save_profile: the durable AI store is off")
            return
        name = str(name or "").strip()
        if not name:
            _LOGGER.warning("sf.ai_save_profile: a profile name is required")
            return
        target = self.learner.target_panel(panel)
        meta = self.learner.profile_meta(target)
        await self.hass.async_add_executor_job(store.save_profile, name, target, meta)
        _LOGGER.info("sf.ai_save_profile: saved '%s' from panel %s", name, target)
        await self.learner.learn_all(force=True)

    async def async_load_profile(self, name: str | None, profile_id: int | None,
                                 panel: str | None, replace: bool) -> None:
        store = self.store
        if store is None:
            _LOGGER.warning("sf.ai_load_profile: the durable AI store is off")
            return
        target = self.learner.target_panel(panel)
        pid = profile_id
        if pid is None:
            profs = await self.hass.async_add_executor_job(store.list_profiles)
            match = next((p for p in profs if p["name"] == str(name or "")), None)
            pid = match["id"] if match else None
        if pid is None:
            _LOGGER.warning("sf.ai_load_profile: profile not found")
            return
        added = await self.hass.async_add_executor_job(store.load_profile, int(pid), target,
                                                       bool(replace))
        _LOGGER.info("sf.ai_load_profile: loaded profile %s into %s (+%s rows, replace=%s)",
                     pid, target, added, replace)
        await self.learner.learn_all(force=True)

    async def async_delete_profile(self, name: str | None, profile_id: int | None) -> None:
        store = self.store
        if store is None:
            return
        if profile_id is None:
            await self.hass.async_add_executor_job(store.delete_profile_by_name, str(name or ""))
        else:
            await self.hass.async_add_executor_job(store.delete_profile, int(profile_id))
        await self.learner.learn_all(force=True)


async def async_create(hass: HomeAssistant, rt: SfRuntime) -> AdaptiveClimate:
    """Open the store (when requested) and start the timers."""
    enabled, store_on, retention, zones = rt.ai_settings(rt.setup_config)
    panels = rt.ai_panels(rt.setup_config)
    await hass.async_add_executor_job(remove_old_model_files, hass.config.path(".storage"))
    store: AiStore | None = None
    if enabled and store_on:
        db_dir = hass.config.path(SF_DIR)
        db_path = hass.config.path(SF_DIR, AI_STORE_FILE)
        legacy_unit = hass.config.units.temperature_unit

        def _open() -> AiStore:
            os.makedirs(db_dir, exist_ok=True)
            return AiStore(db_path, legacy_temp_unit=legacy_unit)

        try:
            store = await hass.async_add_executor_job(_open)
        except Exception:
            _LOGGER.exception("sf ai_store: could not open durable store; using recorder")
            store = None
    feature = AdaptiveClimate(hass, rt, store, zones, retention if store is not None else 0.0,
                              panels)
    if enabled:
        feature.start()
    return feature
