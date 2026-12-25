"""The hub: device sessions, stores, polling and commands behind the typed API.

It implements the transport's :class:`LinkHandler` (frames in) and :class:`HubControl` (commands
in) and emits :data:`HubEvent` s to one :class:`HubListener`. Every task it starts is owned by a
:class:`TaskOwner` (per hub and per session) and ends with :meth:`Hub.stop` or the session.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, replace
from typing import Any

from . import commands as cm
from . import poller
from .api import (
    AvailabilityChanged,
    Command,
    CommandResult,
    DeviceType,
    HubControl,
    HubEvent,
    HubListener,
    HubSettings,
    Origin,
    RebootDevice,
    RefusalReason,
    Request,
    ResultStatus,
    SetSensorHeating,
    StateChanged,
    SyncTimeZone,
    TempUnit,
    TimeZoneSpec,
    WriteAlarmSettings,
    WriteOutletConfig,
    WriteOutletSchedule,
    WritePlan,
    WriteSeSchedule,
    canonical_mac,
)
from .devices import outlet, system
from .ingest import ingest
from .protocol import envelope
from .protocol.envelope import MsgIdGenerator, Topic, parse_message
from .session import DeviceSession, Link
from .store import ALARM, CALIBRATION, SE_LIGHT, TARGET, read_path
from .tasks import TaskOwner
from .transport.link import LinkHandler
from .wire import mqtt

_LOGGER = logging.getLogger(__name__)

TimeZoneProvider = Callable[[], Awaitable[TimeZoneSpec | None]]


@dataclass(frozen=True, slots=True)
class HubTimings:
    """Cadence constants (see poller.py for their original references)."""

    initial_delay: float = poller.INITIAL_DELAY_SEC
    step_pause: float = poller.STEP_PAUSE_SEC
    periodic_interval: float = poller.PERIODIC_INTERVAL_SEC
    periodic_backoff: float = poller.PERIODIC_ERROR_BACKOFF_SEC
    confirm_delay: float = poller.CONFIRM_DELAY_SEC
    cb_retry: tuple[float, ...] = poller.CB_RETRY_DELAYS_SEC
    sweep_interval: float = 5.0         #
    read_timeout: float = 6.0           # read-and-wait before a write is refused
    reread_timeout: float = 2.0         # the same for a block that was changed on the device
    relink_wait: float = 10.0           # connect sequence: wait for a same-source reconnect


class Hub:
    """Owns every device session. Construct, ``await start``, attach a transport."""

    def __init__(self, listener: HubListener, settings: HubSettings | None = None, *,
                 timings: HubTimings | None = None, timezone: TimeZoneProvider | None = None,
                 clock: Callable[[], float] = time.monotonic,
                 wall_clock: Callable[[], float] = time.time) -> None:
        self._listener = listener
        self.settings = settings or HubSettings()
        self.timings = timings or HubTimings()
        self._timezone = timezone
        self._clock = clock
        self._wall = wall_clock
        self._msg_id = MsgIdGenerator(wall_clock)
        self.sessions: dict[str, DeviceSession] = {}
        self._tasks = TaskOwner("sf-hub")
        self._transport: Any = None

    # ── lifecycle ───────────────────────────────────────────────────────────

    @property
    def unit(self) -> TempUnit:
        return self.settings.temp_unit

    def now(self) -> float:
        return self._clock()

    def attach_transport(self, transport: Any) -> None:
        """The transport (``TransportServer``); used for ``block_cloud``."""
        self._transport = transport
        transport.block_cloud = self.settings.block_cloud

    async def start(self) -> None:
        self._tasks.spawn(self._periodic_loop(), "periodic-poll")
        self._tasks.spawn(self._sweep_loop(), "offline-sweep")

    async def stop(self) -> None:
        await self._tasks.stop()
        for s in list(self.sessions.values()):
            await s.tasks.stop()
            s.store.close()
        self.sessions.clear()

    def update_settings(self, settings: HubSettings) -> None:
        """Apply new options live."""
        old = self.settings
        self.settings = settings
        if settings.block_cloud != old.block_cloud:
            if self._transport is not None:
                self._transport.block_cloud = settings.block_cloud
            self.close_all_sessions()

    def emit(self, event: HubEvent) -> None:
        try:
            self._listener.handle(event)
        except Exception:
            _LOGGER.exception("hub listener failed on %s", type(event).__name__)

    # ── transport callbacks (LinkHandler) ──────────────────────────────────

    def link_opened(self, link: Link) -> None:
        s = self.sessions.get(link.mac)
        if s is not None:
            s.relink(link)                       # reconnect: keep caches
        else:
            s = DeviceSession(link, self._clock, self._msg_id)
            self.sessions[s.mac] = s
        s.last_frame_at = self._clock()
        s.stale = False
        self.emit(AvailabilityChanged(s.mac, True))

    def link_closed(self, link: Link) -> None:
        s = self.sessions.get(link.mac)
        if s is None or s.link is not link:
            return                               # superseded or already closed (invariant 3)
        del self.sessions[s.mac]
        s.close()
        self.emit(AvailabilityChanged(s.mac, False))

    def _session_for(self, link: Link) -> DeviceSession | None:
        s = self.sessions.get(link.mac)
        return s if s is not None and s.link is link else None

    def device_publish(self, link: Link, publish: mqtt.Publish) -> None:
        s = self._session_for(link)
        topic = Topic.parse(publish.topic)
        if s is None or topic is None or topic.direction != "UP":
            return
        msg = parse_message(publish.payload)
        if msg is None:
            return
        ingest(self, s, topic, msg)

    def device_subscribe(self, link: Link, subscribe: mqtt.Subscribe) -> None:
        s = self._session_for(link)
        if s is None:
            return
        for topic_filter, _ in subscribe.filters:
            prefix = envelope.prefix_from_filter(topic_filter)
            if prefix and prefix != s.prefix:
                _LOGGER.info("[%s] DOWN prefix from SUBSCRIBE: %s", s.mac, prefix)
                s.prefix = prefix

    def cloud_publish(self, link: Link, publish: mqtt.Publish) -> None:
        """App commands on the cloud leg: learn the prefix, confirm-read what the app wrote."""
        s = self._session_for(link)
        topic = Topic.parse(publish.topic)
        if s is None or topic is None or topic.direction != "DOWN" or not publish.payload:
            return
        if topic.prefix and topic.prefix != s.prefix:
            s.prefix = topic.prefix
        msg = parse_message(publish.payload)
        if msg is None:
            return
        if msg.method == envelope.SET_CONFIG_FIELD:
            kp = tuple(str(p) for p in msg.key_path or ())
            if kp and kp[-1] in msg.params:
                s.store.config.fold_path(kp, msg.params[kp[-1]])
            self._confirm(s, poller.confirm_read(msg.key_path))
        elif msg.method == envelope.SET_CONFIG_FILE:
            light = msg.params.get("configFile")
            if isinstance(light, dict) and isinstance(light.get("light"), dict):
                s.store.config.fold(SE_LIGHT, light["light"])      #
            self._confirm(s, poller.Step(poller.Kind.FILE))

    # ── IngestHost ──────────────────────────────────────────────────────────

    def device_typed(self, session: DeviceSession) -> None:
        session.tasks.spawn(self._initial_poll(session), "initial-poll")

    def next_log_page(self, session: DeviceSession, method: str, cursor: int) -> None:
        session.send(session.request(method, {"limit": 50, "id": cursor}))

    def _connected(self) -> Iterable[DeviceSession]:
        return [s for s in self.sessions.values() if s.connected]

    def _hosts(self, block: str) -> list[DeviceSession]:
        """Connected panels whose live frames report a ``ps5``/``ps10`` block."""
        return [s for s in self._connected()
                if s.device_type is DeviceType.CB and block in s.detector.evidence]

    @staticmethod
    def _lists_outlets_of(host: DeviceSession, strip: DeviceSession, block: str) -> bool:
        """The panel's ``block`` lists every outlet the strip reports itself (audit C11: a LAN
        client with an invented id and some ps5 block must not become the strip's host)."""
        own = strip.detector.outlets
        return bool(own) and own <= host.hosted_outlets.get(block, set())

    def strip_owner(self, block: str, reporter: DeviceSession) -> DeviceSession | None:
        """The standalone strip a panel's ps5/ps10 block belongs to (reverse lookup).

        Only when exactly one strip of that type and at most one panel reporting it are
        connected (the original code took the first match), the reporter is that
        panel, and its live block, once it listed outlets, lists the strip's outlets (C11).
        """
        strips = [s for s in self._connected() if s.device_type and s.device_type.value == block]
        hosts = self._hosts(block)
        if len(strips) > 1 or len(hosts) > 1:
            _LOGGER.warning("%s block can not be attributed: %d strips, %d panels", block,
                            len(strips), len(hosts))
            return None
        if len(strips) != 1 or (hosts and hosts[0] is not reporter):
            return None
        if reporter.hosted_outlets.get(block) and not self._lists_outlets_of(
                reporter, strips[0], block):
            _LOGGER.warning("[%s] %s block does not list the outlets of strip %s; not attributed",
                            reporter.mac, block, strips[0].mac)
            return None
        return strips[0]

    # ── polling ─────────────────────────────────────────────────────────────

    async def _send_step(self, s: DeviceSession, step: poller.Step) -> None:
        if step.kind is poller.Kind.FIELD:
            s.send(s.request(envelope.GET_CONFIG_FIELD, {"keyPath": list(step.key_path or ())}))
        elif step.kind is poller.Kind.FILE:
            s.send(s.request(envelope.GET_CONFIG_FILE))
        elif step.kind is poller.Kind.ALARM_LOG:
            s.send(s.request(envelope.GET_ALARM_LOG,
                             {"limit": 50, "id": s.store.live.alarm_cursor.high_water}))
        elif step.kind is poller.Kind.OP_LOG:
            s.send(s.request(envelope.GET_DEV_OP_LOG,
                             {"limit": 50, "id": s.store.live.oplog_cursor.high_water}))
        elif step.kind is poller.Kind.TIME_ZONE:
            req = await self._timezone_request(s)
            if req is not None:
                s.send(req)
        if step.pause:
            await asyncio.sleep(self.timings.step_pause)

    async def _run_steps(self, s: DeviceSession, steps: Iterable[poller.Step], *,
                         wait_relink: bool = False) -> None:
        """Send ``steps``; stop when the link is gone. With ``wait_relink`` a same-source
        reconnect (the session survives it, link_opened follows once the cloud leg is up) is
        waited for, so the connect sequence is not lost for that session (audit C8)."""
        for step in steps:
            if not s.connected and not (
                    wait_relink and await s.wait_connected(self.timings.relink_wait)):
                return
            await self._send_step(s, step)

    async def _initial_poll(self, s: DeviceSession) -> None:
        await asyncio.sleep(self.timings.initial_delay)
        dtype = s.device_type
        if dtype is None:
            return
        await self._run_steps(s, poller.connect_plan(dtype, sync_time=self.settings.allow_control),
                              wait_relink=True)
        if dtype is not DeviceType.CB:
            return
        cfg = s.store.config
        for delay in self.timings.cb_retry:
            if any(cfg.is_loaded(k) for k in (TARGET, CALIBRATION, ALARM)):
                return
            await asyncio.sleep(delay)
            if any(cfg.is_loaded(k) for k in (TARGET, CALIBRATION, ALARM)):
                return
            await self._run_steps(s, poller.RETRY_STEPS, wait_relink=True)

    async def _periodic_loop(self) -> None:
        if self.timings.periodic_interval <= 0:
            return
        while True:
            try:
                await asyncio.sleep(self.timings.periodic_interval)
                for s in list(self.sessions.values()):
                    await self._run_steps(s, poller.periodic_plan(s.device_type,
                                                                  frozenset(s.detector.evidence)))
            except asyncio.CancelledError:
                raise
            except Exception:
                _LOGGER.exception("periodic poll failed")
                await asyncio.sleep(self.timings.periodic_backoff)

    async def _sweep_loop(self) -> None:
        while True:
            await asyncio.sleep(self.timings.sweep_interval)
            self.sweep_once()

    def sweep_once(self, now: float | None = None) -> None:
        """Flag devices silent longer than ``offline_timeout``; 0 disables."""
        timeout = self.settings.offline_timeout
        if not timeout or timeout <= 0:
            return
        now = self._clock() if now is None else now
        for s in list(self.sessions.values()):
            if now - s.last_frame_at > timeout and not s.stale:
                s.stale = True
                self.emit(AvailabilityChanged(s.mac, False))

    def _confirm(self, s: DeviceSession, step: poller.Step | None) -> None:
        """One deduplicated confirm read ``confirm_delay`` after a write."""
        if step is None:
            return
        key = (step.kind.value, *(step.key_path or ()))
        if key in s.pending_confirms:
            return
        s.pending_confirms.add(key)

        async def run() -> None:
            try:
                await asyncio.sleep(self.timings.confirm_delay)
                await self._send_step(s, replace(step, pause=0.0))
            finally:
                s.pending_confirms.discard(key)

        s.tasks.spawn(run(), f"confirm-{'-'.join(key)}")

    def _confirm_live(self, s: DeviceSession) -> None:
        """A getDevSta shortly after an outlet write so the switch flips fast (v3.19.298)."""
        key = ("__devsta__",)
        if key in s.pending_confirms:
            return
        s.pending_confirms.add(key)

        async def run() -> None:
            try:
                await asyncio.sleep(self.timings.confirm_delay)
                s.send(s.request(envelope.GET_DEV_STA))
            finally:
                s.pending_confirms.discard(key)

        s.tasks.spawn(run(), "confirm-devsta")

    # ── commands (HubControl) ───────────────────────────────────────────────

    def has_session(self, mac: str) -> bool:
        return canonical_mac(mac) in self.sessions

    def close_session(self, mac: str) -> bool:
        """Sever one device (device deletion); no offline event, like."""
        s = self.sessions.pop(canonical_mac(mac), None)
        if s is None:
            return False
        s.close()
        s.link.close()
        return True

    def close_all_sessions(self) -> None:
        """Sever every device so they reconnect (reload, block_cloud change; invariant 5)."""
        for mac in list(self.sessions):
            self.close_session(mac)

    def host_panel_for_strip(self, strip_mac: str) -> str | None:
        s = self.sessions.get(canonical_mac(strip_mac))
        if s is None:
            return None
        route = self._outlet_route(s)
        if isinstance(route, cm.Refuse) or route[0] is s:
            return None
        return route[0].mac

    def _outlet_route(self, s: DeviceSession) -> tuple[DeviceSession, str] | cm.Refuse:
        """Panel-hosted strips are written through the panel (invariant 11), unambiguously."""
        stype = s.device_type
        if stype in (DeviceType.CB, DeviceType.LC, DeviceType.SE):
            return cm.Refuse(RefusalReason.WRONG_DEVICE, f"{stype.value} has no outlets")
        if stype not in (DeviceType.PS5, DeviceType.PS10):
            return s, "outlet"
        hosts = self._hosts(stype.value)
        if not hosts:
            return s, "outlet"
        peers = [x for x in self._connected() if x.device_type is stype]
        if len(hosts) > 1 or len(peers) > 1:
            return cm.Refuse(RefusalReason.AMBIGUOUS_ROUTE,
                             f"{len(hosts)} panels and {len(peers)} {stype.value} strips connected")
        if not self._lists_outlets_of(hosts[0], s, stype.value):
            return cm.Refuse(RefusalReason.AMBIGUOUS_ROUTE,
                             f"{hosts[0].mac} reports a {stype.value} block without this strip's "
                             "outlets")
        return hosts[0], stype.value

    def _context(self, s: DeviceSession, route: tuple[DeviceSession, str] | None) -> cm.BuildContext:
        wall = self._wall
        return cm.BuildContext(
            store=s.store.config, live=s.store.live, unit=self.unit, device_type=s.device_type,
            plan_active=s.plan.active, plan_stage_id=s.plan.stage_id,
            outlet_route=cm.OutletRoute(route[1], route[0].store.config) if route else None,
            new_outlet_modes=outlet.knows_new_modes(
                s.device_type.value if s.device_type else None, s.published.get("fw_version")),
            new_stage_id=lambda i: int(wall() * 1000) % 2_000_000_000 + i)

    async def execute(self, request: Request) -> CommandResult:
        s = self.sessions.get(canonical_mac(request.mac))
        if s is None or not s.connected:
            return CommandResult.no_session(request.mac)
        if isinstance(request, RebootDevice):
            return self._send(s, s, cm.build_reboot())
        if isinstance(request, SetSensorHeating):
            return self._send(s, s, cm.build_sensor_heating(request.on))
        if isinstance(request, SyncTimeZone):
            req = await self._timezone_request(s)
            if req is None:
                return CommandResult.refused(RefusalReason.NO_TIMEZONE)
            return self._send_raw(s, s, req, None)
        outlet_n = self._outlet_of(request)
        target, route = s, None
        if outlet_n is not None:
            found = self._outlet_route(s)
            if isinstance(found, cm.Refuse):
                return CommandResult.refused(found.reason, found.detail)
            route = found
            target = found[0]
        builder = self._builder(request)
        result = self._build(builder, self._context(target, route))
        if isinstance(result, cm.Needs):
            await self._load(target, result.keys)
            if not (s.connected and target.connected):        # dropped while waiting (C14)
                return CommandResult.no_session(request.mac)
            target.store.config.trust(result.keys)
            result = self._build(builder, self._context(target, route))
        if isinstance(result, cm.Needs):
            return CommandResult.refused(RefusalReason.NOT_LOADED, ", ".join(result.keys))
        if isinstance(result, cm.Refuse):
            return CommandResult.refused(result.reason, result.detail)
        if isinstance(result, cm.Unchanged):              # already so on the device: nothing to send
            return CommandResult(ResultStatus.SENT, None, result.detail)
        return self._send(s, target, result)

    @staticmethod
    def _build(builder: Callable[[cm.BuildContext], cm.BuildResult],
               ctx: cm.BuildContext) -> cm.BuildResult:
        """Builders refuse bad values themselves; anything that still raises is a refusal too,
        never an exception out of :meth:`execute` (audit C4: a control tick died on it)."""
        try:
            return builder(ctx)
        except Exception as err:
            _LOGGER.exception("command builder failed")
            return cm.Refuse(RefusalReason.INVALID_VALUE, f"{type(err).__name__}: {err}")

    @staticmethod
    def _outlet_of(request: Request) -> int | None:
        if isinstance(request, WriteOutletSchedule | WriteOutletConfig):
            return request.outlet
        if isinstance(request, Command):
            m = cm.OUTLET_FIELD.match(request.field)
            return int(m.group(1)) if m else None
        return None

    @staticmethod
    def _builder(request: Request) -> Callable[[cm.BuildContext], cm.BuildResult]:
        if isinstance(request, Command):
            return lambda ctx: cm.build_command(request.field, request.subfield, request.value, ctx)
        if isinstance(request, WriteOutletSchedule):
            return lambda ctx: cm.build_outlet_schedule(request.outlet, request.periods, ctx)
        if isinstance(request, WriteOutletConfig):
            return lambda ctx: cm.build_outlet_config(request.outlet, request.mode, request.config,
                                                      ctx)
        if isinstance(request, WriteSeSchedule):
            return lambda ctx: cm.build_se_schedule(request.periods, ctx)
        if isinstance(request, WriteAlarmSettings):
            return lambda ctx: cm.build_alarm_settings(request.settings, ctx)
        if isinstance(request, WritePlan):
            return lambda ctx: cm.build_plan(request.stages, request.enabled, ctx)
        raise TypeError(f"not a builder request: {request!r}")

    async def _load(self, s: DeviceSession, keys: Iterable[str]) -> None:
        """Read the missing blocks and wait for them (read-and-wait); not as long for blocks we
        only read again to be sure."""
        keys = list(keys)
        cfg = s.store.config
        within = self.timings.read_timeout
        if all(cfg.get(k) is not None for k in keys):
            within = min(within, self.timings.reread_timeout)
        file_needed = False
        for key in keys:
            path = read_path(key)
            if path is None:
                file_needed = True
            else:
                s.send(s.request(envelope.GET_CONFIG_FIELD, {"keyPath": path}))
        if file_needed:
            s.send(s.request(envelope.GET_CONFIG_FILE))
        await asyncio.gather(*(cfg.wait_loaded(k, within) for k in keys))

    def _send(self, origin: DeviceSession, target: DeviceSession, write: cm.Write) -> CommandResult:
        req = target.request(write.method, write.params)
        if not target.send(req):
            return CommandResult.refused(RefusalReason.SEND_FAILED, "connection closing")
        # Fold right after queueing, in the same loop step: a second write in the same Apply
        # builds on this one (invariant 27), and a refused write is never folded, so it can not
        # reach the device later with another write (audit C2).
        cfg = target.store.config
        for key, value in write.folds:
            cfg.fold(key, value)
        for module, blk in write.views:
            target.store.live.fold(module, blk)
        if write.outlet_fold is not None:
            cfg.update_outlet(*write.outlet_fold)
        if write.plan_active is not None:
            target.plan.active = write.plan_active
        return self._sent(origin, target, req, write)

    def _send_raw(self, origin: DeviceSession, target: DeviceSession, req: dict[str, Any],
                  write: cm.Write | None) -> CommandResult:
        if not target.send(req):
            return CommandResult.refused(RefusalReason.SEND_FAILED, "connection closing")
        return self._sent(origin, target, req, write)

    def _sent(self, origin: DeviceSession, target: DeviceSession, req: dict[str, Any],
              write: cm.Write | None) -> CommandResult:
        """Confirm reads and optimistic states after a request was queued."""
        if req["method"] == envelope.SET_CONFIG_FIELD and write is not None:
            kp = write.key_path
            self._confirm(target, poller.confirm_read(kp))
            if kp and kp[0] == "outlet":
                self._confirm_live(target)
        elif req["method"] == envelope.SET_CONFIG_FILE:
            self._confirm(target, poller.Step(poller.Kind.FILE))
        for fld, value in (write.optimistic if write else ()):
            self.emit(StateChanged(origin.mac, fld, value, Origin.OPTIMISTIC))
        return CommandResult(ResultStatus.SENT, messages=(req,))

    async def _timezone_request(self, s: DeviceSession) -> dict[str, Any] | None:
        if self._timezone is None:
            return None
        try:
            tz = await self._timezone()
        except Exception:
            _LOGGER.exception("time zone lookup failed")
            return None
        if tz is None:
            return None
        return s.request("setDevTimezone", system.timezone_params(tz, int(self._wall())))


async def default_timezone(name: str) -> TimeZoneSpec:
    """A provider body for callers without an executor of their own (reads tzdata in a thread)."""
    return TimeZoneSpec(name, await asyncio.to_thread(system.posix_tz_string, name))


def _conforms(hub: Hub) -> tuple[HubControl, LinkHandler]:
    """Static check (mypy) that the hub implements both interfaces."""
    return hub, hub
