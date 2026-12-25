"""Virtual outlet environment modes (option ``outlet_env``).

Port of. A strip on an external sensor can not run Temperature/Humidity outlet
modes itself (no sensor), so the integration holds the device in Manual and switches the outlet
from the mirrored reading and the strip's targets; "Light Env" follows the day window on any
strip. The chosen mode is shown virtually (``mode_override``). Outlets the device reports in an
environment mode on an external-sensor strip are adopted automatically and persisted.

As in the smart-control loop: an offline device has no readings, a switch is
recorded only once the gate reports it as sent (otherwise retried on the next tick, nothing is
attempted while the strip is offline), and an outlet with a bad setting is skipped and logged
(H2, H3).
"""
from __future__ import annotations

import logging
import math
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from ..const import CONF_OUTLET_ENV
from ..core.api import Command, TempUnit, canonical_mac
from .smart_control.decide import OFF, ON, TempConfig, TempState, decide_light, decide_temp

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
_VIRTUAL_TYPE = {"Temperature": 3, "Humidity": 4, "CO2": 5}
WATCH_FIELDS = ("env_day_start", "env_day_end", "humidity", "env_humi_day", "env_humi_night",
                "env_humi_deadband", "temperature", "env_temp_day", "env_temp_night",
                "env_temp_deadband")


def setting(cfg: Mapping[str, Any], key: str, default: float) -> float:
    """A numeric loop setting; a missing or null value is the default. Raises ValueError/TypeError
    for anything that is not a finite number."""
    raw = cfg.get(key)
    if raw is None:
        return default
    if isinstance(raw, bool):
        raise TypeError(f"{key}: not a number")
    value = float(raw)
    if not math.isfinite(value):
        raise ValueError(f"{key}: not a finite number")
    return value


def device_reachable(rt: SfRuntime, mac: str) -> bool:
    """A device a loop can read from and send to right now."""
    adapter = rt.adapter
    return (rt.hub is not None and rt.hub.has_session(mac) and adapter.available
            and adapter.device_online(mac))


def _mins(value: str | None, default: int) -> int:
    try:
        h, m = str(value).split(":")
        return int(h) * 60 + int(m)
    except (AttributeError, ValueError, TypeError):
        return default


