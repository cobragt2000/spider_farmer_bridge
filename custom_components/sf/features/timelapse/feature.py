"""The time-lapse feature of one config entry: instances, services, websocket, frame files.

Implements ``features.TimelapseFeature``. Ports original ``TimelapseManager``,
the seven service handlers, the websocket commands and the frame lookup
of timelapse_http.py, and the sensor platform's add/remove logic. The HA layer
registers the services, websocket commands and the view (ha/services.py, ha/timelapse_api.py)
and calls into this object.

Listener lists are owned by this object (original: global dispatcher signals
``sf_timelapse_update_*``/``sf_timelapse_instances_*``), so nothing survives an unload.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Coroutine, Mapping, Sequence
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback

from ...const import CONF_TIMELAPSE_INSTANCES, TIMELAPSE_BLOCKED_ROOTS, slug_timelapse_id
from ...variant import TIMELAPSE_VIEW_URL
from . import files
from .config import merge_configure
from .controller import (
    CameraLocks,
    ClimateReader,
    DayReader,
    Snapshot,
    TimelapseController,
    camera_snapshot,
)
from .sensor import SfTimelapseSensor

if TYPE_CHECKING:
    from asyncio import Task

_LOGGER = logging.getLogger(__name__)

FRAME_URL = TIMELAPSE_VIEW_URL       # /api/sf_timelapse/{entry_id}/{tl_id}/{session}/{name}
SIGN_TTL = timedelta(minutes=10)
# (hass, path, ttl) -> signed path (homeassistant.components.http.auth.async_sign_path).
SignPath = Callable[[HomeAssistant, str, timedelta], str]
Listener = Callable[[], None]


def _default_sign(hass: HomeAssistant, path: str, ttl: timedelta) -> str:
    from homeassistant.components.http.auth import async_sign_path  # noqa: PLC0415

    return async_sign_path(hass, path, ttl)


class Timelapse:
    """Controllers per instance plus the API the HA layer delegates to."""

    def __init__(self, hass: HomeAssistant, entry_id: str, *,
                 options: Callable[[], Mapping[str, Any]],
                 write_instances: Callable[[dict[str, Any]], None],
                 climate: ClimateReader | None = None, snapshot: Snapshot = camera_snapshot,
                 spawn: Callable[[Coroutine[Any, Any, Any], str], Task[Any]] | None = None,
                 sign_path: SignPath = _default_sign, day: DayReader | None = None) -> None:
        self.hass = hass
        self.entry_id = entry_id
        self._options = options
        self._write_instances = write_instances
        self._climate = climate
        self._day = day
        self._snapshot = snapshot
        self._spawn_cb = spawn
        self._sign = sign_path
        self.locks = CameraLocks()
        self.controllers: dict[str, TimelapseController] = {}
        self._status_listeners: dict[str, list[Listener]] = {}
        self._instance_listeners: list[Listener] = []
        self._add_entities: Callable[[Sequence[Any]], None] | None = None
        self._known_sensors: set[str] = set()
        self._tasks: set[Task[Any]] = set()
        self._restored = False
        self._unloaded = False

    # ── instances ───────────────────────────────────────────────────────────

    def instances(self) -> dict[str, Any]:
        insts = self._options().get(CONF_TIMELAPSE_INSTANCES) or {}
        return dict(insts) if isinstance(insts, Mapping) else {}

    def ids(self) -> list[str]:
        return list(self.controllers)

    def get_exact(self, tl_id: str) -> TimelapseController | None:
        return self.controllers.get(tl_id)

    def get(self, tl_id: str | None) -> TimelapseController | None:
        """The instance, or the first one (sorted) when ``tl_id`` is empty."""
        if tl_id:
            return self.controllers.get(tl_id)
        for key in sorted(self.controllers):
            return self.controllers[key]
        return None

    def _make(self, tl_id: str) -> TimelapseController:
        return TimelapseController(
            self.hass, self.entry_id, tl_id,
            config=lambda: self.instances().get(tl_id), locks=self.locks,
            climate=self._climate, snapshot=self._snapshot,
            notify=lambda: self._notify(tl_id), spawn=self._spawn_cb, day=self._day)

    @callback
    def sync(self) -> bool:
        """Create/drop controllers to match the options; True when the set changed."""
        want = set(self.instances())
        have = set(self.controllers)
        for tl_id in sorted(want - have):
            self.controllers[tl_id] = self._make(tl_id)
        for tl_id in have - want:
            ctrl = self.controllers.pop(tl_id)
            ctrl.cancel()
            self._spawn(self._drop(ctrl), f"sf-timelapse-{tl_id}-drop")
        return want != have

    async def _drop(self, ctrl: TimelapseController) -> None:
        await ctrl.async_shutdown()
        await ctrl.async_delete_store()

    def _spawn(self, coro: Coroutine[Any, Any, Any], name: str) -> None:
        task = (self._spawn_cb(coro, name) if self._spawn_cb is not None
                else self.hass.async_create_task(coro, name))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # ── listeners (status sensors) ──────────────────────────────────────────

    def subscribe(self, tl_id: str, cb: Listener) -> CALLBACK_TYPE:
        self._status_listeners.setdefault(tl_id, []).append(cb)

        def _unsub() -> None:
            lst = self._status_listeners.get(tl_id) or []
            if cb in lst:
                lst.remove(cb)

        return _unsub

    def subscribe_instances(self, cb: Listener) -> CALLBACK_TYPE:
        self._instance_listeners.append(cb)

        def _unsub() -> None:
            if cb in self._instance_listeners:
                self._instance_listeners.remove(cb)

        return _unsub

    def listener_count(self) -> int:
        return sum(len(v) for v in self._status_listeners.values()) + len(self._instance_listeners)

    @callback
    def _notify(self, tl_id: str) -> None:
        for cb in list(self._status_listeners.get(tl_id, ())):
            cb()

    @callback
    def notify_instances(self) -> None:
        self._sync_sensors()
        for cb in list(self._instance_listeners):
            cb()

    def setup_sensors(self, add_entities: Callable[[Sequence[Any]], None]) -> None:
        """Sensor platform hook: one status sensor per instance, re-added for a reused id."""
        self._add_entities = add_entities
        self._sync_sensors()

    @callback
    def _sync_sensors(self) -> None:
        if self._add_entities is None:
            return
        cur = set(self.ids())
        # Forget removed ids so re-creating the same tl_id gets a fresh sensor (v3.19.408).
        self._known_sensors &= cur
        new = [SfTimelapseSensor(self, tl_id) for tl_id in self.ids()
               if tl_id not in self._known_sensors]
        self._known_sensors |= cur
        if new:
            self._add_entities(new)

    # ── lifecycle ───────────────────────────────────────────────────────────

    async def async_start_all(self) -> None:
        """Once HA runs: resume every instance that was capturing."""
        if self._restored or self._unloaded:
            return
        self._restored = True
        self.sync()
        for ctrl in list(self.controllers.values()):
            try:
                await ctrl.async_restore()
            except Exception:  # one bad instance must not block the rest
                _LOGGER.exception("Time-lapse restore failed for %s", ctrl.tl_id)

    @callback
    def options_changed(self) -> None:
        """Keep the controller set and sensors in step; never restarts captures."""
        if not self._unloaded and self.sync():
            self.notify_instances()

    async def async_unload(self) -> None:
        """Cancel timers and exports; the persisted intent stays for the next start."""
        self._unloaded = True
        ctrls = list(self.controllers.values())
        await asyncio.gather(*(c.async_shutdown() for c in ctrls), return_exceptions=True)
        tasks = list(self._tasks)
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._status_listeners.clear()
        self._instance_listeners.clear()
        self._add_entities = None
        self.locks.clear()

    # ── services ────────────────────────────────────────────────────────────

    async def async_start(self, tl_id: str | None, interval: int | None) -> None:
        # No caller-supplied session: always a fresh, safe timestamp folder.
        if (ctrl := self.get(tl_id)) is not None:
            await ctrl.async_start(interval=interval)

    async def async_stop(self, tl_id: str | None) -> None:
        if (ctrl := self.get(tl_id)) is not None:
            await ctrl.async_stop()

    async def async_set_interval(self, tl_id: str | None, interval: int) -> None:
        if (ctrl := self.get(tl_id)) is not None:
            await ctrl.async_set_interval(int(interval))

    async def async_export(self, tl_id: str | None, session: str | None, fps: int | None,
                           name: str | None) -> None:
        if (ctrl := self.get(tl_id)) is not None:
            await ctrl.async_export(session=session or None, fps=fps, name=name or None)

    async def async_clear(self, tl_id: str | None) -> None:
        if (ctrl := self.get(tl_id)) is not None:
            await ctrl.async_clear()

    async def _checked_dir(self, raw: str) -> str | None:
        """A storage folder that is not web-served, allowed by HA and writable."""
        path = files.normalize_dir(raw)
        if not path or files.is_blocked_dir(path, TIMELAPSE_BLOCKED_ROOTS):
            _LOGGER.warning("Time-lapse: refused insecure storage dir %r", raw)
            return None
        if not await self.hass.async_add_executor_job(self.hass.config.is_allowed_path, path):
            _LOGGER.warning("Time-lapse: storage dir %s is not in Home Assistant's allowed paths "
                            "(allowlist_external_dirs / media_dirs) — refusing", path)
            return None
        if not await self.hass.async_add_executor_job(files.dir_writable, path):
            _LOGGER.warning("Time-lapse: storage dir not writable: %s", path)
            return None
        return path

    async def async_configure(self, data: Mapping[str, Any]) -> None:
        """Create or update one instance from the card's fields, then apply it live."""
        tl_id = slug_timelapse_id(data.get("tl_id")
                                  or slug_timelapse_id(data.get("name") or data.get("camera")
                                                       or ""))
        storage: str | None = None
        if "storage_dir" in data:
            storage = await self._checked_dir(str(data["storage_dir"]))
            if storage is None:
                return
        insts = self.instances()
        insts[tl_id] = merge_configure(insts.get(tl_id) or {}, tl_id, data, storage)
        self._write_instances(insts)
        self.sync()
        self.notify_instances()
        if (ctrl := self.get_exact(tl_id)) is not None:
            await ctrl.async_apply_config(
                explicit_enable="enabled" in data and bool(data["enabled"]),
                interval_changed="interval" in data)

    async def async_remove(self, tl_id: str, delete_images: bool) -> None:
        """Delete an instance; with ``delete_images`` its frames and exports too."""
        tl_id = slug_timelapse_id(tl_id)
        insts = self.instances()
        if tl_id not in insts:
            return
        if delete_images and (ctrl := self.get_exact(tl_id)) is not None:
            try:
                await ctrl.async_clear()
            except Exception:  # best effort; the instance is removed anyway
                _LOGGER.warning("Time-lapse remove: image delete failed for %s", tl_id)
        insts.pop(tl_id, None)
        self._write_instances(insts)
        self.sync()
        self.notify_instances()

    # ── websocket sf/timelapse/* and the frame view (original timelapse_http.py) ──

    def _signed(self, tl_id: str, session: str, name: str) -> str:
        path = FRAME_URL.format(entry_id=self.entry_id, tl_id=tl_id, session=session, name=name)
        return self._sign(self.hass, path, SIGN_TTL)

    def ws_list(self) -> dict[str, Any]:
        return {"instances": [
            {"entry_id": self.entry_id, "tl_id": tl_id, "name": c.name, "label": c.label,
             "camera": c.camera, "status": c.status()}
            for tl_id, c in self.controllers.items()]}

    async def async_ws_sessions(self, tl_id: str | None) -> dict[str, Any]:
        ctrl = self.get(tl_id)
        if ctrl is None:
            return {"sessions": [], "status": None}
        sessions = await self.hass.async_add_executor_job(files.list_sessions, ctrl.root)
        return {"entry_id": self.entry_id, "tl_id": ctrl.tl_id, "status": ctrl.status(),
                "sessions": sessions}

    async def async_ws_frames(self, tl_id: str | None, session: str | None) -> dict[str, Any]:
        ctrl = self.get(tl_id)
        if ctrl is None:
            return {"frames": []}
        session = session or ctrl.session
        if not session:
            return {"session": None, "frames": []}
        root = ctrl.root
        names = await self.hass.async_add_executor_job(files.list_frames, root, session)
        env = await self.hass.async_add_executor_job(files.read_env, root, session)
        frames = [{"name": n, "stamp": n[:-4], "url": self._signed(ctrl.tl_id, session, n),
                   "data": env.get(n[:-4])} for n in names]
        return {"tl_id": ctrl.tl_id, "session": session, "frames": frames}

    async def async_ws_export_url(self, tl_id: str | None, session: str | None,
                                  name: str | None) -> dict[str, Any]:
        """Signed URL of an export, by default the last one."""
        ctrl = self.get(tl_id)
        if ctrl is None:
            return {"url": None}
        le = ctrl.status().get("last_export") or {}
        session = session or le.get("session")
        name = name or le.get("name")
        if not (session and name):
            return {"url": None}
        return {"tl_id": ctrl.tl_id, "session": session, "name": name,
                "url": self._signed(ctrl.tl_id, session, name)}

    async def async_frame_file(self, entry_id: str, tl_id: str, session: str,
                               name: str) -> str | None:
        """Path of a frame (``.jpg``) or export (``.mp4``) for the view; None -> 404."""
        if entry_id != self.entry_id or (ctrl := self.get(tl_id)) is None:
            return None
        resolver = files.resolve_video if name.lower().endswith(".mp4") else files.resolve_frame
        return await self.hass.async_add_executor_job(resolver, ctrl.root, session, name)
