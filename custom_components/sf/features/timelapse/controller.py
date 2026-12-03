"""One time-lapse instance: capture loop, persisted intent, export.

Kept: wall-clock aligned captures with retry back-off, per-camera serialisation, optional overlay
(burned with Pillow and/or written to the ``_env.jsonl`` sidecar), retention, resume of the same
session after a restart from ``.storage/sf_timelapse_<entry>_<tl_id>``, ffmpeg export.

Changed (M6/M7/Low):
- the camera, the climate readings and the task runner are injected; the per-camera locks are an
  object owned by the feature (original: module-level ``_CAMERA_LOCKS``);
- the overlay reads hub state through a :data:`ClimateReader`, not ``sensor.sf_<panel>_*``;
- an interval override (``timelapse_start``/``timelapse_set_interval``) is persisted next to
  ``{capturing, session}`` and reported as ``interval_s``; a resume keeps it;
- ``timelapse_configure`` does not restart a capture the user stopped;
- schedules are DST-safe (``schedule.py``, the repeated fall-back hour is captured once so frame
  names stay unique); frame and session names use HA's time zone;
- retention runs at most hourly instead of after every frame and also prunes the sidecar (exports are never deleted);
- ffmpeg has a timeout and is killed on unload.
"""
from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Awaitable, Callable, Coroutine, Mapping
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_track_point_in_time
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from ...const import TIMELAPSE_STORE_PREFIX
from . import export, files
from .config import MIN_INTERVAL_S, InstanceConfig, capture_allowed
from .overlay import READING_FIELDS, burn_items, day_number, format_reading, overlay_items
from .schedule import next_capture

if TYPE_CHECKING:
    from asyncio import Task

_LOGGER = logging.getLogger(__name__)

# (panel slot, hub field) -> (state, unit) as the panel's sensor shows it, or None.
ClimateReader = Callable[[str, str], tuple[str, str] | None]
# panel slot -> True (lights on / day), False (lights off / night) or None (can't tell).
DayReader = Callable[[str], bool | None]
# (hass, camera entity_id) -> JPEG bytes.
Snapshot = Callable[[HomeAssistant, str], Awaitable[bytes]]
# (coroutine, name) -> task; owned by the config entry in production.
Spawn = Callable[[Coroutine[Any, Any, Any], str], "Task[Any]"]

CAMERA_TIMEOUT_S = 15       # async_get_image's own timeout
CAPTURE_TIMEOUT_S = 20      # hard outer bound: a broken stream can hang
SWEEP_EVERY_S = 3600.0      # retention is in days; hourly is plenty
STORE_VERSION = 1


async def camera_snapshot(hass: HomeAssistant, camera: str) -> bytes:
    """The camera's current image. Imported lazily: the camera component pulls in native deps."""
    from homeassistant.components.camera import async_get_image  # noqa: PLC0415

    image = await async_get_image(hass, camera, timeout=CAMERA_TIMEOUT_S)
    return bytes(image.content or b"")


