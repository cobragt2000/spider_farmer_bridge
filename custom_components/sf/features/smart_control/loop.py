"""The control loop: smart dehumidifier control and the env-driven outlets.

Port of. Runs every 15 s while any loop is configured, and shortly after an
input changes (debounced 0.4 s). Inputs come from the hub state (the adapter's cache), not from
the integration's own entities by entity id: a renamed entity no longer
stops the loop. Commands go through the command gate; with device control off nothing is sent.

Changed against the original code:
- a reading of an offline device (or with the bridge down) is no reading
  ``unavailable`` sensor was, so the decision holds;
- a new state is recorded only when the gate reports the command as sent; a command that was
  not sent (device not connected yet, read timed out, refused) is retried on the next tick, and
  nothing is attempted while the device is offline;
- one entry with a bad setting is skipped and logged instead of stopping every loop.
"""
from __future__ import annotations

import json
import logging
import math
import time
from collections.abc import Mapping
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later, async_track_time_interval

from ...const import DOMAIN
from ...core.api import Command, canonical_mac
from ...ha import naming
from ..outlet_env import WATCH_FIELDS, device_reachable, setting
from .decide import HIGH, LOW, OFF, DehumConfig, DehumState, decide

if TYPE_CHECKING:
    from ...runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
TICK_SEC = 15.0
DEBOUNCE_SEC = 0.4
_DEHUM_DEFAULTS = {"target": 55.0, "deadband": 5.0, "escalate_after_s": 300.0,
                   "escalate_drop": 1.0, "ease_band": 3.0, "min_on_s": 120.0, "min_off_s": 120.0}


def dehum_config(cfg: Mapping[str, Any]) -> DehumConfig:
    return DehumConfig(**{k: setting(cfg, k, d) for k, d in _DEHUM_DEFAULTS.items()})


class ControlLoop:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.smart: dict[str, dict[str, Any]] = {}
        self._state: dict[str, DehumState] = {}
        self._primed: set[str] = set()
        self._inflight: set[str] = set()        # a command is being sent (overlapping ticks)
        self._failing: set[str] = set()         # last send failed: repeat warnings at debug
        self._bad: set[str] = set()             # invalid settings already logged
        self._timer: CALLBACK_TYPE | None = None
        self._watch: dict[str, CALLBACK_TYPE] = {}
        self._debounce: CALLBACK_TYPE | None = None
        self._stopped = False

    def apply_smart(self, option: Mapping[str, Any]) -> None:
        """(Re)configure from ``smart_control``."""
        self.smart = {canonical_mac(m): cfg for m, cfg in (option or {}).items()
                      if isinstance(cfg, dict) and cfg.get("enabled")}
        for mac in list(self._state):
            if mac not in self.smart:
                self._state.pop(mac, None)
                self._primed.discard(mac)
        self._bad.clear()
        self.refresh()

    def refresh(self) -> None:
        """Start/stop the timer and the input watch to match the configured loops."""
        if self._stopped:
            return
        want = bool(self.smart or self.rt.outlet_env.outlets)
        if want and self._timer is None:
            self._timer = async_track_time_interval(self.hass, self._scheduled,
                                                    timedelta(seconds=TICK_SEC))
        elif not want and self._timer is not None:
            self._timer()
            self._timer = None
        macs = set(self.rt.outlet_env.outlets)
        for mac in [m for m in self._watch if m not in macs]:
            self._watch.pop(mac)()
        for mac in macs - set(self._watch):
            self._watch[mac] = self.rt.adapter.subscribe(mac, WATCH_FIELDS, self._input_changed)

    def stop(self) -> None:
        self._stopped = True
        for cancel in (self._timer, self._debounce, *self._watch.values()):
            if cancel is not None:
                cancel()
        self._timer = self._debounce = None
        self._watch.clear()

    @callback
    def _input_changed(self, _field: str, _value: str) -> None:
        if self._debounce is not None:
            self._debounce()

        @callback
        def _run(_now: Any) -> None:
            self._debounce = None
            self._scheduled()

        self._debounce = async_call_later(self.hass, DEBOUNCE_SEC, _run)

    @callback
    def _scheduled(self, _now: Any = None) -> None:
        if not self._stopped:
            self.rt.entry.async_create_background_task(self.hass, self.tick(), "sf-control-tick")

    def _humidity(self, mac: str, entity_id: str | None) -> float | None:
        """The configured humidity input: our own sensor from the hub state, else HA's state.

        Our own device counts only while it is online (its sensor shows ``unavailable`` otherwise, which is what the original code read).
        """
        own = mac
        fld = "humidity"
        if entity_id:
            ent = er.async_get(self.hass).async_get(entity_id)
            parts = naming.split_unique_id(ent.unique_id or "") if (
                ent is not None and ent.platform == DOMAIN) else None
            if parts is None:
                st = self.hass.states.get(entity_id)
                try:
                    value = float(st.state)  # type: ignore[union-attr]
                except (AttributeError, ValueError, TypeError):
                    return None
                return value if math.isfinite(value) else None
            own, fld = parts
        adapter = self.rt.adapter
        if not (adapter.available and adapter.device_online(own)):
            return None
        try:
            value = float(adapter.cached(own, fld))  # type: ignore[arg-type]
        except (ValueError, TypeError):
            return None
        return value if math.isfinite(value) else None

    async def tick(self) -> None:
        """One control pass."""
        allow = self.rt.allow_control
        now = time.monotonic()
        for mac, cfg in list(self.smart.items()):
            try:
                dcfg = dehum_config(cfg)
            except (ValueError, TypeError) as err:
                if mac not in self._bad:
                    self._bad.add(mac)
                    _LOGGER.warning("[%s] smart control skipped, invalid setting: %s", mac, err)
                continue
            rh = self._humidity(mac, cfg.get("humidity") or None)
            prev = self._state.get(mac, DehumState(cmd=OFF, since=now))
            nxt = decide(prev, rh, dcfg, now)
            if mac in self._primed and nxt.cmd == prev.cmd:
                self._state[mac] = nxt           # timers only, nothing to send
                continue
            if not allow or mac in self._inflight or not device_reachable(self.rt, mac):
                continue                         # keep the old state: retried on the next tick
            self._inflight.add(mac)
            try:
                sent = await self._actuate(mac, nxt.cmd)
            finally:
                self._inflight.discard(mac)
            if sent and mac in self.smart:
                self._state[mac] = nxt
                self._primed.add(mac)
        await self.rt.outlet_env.tick(allow, now)

    async def _actuate(self, mac: str, cmd: str) -> bool:
        """The dehumidifier in full Manual via apply_bundle. True when sent.

        ``gear`` is the manual gear (``mLevel``); ``auto_gear`` is the one of the Humidity mode, which
        a dehumidifier in Manual does not run at."""
        if cmd == LOW:
            payload: dict[str, Any] = {"mode": "Manual", "onoff": 1, "gear": "Low"}
        elif cmd == HIGH:
            payload = {"mode": "Manual", "onoff": 1, "gear": "High"}
        else:
            payload = {"mode": "Manual", "onoff": 0}
        self.rt.diag.bus_event(f"smart_control {mac} dehumidifier -> {cmd}")
        sent = await self.rt.gate.background(
            Command(mac, "dehumidifier", "apply_bundle", json.dumps(payload)),
            warn=mac not in self._failing)
        if sent:
            self._failing.discard(mac)
        else:
            self._failing.add(mac)
        return sent