class OutletEnv:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.outlets: dict[str, dict[int, dict[str, Any]]] = {}
        self._state: dict[tuple[str, int], TempState] = {}
        self._primed: set[tuple[str, int]] = set()
        self._setpoint: dict[tuple[str, int], tuple[float, float, str]] = {}
        self._inflight: set[tuple[str, int]] = set()
        self._failing: set[tuple[str, int]] = set()
        self._bad: set[tuple[str, int]] = set()

    # ── configuration ──────────────────────────────────────────────────────

    def apply(self, option: Mapping[str, Any]) -> None:
        """(Re)configure from the option, keeping auto-adopted outlets."""
        explicit: dict[str, dict[int, dict[str, Any]]] = {}
        for mac_raw, outs in (option or {}).items():
            if not isinstance(outs, dict):
                continue
            for n_raw, cfg in outs.items():
                if not isinstance(cfg, dict) or not cfg.get("enabled"):
                    continue
                try:
                    n = int(n_raw)
                except (ValueError, TypeError):
                    continue
                explicit.setdefault(canonical_mac(mac_raw), {})[n] = cfg
        new: dict[str, dict[int, dict[str, Any]]] = {}
        for mac, outs in self.outlets.items():
            for n, cfg in outs.items():
                if cfg.get("_auto"):
                    new.setdefault(mac, {})[n] = cfg
        for mac, outs in explicit.items():
            for n, cfg in outs.items():
                new.setdefault(mac, {})[n] = cfg
        # Temperature/Humidity control only for external-source strips (v3.19.313).
        for mac in [m for m in new if m not in self.rt.mirror.ext_air]:
            for n in list(new[mac]):
                if (new[mac][n].get("mode") or "Temperature") != "Light Env":
                    self.rt.adapter.publish(mac, f"outlet_{n}_mode", "Manual")
                    new[mac].pop(n, None)
            if not new[mac]:
                new.pop(mac, None)
        for key in list(self._state):
            if key[1] not in new.get(key[0], {}):
                self._forget(key)
        self._bad.clear()
        self.outlets = new
        self.rt.control.refresh()
        for mac, outs in self.outlets.items():
            for n in outs:
                self._publish_mode(mac, n)

    def _forget(self, key: tuple[str, int]) -> None:
        self._state.pop(key, None)
        self._primed.discard(key)
        self._setpoint.pop(key, None)
        self._failing.discard(key)
        self._bad.discard(key)

    def release(self, mac: str, n: int) -> None:
        """Hand an outlet back."""
        outs = self.outlets.get(mac)
        if outs and n in outs:
            del outs[n]
            if not outs:
                del self.outlets[mac]
        self._forget((mac, n))
        self.rt.control.refresh()

    def release_all(self, mac: str) -> None:
        """A strip is no longer external: its env outlets run natively."""
        for n, cfg in list(self.outlets.get(mac, {}).items()):
            if (cfg.get("mode") or "Temperature") == "Light Env":
                continue
            self.rt.adapter.publish(mac, f"outlet_{n}_mode", "Manual")
            self.release(mac, n)
            self._persist(mac, n, None)

    def maybe_adopt(self, mac: str, n: int, mode_type: Any, temp_add: Any, humi_add: Any,
                    mode: str | None = None) -> None:
        """Adopt an env-mode outlet on an external-sensor strip."""
        if mac not in self.rt.mirror.ext_air:
            return
        try:
            mt = int(mode_type)
        except (ValueError, TypeError):
            return
        fan = (mode or "").startswith("Fan (")      # S-Station fan: shares modeType 3/4
        if mt == 3 and not fan:
            cfg = {"enabled": True, "mode": "Temperature", "_auto": True,
                   "dir": "Heating" if temp_add == 1 else "Cooling"}
        elif mt == 4 and not fan:
            cfg = {"enabled": True, "mode": "Humidity", "_auto": True,
                   "dir": "Humidifying" if humi_add == 1 else "Dehumidifying"}
        elif fan or mt in (1, 2, 5, 7, 8, 13, 14, 15, 16):
            if n in self.outlets.get(mac, {}):
                self.release(mac, n)
            self._persist(mac, n, None)
            return
        else:
            return        # modeType 0 is our own Manual parking
        existing = self.outlets.get(mac, {}).get(n)
        if existing is not None:
            if not existing.get("_auto"):
                return
            if existing.get("mode") == cfg["mode"] and existing.get("dir") == cfg["dir"]:
                return
            self._forget((mac, n))
        self.outlets.setdefault(mac, {})[n] = cfg
        self.rt.diag.bus_event(f"outlet_env adopt {mac} O{n} {cfg['mode']}/{cfg['dir']}")
        self._persist(mac, n, cfg)
        self.rt.control.refresh()
        self._publish_mode(mac, n)

    def _persist(self, mac: str, n: int, cfg: Mapping[str, Any] | None) -> None:
        """Keep adoption across restarts in ``outlet_env``."""
        oe = {**(self.rt.options.current().get(CONF_OUTLET_ENV) or {})}
        per = {**(oe.get(mac) or {})}
        if cfg is None:
            if str(n) not in per:
                return
            per.pop(str(n), None)
        else:
            if per.get(str(n)) == dict(cfg):
                return
            per[str(n)] = dict(cfg)
        if per:
            oe[mac] = per
        else:
            oe.pop(mac, None)
        self.rt.options.update({CONF_OUTLET_ENV: oe})

    # ── virtual display ────────────────────────────────────────────────────

    def _publish_mode(self, mac: str, n: int) -> None:
        cfg = self.outlets.get(mac, {}).get(n)
        if not cfg:
            return
        mode = cfg.get("mode") or "Temperature"
        self.rt.adapter.publish(mac, f"outlet_{n}_mode", mode)
        d = str(cfg.get("dir") or "").lower()
        if mode == "Light Env":
            return
        if mode == "Humidity":
            self.rt.adapter.publish(mac, f"outlet_{n}_humidity_device",
                                    "Dehumidifying" if d.startswith("dehum") else "Humidifying")
        else:
            self.rt.adapter.publish(mac, f"outlet_{n}_temp_device",
                                    "Heating" if d.startswith("heat") else "Cooling")

    def mode_override(self, mac: str, fld: str, value: str) -> str:
        """Device-reported Manual -> the virtual mode of a driven outlet."""
        outs = self.outlets.get(mac)
        if not outs or not fld.startswith("outlet_"):
            return value
        head, _, tail = fld[len("outlet_"):].partition("_")
        if not head.isdigit() or tail not in ("mode", "temp_device", "humidity_device"):
            return value
        cfg = outs.get(int(head))
        if not cfg:
            return value
        d = str(cfg.get("dir") or "").lower()
        if tail == "mode":
            return str(cfg.get("mode") or value)
        if cfg.get("mode") == "Light Env":
            return value
        if tail == "humidity_device":
            return "Dehumidifying" if d.startswith("dehum") else "Humidifying"
        return "Heating" if d.startswith("heat") else "Cooling"

    def modetype_override(self, mac: str, n: int, mode_type: Any) -> Any:
        cfg = self.outlets.get(mac, {}).get(n)
        if not cfg:
            return mode_type
        return _VIRTUAL_TYPE.get(cfg.get("mode"), mode_type)  # type: ignore[arg-type]

    # ── control pass ───────────────────────────────────────────────────────

    def is_day(self, mac: str) -> bool:
        """Day window from the Environment targets, day when unset."""
        start = _mins(self.rt.adapter.cached(mac, "env_day_start"), 5 * 60)
        end = _mins(self.rt.adapter.cached(mac, "env_day_end"), 20 * 60)
        now = dt_util.now()
        cur = now.hour * 60 + now.minute
        return start <= cur < end if start <= end else (cur >= start or cur < end)

    def _number(self, mac: str, fld: str) -> float | None:
        """A hub value of an online device (an offline one has none)."""
        adapter = self.rt.adapter
        if not (adapter.available and adapter.device_online(mac)):
            return None
        try:
            value = float(adapter.cached(mac, fld))  # type: ignore[arg-type]
        except (ValueError, TypeError):
            return None
        return value if math.isfinite(value) else None

    def _reading(self, mac: str, fld: str) -> float | None:
        """Air reading in the display unit the targets use (sensor state in the original code)."""
        v = self._number(mac, fld)
        if v is not None and fld == "temperature" and self.rt.unit is TempUnit.FAHRENHEIT:
            v = v * 9 / 5 + 32
        return v

    def _decide(self, mac: str, n: int, cfg: Mapping[str, Any], day: bool,
                now: float) -> tuple[TempState, TempState] | None:
        """(previous, next) state of one outlet; None when its target is unknown."""
        key = (mac, n)
        mode = cfg.get("mode") or "Temperature"
        d = str(cfg.get("dir", "")).lower()
        if mode == "Light Env":
            cmd = decide_light(day, d)
            prev = self._state.get(key, TempState(cmd=OFF, since=now))
            return prev, (prev if prev.cmd == cmd else TempState(cmd=cmd, since=now))
        part = "day" if day else "night"
        if mode == "Humidity":
            reading = self._reading(mac, "humidity")
            target = self._number(mac, f"env_humi_{part}")
            deadband = self._number(mac, "env_humi_deadband")
            direction = "cool" if d.startswith("dehum") else "heat"
            dz_default = 2.0
        else:
            reading = self._reading(mac, "temperature")
            target = self._number(mac, f"env_temp_{part}")
            deadband = self._number(mac, "env_temp_deadband")
            direction = "heat" if d.startswith("heat") else "cool"
            dz_default = 1.1111
        if target is None:
            return None
        tcfg = TempConfig(
            target=target,
            deadband=setting(cfg, "deadband", deadband if deadband is not None else dz_default),
            direction=direction, min_on_s=setting(cfg, "min_on_s", 120),
            min_off_s=setting(cfg, "min_off_s", 120))
        dwell = max(tcfg.min_on_s, tcfg.min_off_s)
        prev = self._state.get(key, TempState(cmd=OFF, since=now - dwell))
        sp = (round(target, 4), round(tcfg.deadband, 4), direction)
        if key in self._primed and self._setpoint.get(key) != sp:
            prev = TempState(cmd=prev.cmd, since=now - dwell)     # new setpoint: dwell reset
            self._state[key] = prev
        self._setpoint[key] = sp
        return prev, decide_temp(prev, reading, tcfg, now)

    async def tick(self, allow: bool, now: float) -> None:
        """One pass over every env-driven outlet."""
        for mac, outs in list(self.outlets.items()):
            ext = mac in self.rt.mirror.ext_air
            day = self.is_day(mac)
            for n, cfg in list(outs.items()):
                mode = cfg.get("mode") or "Temperature"
                if not ext and mode != "Light Env":
                    continue
                self._publish_mode(mac, n)
                key = (mac, n)
                try:
                    step = self._decide(mac, n, cfg, day, now)
                except (ValueError, TypeError) as err:
                    if key not in self._bad:
                        self._bad.add(key)
                        _LOGGER.warning("[%s] env outlet O%s skipped, invalid setting: %s",
                                        mac, n, err)
                    continue
                if step is None:
                    continue
                prev, nxt = step
                if key in self._primed and nxt.cmd == prev.cmd:
                    self._state[key] = nxt
                    continue
                if not allow or key in self._inflight or not device_reachable(self.rt, mac):
                    continue                     # keep the old state: retried on the next tick
                self._inflight.add(key)
                try:
                    sent = await self._switch(mac, n, nxt.cmd)
                finally:
                    self._inflight.discard(key)
                if sent and n in self.outlets.get(mac, {}):
                    self._state[key] = nxt
                    self._primed.add(key)

    async def _switch(self, mac: str, n: int, cmd: str) -> bool:
        key = (mac, n)
        self.rt.diag.bus_event(f"outlet_env {mac} O{n} -> {cmd}")
        sent = await self.rt.gate.background(
            Command(mac, f"outlet_{n}", None, "ON" if cmd == ON else "OFF"),
            warn=key not in self._failing)
        if sent:
            self._failing.discard(key)
        else:
            self._failing.add(key)
        return sent