class CameraLocks:
    """One lock per camera: sibling lapses of one feed queue instead of colliding."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}

    def get(self, camera: str) -> asyncio.Lock:
        lock = self._locks.get(camera)
        if lock is None:
            lock = self._locks[camera] = asyncio.Lock()
        return lock

    def clear(self) -> None:
        self._locks.clear()


class TimelapseController:
    """Capture controller of one instance (tl_id)."""

    def __init__(self, hass: HomeAssistant, entry_id: str, tl_id: str, *,
                 config: Callable[[], Mapping[str, Any] | None], locks: CameraLocks,
                 climate: ClimateReader | None = None, snapshot: Snapshot = camera_snapshot,
                 notify: Callable[[], None] | None = None, spawn: Spawn | None = None,
                 day: DayReader | None = None) -> None:
        self.hass = hass
        self.entry_id = entry_id
        self.tl_id = tl_id
        self._config = config
        self._locks = locks
        self._climate = climate
        self._day = day
        self._snapshot = snapshot
        self._notify_cb = notify
        self._spawn_cb = spawn
        self._tasks: set[Task[Any]] = set()
        self._unsub: CALLBACK_TYPE | None = None
        self._interval_override: int | None = None
        self._next_when: datetime | None = None
        self._capturing = False
        self._user_stopped = False       # the persisted intent says "stopped by the user"
        self._session: str | None = None
        self._frame_count = 0
        self._last_capture: datetime | None = None
        self._last_error: str | None = None
        self._fail_count = 0
        self._busy = False
        self._export_running = False
        self._last_export: dict[str, str] | None = None
        self._last_export_error: str | None = None
        self._last_sweep: float | None = None
        self._swept_retention: int | None = None
        self._store: Store[dict[str, Any]] = Store(
            hass, STORE_VERSION, f"{TIMELAPSE_STORE_PREFIX}{entry_id}_{tl_id}")

    # ── configuration ───────────────────────────────────────────────────────

    @property
    def cfg(self) -> InstanceConfig:
        """Read live from the options on every use."""
        return InstanceConfig(self.tl_id, self._config())

    @property
    def name(self) -> str:
        return self.cfg.name

    @property
    def label(self) -> str:
        return self.cfg.label

    @property
    def camera(self) -> str:
        return self.cfg.camera

    @property
    def root(self) -> str:
        return self.cfg.root

    @property
    def capturing(self) -> bool:
        return self._capturing

    @property
    def session(self) -> str | None:
        return self._session

    def effective_interval(self) -> int:
        return max(MIN_INTERVAL_S, int(self._interval_override or self.cfg.interval))

    # ── tasks and notifications ─────────────────────────────────────────────

    def _spawn(self, coro: Coroutine[Any, Any, Any], name: str) -> None:
        task = (self._spawn_cb(coro, name) if self._spawn_cb is not None
                else self.hass.async_create_task(coro, name))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    @callback
    def _notify(self) -> None:
        if self._notify_cb is not None:
            self._notify_cb()

    def _cancel_timer(self) -> None:
        if self._unsub is not None:
            self._unsub()
            self._unsub = None

    # ── lifecycle ───────────────────────────────────────────────────────────

    async def async_start(self, session: str | None = None, interval: int | None = None,
                          resume: bool = False) -> bool:
        """Begin or resume a session. ``resume`` keeps the interval override."""
        if session is not None and not files.is_session(session):
            _LOGGER.warning("Time-lapse: ignoring invalid session %r (expected YYYYMMDD-HHMMSS)",
                            session)
            session = None
        cfg = self.cfg
        if not cfg.camera:
            self._last_error = "no_camera"
            self._notify()
            return False
        self._cancel_timer()
        if resume and not session:
            sessions = await self.hass.async_add_executor_job(files.list_sessions, cfg.root)
            session = sessions[0]["session"] if sessions else None
        self._session = session or dt_util.now().strftime(files.SESSION_FMT)
        existing = await self.hass.async_add_executor_job(files.list_frames, cfg.root,
                                                          self._session)
        self._frame_count = len(existing)
        self._last_error = None
        if interval:
            self._interval_override = int(interval)
        elif not resume:
            self._interval_override = None
        self._capturing = True
        self._user_stopped = False
        # Align off: an explicit start grabs a frame now; a resume never does.
        if not cfg.align and not resume:
            self._spawn(self._tick(), f"sf-timelapse-{self.tl_id}-first")
        nxt = self._schedule()
        _LOGGER.info("Time-lapse %s: cam=%s dir=%s every %ss session=%s first=%s",
                     "resumed" if resume else "started", cfg.camera, cfg.root,
                     self.effective_interval(), self._session, nxt.isoformat() if nxt else "?")
        await self._persist()
        self._notify()
        return True

    @callback
    def _schedule(self, retry: bool = False) -> datetime | None:
        """(Re)arm the one-shot timer: next boundary, or soon after a failure."""
        self._cancel_timer()
        if not self._capturing:
            return None
        local = dt_util.now()
        secs = self.effective_interval()
        cfg = self.cfg
        when = next_capture(local.astimezone(UTC), local.tzinfo, secs, align=cfg.align,
                            offset=cfg.align_offset(secs), retry=retry,
                            fail_count=self._fail_count)
        self._next_when = when
        self._unsub = async_track_point_in_time(self.hass, self._fire, when)
        return when

    async def _fire(self, _now: datetime) -> None:
        """Capture, then always re-arm, even when the tick crashed."""
        self._unsub = None
        try:
            await self._tick()
        except Exception:  # a tick must never kill the loop
            self._last_error = "tick crashed"
            _LOGGER.exception("Time-lapse tick crashed (%s)", self.tl_id)
        finally:
            if self._capturing:
                self._schedule(retry=bool(self._last_error))

    async def async_stop(self, _notify: bool = True) -> None:
        """Explicit stop: cancel and clear the persisted intent."""
        self._cancel_timer()
        self._capturing = False
        self._user_stopped = True
        self._next_when = None
        await self._persist()
        if _notify:
            self._notify()

    async def async_set_interval(self, interval: int) -> None:
        if self._capturing:
            await self.async_start(session=self._session, interval=interval)

    async def async_apply_config(self, *, explicit_enable: bool = False,
                                 interval_changed: bool = False) -> None:
        """Match capture to the options after ``timelapse_configure``.

        A capture the user stopped stays stopped unless the call itself enables it (the original code restarted it whenever the stored ``enabled`` flag was on, Low). A new base
        interval replaces an override.
        """
        cfg = self.cfg
        if interval_changed:
            self._interval_override = None
        if not (cfg.enabled and cfg.camera):
            await self.async_stop()
        elif self._capturing or explicit_enable or not self._user_stopped:
            await self.async_start(resume=True)
        else:
            self._notify()

    async def async_clear(self) -> int:
        """Delete every frame, sidecar and export; a running capture goes on in a new session."""
        was = self._capturing
        self._cancel_timer()
        self._capturing = False
        self._next_when = None
        removed = 0
        try:
            removed = await self.hass.async_add_executor_job(files.clear_frames, self.cfg.root)
        except OSError as err:
            self._last_error = str(err)[:200]
            _LOGGER.warning("Time-lapse clear failed (%s): %s", self.tl_id, err)
        self._session = None
        self._frame_count = 0
        self._last_capture = None
        self._last_export = None
        self._last_export_error = None
        await self._persist()
        if was:
            await self.async_start(interval=self._interval_override)
        else:
            self._notify()
        _LOGGER.info("Time-lapse %s: cleared %d frame(s)", self.tl_id, removed)
        return removed

    @callback
    def cancel(self) -> None:
        """Synchronous teardown; keeps the persisted intent so the next boot resumes."""
        self._cancel_timer()
        self._capturing = False
        self._next_when = None

    async def async_shutdown(self) -> None:
        """Unload: cancel the timer and any running export (kills ffmpeg). Does not persist."""
        self.cancel()
        tasks = list(self._tasks)
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    async def async_delete_store(self) -> None:
        try:
            await self._store.async_remove()
        except OSError:
            _LOGGER.debug("time-lapse store of %s not removed", self.tl_id, exc_info=True)

    async def _persist(self) -> None:
        """``{capturing, session}``, plus ``interval`` while overridden."""
        data: dict[str, Any] = {"capturing": self._capturing, "session": self._session}
        if self._interval_override:
            data["interval"] = self._interval_override
        try:
            await self._store.async_save(data)
        except OSError:  # persistence is best effort
            _LOGGER.debug("time-lapse store of %s not saved", self.tl_id, exc_info=True)

    async def async_restore(self) -> None:
        """Boot: resume the persisted session; first boot follows ``enabled``."""
        try:
            data = await self._store.async_load() or {}
        except (OSError, ValueError):
            data = {}
        if not isinstance(data, dict):
            data = {}
        if "capturing" in data:
            want = bool(data["capturing"])
            self._user_stopped = not want
        else:
            want = self.cfg.enabled
        try:
            override = int(data.get("interval") or 0) or None
        except (TypeError, ValueError):
            override = None
        self._interval_override = override
        if want and self.cfg.camera:
            await self.async_start(session=data.get("session"), interval=override, resume=True)

    # ── capture ─────────────────────────────────────────────────────────────

    def _env_readings(self, cfg: InstanceConfig) -> dict[str, str]:
        """Formatted readings of the overlay panel (original, via the hub state)."""
        panel = cfg.overlay_panel
        if not panel or self._climate is None:
            return {}
        out: dict[str, str] = {}
        for key, fld in READING_FIELDS:
            reading = self._climate(panel, fld)
            if reading is None or reading[0] in ("unknown", "unavailable", ""):
                continue
            out[key] = format_reading(*reading)
        return out

    def _window_open(self, cfg: InstanceConfig) -> bool:
        """Whether the day/night capture window is open right now (fail-open)."""
        window = cfg.capture_window
        if window == "all":
            return True
        is_day = self._day(cfg.overlay_panel) if (self._day and cfg.overlay_panel) else None
        return capture_allowed(window, is_day)

    async def _tick(self, _now: datetime | None = None) -> None:
        """One capture."""
        if self._busy or not self._capturing:
            return
        cfg = self.cfg
        if not self._window_open(cfg):
            # Outside the day/night window: skip quietly (no frame, no error); the timer re-arms.
            self._notify()
            return
        self._busy = True
        try:
            async with self._locks.get(cfg.camera):
                content = await asyncio.wait_for(self._snapshot(self.hass, cfg.camera),
                                                 timeout=CAPTURE_TIMEOUT_S)
            if not content:
                raise ValueError("empty image")
            session_dir = os.path.join(cfg.root, self._session or "session")
            local = dt_util.now()
            stamp = local.strftime(files.SESSION_FMT)
            readings = self._env_readings(cfg) if cfg.overlay else {}
            if cfg.overlay:
                day = day_number(self._session, stamp)
                if day:
                    readings = {**readings, "day": str(day)}
            if cfg.overlay and cfg.overlay_burn:
                items = overlay_items(readings, stamp, cfg.overlay_fields, cfg.overlay_grouped,
                                      cfg.overlay_pos, orient=cfg.overlay_orient,
                                      labels=cfg.overlay_labels, lang=self.hass.config.language)
                if items:
                    content = await self.hass.async_add_executor_job(
                        burn_items, content, items, cfg.overlay_color, cfg.overlay_font)
            await self.hass.async_add_executor_job(
                files.write_frame, session_dir, stamp + files.FRAME_EXT, content)
            if cfg.overlay and readings:
                await self.hass.async_add_executor_job(files.write_env, session_dir, stamp,
                                                       readings)
            self._frame_count += 1
            self._last_capture = local.replace(tzinfo=None)   # original: naive local time
            self._last_error = None
            self._fail_count = 0
        except Exception as err:  # every capture failure shows on the entity
            self._fail_count += 1
            self._last_error = str(err)[:200] or err.__class__.__name__
            _LOGGER.warning("Time-lapse capture failed (cam=%s, attempt %d): %s",
                            cfg.camera, self._fail_count, err)
        finally:
            self._busy = False
            await self._maybe_sweep(cfg)
            self._notify()

    async def _maybe_sweep(self, cfg: InstanceConfig) -> None:
        """Retention at most every SWEEP_EVERY_S, and right after the retention changed."""
        mono = time.monotonic()
        days = cfg.retention_days
        if (self._last_sweep is not None and days == self._swept_retention
                and mono - self._last_sweep < SWEEP_EVERY_S):
            return
        self._last_sweep = mono
        self._swept_retention = days
        try:
            await self.hass.async_add_executor_job(files.sweep_retention, cfg.root, days,
                                                   time.time())
        except OSError:  # cleanup never breaks capture
            _LOGGER.debug("time-lapse retention sweep failed", exc_info=True)

    # ── export ──────────────────────────────────────────────────────────────

    async def async_export(self, session: str | None = None, fps: int | None = None,
                           name: str | None = None) -> bool:
        """Start an ffmpeg export in the background."""
        if self._export_running:
            return False
        sess = session or self._session
        if not sess:
            sessions = await self.hass.async_add_executor_job(files.list_sessions, self.cfg.root)
            sess = sessions[0]["session"] if sessions else None
        if not sess or not files.is_session(sess):
            self._last_export_error = "no_session"
            self._notify()
            return False
        self._export_running = True
        self._last_export_error = None
        self._notify()
        self._spawn(self._run_export(sess, int(fps or 15), name), f"sf-timelapse-{self.tl_id}-mp4")
        return True

    async def _run_export(self, session: str, fps: int, name: str | None) -> None:
        root = self.cfg.root
        try:
            sdir = os.path.join(root, session)
            frames = await self.hass.async_add_executor_job(files.list_frames, root, session)
            if not frames:
                raise ValueError("no frames to export")
            out_name = files.safe_mp4_name(name) or f"timelapse_{session}.mp4"
            out_path = os.path.join(sdir, out_name)
            args = await self.hass.async_add_executor_job(export.ffmpeg_args, sdir, fps, out_path)
            await export.run_ffmpeg(args, export.export_timeout(len(frames)))
            if not await self.hass.async_add_executor_job(os.path.isfile, out_path):
                raise RuntimeError("ffmpeg produced no output file")
            self._last_export = {"session": session, "name": out_name}
            self._last_export_error = None
            _LOGGER.info("Time-lapse export done: %s", out_path)
        except asyncio.CancelledError:
            self._last_export_error = "cancelled"
            raise
        except Exception as err:  # every export failure shows on the entity
            self._last_export_error = str(err)[:300]
            _LOGGER.warning("Time-lapse export failed: %s", err)
        finally:
            self._export_running = False
            self._notify()

    # ── status ──────────────────────────────────────────────────────────────

    def status(self) -> dict[str, Any]:
        """The status sensor's attributes; same keys as original."""
        cfg = self.cfg
        return {
            "tl_id": self.tl_id,
            "name": cfg.name,
            "label": cfg.label,
            "capturing": self._capturing,
            "camera": cfg.camera,
            "storage_dir": cfg.root,
            "session": self._session,
            "interval_s": self.effective_interval(),
            "retention_days": cfg.retention_days,
            "frame_count": self._frame_count,
            "last_capture": self._last_capture.isoformat() if self._last_capture else None,
            "last_error": self._last_error,
            "export_running": self._export_running,
            "last_export": self._last_export,
            "last_export_error": self._last_export_error,
            "overlay": cfg.overlay,
            "overlay_burn": cfg.overlay_burn,
            "overlay_panel": cfg.overlay_panel,
            "overlay_fields": cfg.overlay_fields,
            "overlay_color": cfg.overlay_color,
            "overlay_grouped": cfg.overlay_grouped,
            "overlay_pos": cfg.overlay_pos,
            "overlay_orient": cfg.overlay_orient,
            "overlay_labels": cfg.overlay_labels,
            "overlay_font": cfg.overlay_font,
            "align": cfg.align,
            "daily_at": cfg.daily_at,
            "capture_window": cfg.capture_window,
            "window_open": None if cfg.capture_window == "all" else self._window_open(cfg),
            "next_capture": self._next_when.isoformat() if self._next_when else None,
        }
