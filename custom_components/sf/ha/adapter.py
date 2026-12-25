"""Hub events -> Home Assistant: the state cache, availability and per-device listeners.

Replaces the state part of the original code ``SfBus``. The original code re-sent every
value through HA's dispatcher under global signal names, so a reloaded entry's leftovers kept feeding the new entities. Here every listener list belongs to this entry's adapter and ends with it.

Values are kept per ``(mac, field)`` exactly published them; entities subscribe to
the fields they show. Discovery events are routed to the runtime's managers in the order the hub
emits them (the original call order, see core/api.py).
"""
from __future__ import annotations

import logging
import time
from collections import defaultdict
from collections.abc import Callable, Iterable
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_call_later, async_track_time_interval

from ..const import SOIL_STALE_SEC, SOIL_SWEEP_SEC
from ..core import api
from . import naming

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)

StateCallback = Callable[[str, str], None]          # (field, value)
Callback = Callable[[], None]


class SfAdapter:
    """The entry's :class:`~..core.api.HubListener` and state cache."""

    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.states: dict[tuple[str, str], str] = {}
        self.available = True                     # bridge status
        self.device_available: dict[str, bool] = {}
        self._over_bluetooth: set[str] = set()
        self.grace_over = False
        self._listeners: dict[str, dict[str, list[StateCallback]]] = defaultdict(
            lambda: defaultdict(list))
        self._avail: dict[str, list[Callback]] = defaultdict(list)
        self._global: list[Callback] = []
        self._soil_seen: dict[tuple[str, str], float] = {}
        self._soil_online: dict[tuple[str, str], bool] = {}
        self._cancels: list[CALLBACK_TYPE] = []
        self._soil_timer: CALLBACK_TYPE | None = None

    # ── lifecycle ──────────────────────────────────────────────────────────

    def start_grace(self, seconds: float) -> None:
        """Devices unseen ``seconds`` after startup show unavailable."""

        @callback
        def _expired(_now: Any) -> None:
            if not self.grace_over:
                self.grace_over = True
                self.notify_all()
                if not self.rt.keep_offline:
                    self.rt.entities.prune_offline_devices()

        self._cancels.append(async_call_later(self.hass, seconds, _expired))

    def stop(self) -> None:
        for cancel in self._cancels:
            cancel()
        self._cancels.clear()
        if self._soil_timer is not None:
            self._soil_timer()
            self._soil_timer = None
        self._listeners.clear()
        self._avail.clear()
        self._global.clear()

    def listener_count(self) -> int:
        """Live listener callbacks (leak checks in the lifecycle tests)."""
        n = sum(len(v) for per in self._listeners.values() for v in per.values())
        return n + sum(len(v) for v in self._avail.values()) + len(self._global)

    # ── subscriptions (entities) ───────────────────────────────────────────

    def subscribe(self, mac: str, fields: Iterable[str], cb: StateCallback) -> CALLBACK_TYPE:
        per = self._listeners[mac]
        keys = list(fields)
        for f in keys:
            per[f].append(cb)

        def _unsub() -> None:
            for f in keys:
                lst = per.get(f)
                if lst and cb in lst:
                    lst.remove(cb)

        return _unsub

    def subscribe_availability(self, mac: str, cb: Callback) -> CALLBACK_TYPE:
        self._avail[mac].append(cb)
        self._global.append(cb)

        def _unsub() -> None:
            if cb in self._avail[mac]:
                self._avail[mac].remove(cb)
            if cb in self._global:
                self._global.remove(cb)

        return _unsub

    @callback
    def notify_device(self, mac: str) -> None:
        """Re-render every entity of ``mac`` (availability, card options, probe staleness)."""
        for cb in list(self._avail.get(mac, ())):
            cb()

    @callback
    def notify_all(self) -> None:
        for cb in list(self._global):
            cb()

    # ── state cache ────────────────────────────────────────────────────────

    def cached(self, mac: str, fld: str) -> str | None:
        return self.states.get((mac, fld))

    @callback
    def publish(self, mac: str, fld: str, value: Any) -> None:
        """Store and dispatch one value."""
        payload = str(value)
        self.states[(mac, fld)] = payload
        self._note_soil_seen(mac, fld)
        for cb in list(self._listeners.get(mac, {}).get(fld, ())):
            cb(fld, payload)

    def forget(self, mac: str) -> None:
        """Drop the cached values of a deleted device."""
        for key in [k for k in self.states if k[0] == mac]:
            self.states.pop(key, None)
        self.device_available.pop(mac, None)
        self._over_bluetooth.discard(mac)

    # ── availability ───────────────────────────────────────────────────────

    def device_online(self, mac: str) -> bool:
        """Per device, with the startup grace."""
        if mac in self.device_available:
            return self.device_available[mac]
        return not self.grace_over

    def set_device_online(self, mac: str, online: bool) -> None:
        before = self.device_online(mac), mac in self._over_bluetooth
        self.device_available[mac] = online
        if online and self.rt.bluetooth.serves(mac):
            self._over_bluetooth.add(mac)
        else:
            self._over_bluetooth.discard(mac)
        if before != (online, mac in self._over_bluetooth):   # Bluetooth to Wi-Fi may be seamless
            self.notify_device(mac)

    def over_bluetooth(self, mac: str) -> bool:
        """Connected over Bluetooth instead of Wi-Fi; the cards show it."""
        return mac in self._over_bluetooth

    def set_bridge_online(self, online: bool) -> None:
        if online != self.available:
            self.available = online
            self.notify_all()

    def _note_soil_seen(self, mac: str, fld: str) -> None:
        """Timestamp the probe behind a reading."""
        probe = naming.soil_probe_of(fld)
        if probe is None:
            return
        key = (mac, probe[0])
        self._soil_seen[key] = time.monotonic()
        if not self._soil_online.get(key, True):
            self._soil_online[key] = True
            self.notify_device(mac)
        if self._soil_timer is None:
            self._soil_timer = async_track_time_interval(
                self.hass, self._check_soil, timedelta(seconds=SOIL_SWEEP_SEC))

    @callback
    def _check_soil(self, _now: Any = None) -> None:
        mono = time.monotonic()
        stale: set[str] = set()
        for key, seen in self._soil_seen.items():
            online = (mono - seen) <= SOIL_STALE_SEC
            if self._soil_online.get(key, True) != online:
                self._soil_online[key] = online
                stale.add(key[0])
        for mac in stale:
            self.notify_device(mac)

    def probe_online(self, mac: str, serial: str) -> bool:
        """original."""
        seen = self._soil_seen.get((mac, serial))
        if seen is None:
            return not self.grace_over
        return (time.monotonic() - seen) <= SOIL_STALE_SEC

    # ── HubListener ────────────────────────────────────────────────────────

    def handle(self, event: api.HubEvent) -> None:
        rt = self.rt
        if isinstance(event, api.StateChanged):
            self._state_changed(event)
        elif isinstance(event, api.AvailabilityChanged):
            self.set_device_online(event.mac, event.online)
        elif isinstance(event, api.DeviceRegistered):
            rt.discovery.register_device(event.device)
        elif isinstance(event, api.DeviceRetyped):
            rt.discovery.retype_device(event.device)
        elif isinstance(event, api.BlocksSeen):
            rt.discovery.blocks_seen(event.device, event.blocks)
        elif isinstance(event, api.OutletSeen):
            rt.outlets.outlet_seen(event.device, event.number)
        elif isinstance(event, api.SoilProbeFirmware):
            rt.soil.note_soil_type(event.probe_id, event.firmware)
        elif isinstance(event, api.SoilProbeSeen):
            rt.soil.register_soil(event.device, event.probe_id)
        elif isinstance(event, api.EvidenceSettled):
            for n in sorted(event.absent_outlets):
                rt.outlets.prune_outlet(event.device.mac, n)
            rt.discovery.prune_blocks(event.device, event.evidence)
        elif isinstance(event, api.AlarmEntries):
            rt.logs.apply_alarms(event.mac, list(event.entries))
        elif isinstance(event, api.OpLogEntries):
            rt.logs.apply_oplog(event.mac, list(event.entries))
        elif isinstance(event, api.PlanConfigured):
            rt.plan.apply_plan(event.mac, event.active, list(event.stages), event.present)
        elif isinstance(event, api.PlanProgressed):
            rt.plan.apply_progress(event.mac, dict(event.progress))
        elif isinstance(event, api.SoilConfigReported):
            rt.soil.apply_soil_config(event.mac, event.entries, event.states, event.labels)
        elif isinstance(event, api.AirCalibrationReported):
            rt.discovery.apply_air_calibration(event.mac, event.states)
        elif isinstance(event, api.AlarmSettingsReported):
            rt.discovery.apply_alarm_settings(event.mac, event.decoded)
        elif isinstance(event, api.OutletModesReported):
            self._outlet_modes(event)
        elif isinstance(event, api.CommandRejected):
            _LOGGER.warning("[%s] device rejected %s %s: code %s %s", event.mac, event.method,
                            "/".join(event.key_path or ()), event.code, event.message)

    def _state_changed(self, ev: api.StateChanged) -> None:
        value = ev.value
        if ev.origin is not api.Origin.OPTIMISTIC:
            if self.rt.mirror.suppressed(ev.mac, ev.field):
                return               # external mirror owns this air field
            value = self.rt.outlet_env.mode_override(ev.mac, ev.field, value)
        self.publish(ev.mac, ev.field, value)

    def _outlet_modes(self, ev: api.OutletModesReported) -> None:
        """Adopt/release env outlets first, then drive the mode entities."""
        rt = self.rt
        for r in ev.outlets:
            if r.mode_type is not None:
                rt.outlet_env.maybe_adopt(ev.mac, r.number, r.mode_type, r.temp_add, r.humi_add,
                                          r.mode)
        dtype = ev.device_type.value if ev.device_type is not None else None
        for r in ev.outlets:
            mt = rt.outlet_env.modetype_override(ev.mac, r.number, r.mode_type)
            rt.outlets.set_mode_from_device(ev.mac, r.number, mt, dtype,
                                            r.mode if mt == r.mode_type else None)
