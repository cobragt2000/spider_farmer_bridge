"""One entry's learning passes, capture and publishing (original, HA glue).

The original code kept this state as about eleven ad-hoc ``_ai_*`` attributes on the bus object; here one :class:`Learner` owns it and ends with the entry.

Changed ("Adaptive climate"):

- M1: the publish dedupe ignores the bookkeeping counters (``samples``, ``n``, ``store_*``,
  ``history_days``). The original code compared the whole payload, so the store
  counters that move with every capture defeated it. A result whose model did not change is
  re-published at most every ``COUNTER_REFRESH_S`` to refresh the counters; ``last_fit`` stays the
  time of the last real change.
- M3: the 1/3/7-day levels use :class:`~.window.WindowedFit` instead of a full refit per pass.
- ``sf.ai_learn(days)`` sets the recorder window for the following passes; the original next
  15-s tick fell back to 10 days (Low).
- A snapshot whose device state is unknown is not stored (the original code stored it as "off").
- Every pass also fits the heat model (thermal.py) and publishes it as ``thermal``; the sensor
  state combines it with the rate models (learn.combine). Passes run hourly (feature.py), so the
  slow analyses are fresh on every pass. The recorder path also reads the ambient reference's
  history (``ai_ambient_temp``); the store path reads it from the captured ``ambient_temperature``.
  A power input is stored when it moves past its own step (classify.snapshot_changed).
"""
from __future__ import annotations

import asyncio
import json
import logging
import sqlite3
import time
from collections.abc import Mapping, Sequence
from datetime import timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.components.recorder import get_instance, history
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from . import blas
from . import classify as C
from . import controller as Ctrl
from .learn import (
    READINESS_SPAN_S,
    THERMAL_MAX_DAYS,
    combine,
    learn,
    learn_incremental,
    learn_windowed,
    thermal_result,
    to_celsius,
    to_display_units,
)
from .model import DENOISE_FRAMES, DENOISE_HALF_SEC, FULL_SPAN_S, IncrementalFit, Sample
from .series import UNKNOWN_HOLD_S, build_panel_series, merge_history, num, row_ts
from .vpd_settings import gain_overrides, vpd_config
from .window import WindowedFit

if TYPE_CHECKING:
    from .source import HubView
    from .store import AiStore

_LOGGER = logging.getLogger(__name__)

BACKFILL_DAYS = 10.0                      # recorder window
CAPTURE_POLL_S = 5.0                      #
CAPTURE_FRAME_S = 6.0
CAPTURE_IDLE_S = 300.0
SLOW_ANALYSIS_EVERY_S = 600.0             #
HISTORY_OVERLAP_S = 600.0                 #
HISTORY_FULL_REFRESH_S = 6 * 3600.0
RECENT_WINDOW_S = 300.0                   # capture-rate readout
COUNTER_REFRESH_S = 300.0                 # M1
REFIT_S = 3600.0                          # default learning-pass cadence, published as refit_s
THERMAL_FULL_S = 6 * 3600.0                # heat model from scratch this often at 10 days (a
#                                            shorter window in proportion); refreshed in between
FAST_REFIT_S = 300.0                      # "I want it now" learn level: refit every ~5 min
STORE_GAP_S = 2 * CAPTURE_IDLE_S          # no capture this long: the store has a gap
_VOLATILE = ("samples", "store_rows", "store_recent", "store_bytes", "store_first", "store_last",
             "store_days", "history_days", "control")


def store_fields(res: dict[str, Any]) -> dict[str, Any]:
    """The store coverage attributes of a store-path result."""
    st = res.pop("_store_stats", {}) or {}
    res["store_enabled"] = True
    res["store_rows"] = int(st.get("samples") or 0)
    res["store_recent"] = int(res.pop("_store_recent", 0) or 0)
    res["store_recent_s"] = RECENT_WINDOW_S
    res["store_bytes"] = int(res.pop("_store_bytes", 0) or 0)
    first, last = st.get("first"), st.get("last")
    if first and last:
        days_span = max(0.0, (float(last) - float(first)) / 86400.0)
        res["store_first"] = float(first)
        res["store_last"] = float(last)
        res["store_days"] = round(days_span, 1)
        res["history_days"] = round(days_span)
    return res


def control_signature(control: Mapping[str, Any]) -> dict[str, Any]:
    """The decision-relevant subset of a control block.

    ``control`` is otherwise volatile (see ``_VOLATILE``) so tick-to-tick VPD/setpoint
    telemetry doesn't churn the sensor. But enabling/disabling control, or a change in
    what it would dispatch, MUST republish — else the card's Live state never appears.
    Live-only fields (measured_vpd, setpoint, notes) stay out; command outputs are rounded
    to whole percent so sub-1% jitter doesn't force a write.
    """
    cmds = control.get("commands") or []
    return {
        "mode": control.get("mode"),
        "enabled": control.get("enabled"),
        "shadow": control.get("shadow"),
        "allow": control.get("allow"),
        "target_vpd": control.get("target_vpd"),
        "leaf_offset": control.get("leaf_offset"),
        "dispatch": control.get("dispatch"),
        "commands": sorted(
            [c.get("key"), c.get("metric"), round(float(c.get("output") or 0.0))]
            for c in cmds if isinstance(c, Mapping)
        ),
    }


def dedupe_body(res: Mapping[str, Any]) -> str:
    """The result without bookkeeping counters: what counts as a real change (M1)."""

    def strip(part: Any) -> Any:
        if not isinstance(part, Mapping):
            return part
        out = {k: v for k, v in part.items() if k not in _VOLATILE}
        models = out.get("models")
        if isinstance(models, Mapping):
            out["models"] = {m: ({k: v for k, v in md.items() if k != "n"}
                                 if isinstance(md, Mapping) else md)
                             for m, md in models.items()}
        for reg in ("day", "night"):
            if reg in out:
                out[reg] = strip(out[reg])
        return out

    body = strip(res)
    ctrl = res.get("control")
    if isinstance(ctrl, Mapping):
        body["control_sig"] = control_signature(ctrl)
    return json.dumps(body, sort_keys=True)


def store_series(samples: Sequence[Sample], devices: Sequence[str]
                 ) -> tuple[list[tuple[float, float | None]],
                            dict[str, list[tuple[float, float | None]]],
                            list[tuple[float, float | None]]]:
    """(temperature, device efforts, ambient temperature) series of store samples; a stretch
    without captures longer than STORE_GAP_S is unknown (not the last value held)."""
    temp: list[tuple[float, float | None]] = []
    amb: list[tuple[float, float | None]] = []
    outs: dict[str, list[tuple[float, float | None]]] = {d: [] for d in devices}
    prev: float | None = None
    for smp in samples:
        if prev is not None and smp.t - prev > STORE_GAP_S:
            temp.append((prev + STORE_GAP_S, None))
            amb.append((prev + STORE_GAP_S, None))
        temp.append((smp.t, smp.metrics.get("temperature")))
        amb.append((smp.t, smp.outputs.get("ambient_temperature")))
        for d in devices:
            outs[d].append((smp.t, smp.outputs.get(d)))
        prev = smp.t
    return temp, outs, amb


class Learner:
    """Adaptive-climate passes for one entry. Observe only: never sends a device command."""

    def __init__(self, hass: HomeAssistant, view: HubView, store: AiStore | None,
                 zones: Sequence[Mapping[str, Any]], publish: Any,
                 panels: Sequence[str] = ()) -> None:
        self.hass = hass
        self.view = view
        self.store = store
        self.zones = list(zones)
        # Per-panel opt-in (contract:config:ai_panels): empty = every qualifying controller
        #; a non-empty allow-list restricts capture and learning to these slots.
        self.panels = list(panels)
        self._publish_raw = publish             # (mac, json str) -> None
        self.days = BACKFILL_DAYS
        self.lock = asyncio.Lock()
        self.closed = False
        self.last_fit_mono = 0.0
        self._hist: dict[str, dict[str, Any]] = {}
        self._inc: dict[str, tuple[Any, IncrementalFit]] = {}
        self._win: dict[str, tuple[Any, WindowedFit]] = {}
        self._slow: dict[str, tuple[float, dict[str, Any]]] = {}
        self._tsamples: dict[str, tuple[Any, list[Sample]]] = {}   # heat-model window per panel
        # Last full heat-model fit per panel: (key, monotonic start, what a refresh takes over).
        self._thermal_full: dict[str, tuple[Any, float, dict[str, Any]]] = {}
        self._published: dict[str, tuple[str, float, float]] = {}
        self.last_vals: dict[str, dict[str, float]] = {}
        self.last_write: dict[str, float] = {}
        self._unknown_since: dict[str, dict[str, float]] = {}
        # VPD shadow control (observe-only): latest plan + previous outputs per panel.
        self._control: dict[str, Ctrl.PanelPlan] = {}
        self._control_prev: dict[str, dict[str, float]] = {}
        # Per-panel last-refit (monotonic): the tick fires fast; each panel refits on its
        # own learn-level cadence (hourly, or ~5 min on "now").
        self._refit_mono: dict[str, float] = {}
        self._refit_win: dict[str, float] = {}  # learn window of that refit; a change is due at once
        # Real-time shadow control (observe-only): the latest full result per panel (so the
        # plan can be recomputed from live readings between refits) and the last payload
        # actually published (so a live refresh writes only on a real change).
        self._last_res: dict[str, dict[str, Any]] = {}
        self._live_payload: dict[str, str] = {}

    # ── classification ─────────────────────────────────────────────────────

    def _selected(self, slot: str) -> bool:
        """Whether this controller slot is in the opt-in (empty list = all; original)."""
        return not self.panels or slot in self.panels

    def classify(self, panel: str, zone: Mapping[str, Any] | None) -> dict[str, Any]:
        roles = C.outlet_roles(self.view.card_options(panel))
        return C.classify(self.view, panel, zone, roles)

    def learnable_panels(self, slots: Sequence[str]) -> list[str]:
        """Non-absorbed panels with metrics and a device, in slot order."""
        out = []
        for slot in sorted(set(slots)):
            kind, z = C.resolve_panel(slot, self.zones)
            if kind == "absorbed" or not self._selected(slot):
                continue
            c = self.classify(slot, z if kind == "zone" else None)
            if c["metrics"] and c["devices"]:
                out.append(slot)
        return out

    def target_panel(self, panel: str | None) -> str:
        """The panel a profile action works on."""
        self.view.refresh()
        slots = sorted(set(self.view.slots().values()))
        if panel:
            zone = next((z for z in self.zones if z.get("id") == panel), None)
            if zone is not None and zone.get("sensor_panel"):
                return str(zone["sensor_panel"])
            if panel in slots:
                kind, z = C.resolve_panel(panel, self.zones)
                if kind == "absorbed" and z and z.get("sensor_panel"):
                    return str(z["sensor_panel"])
                return panel
        learnable = self.learnable_panels(slots)
        if learnable:
            return learnable[0]
        for slot in slots:
            if C.resolve_panel(slot, self.zones)[0] != "absorbed":
                return slot
        return panel or ""

    def profile_meta(self, panel: str) -> dict[str, Any]:
        """Saved with a profile."""
        kind, z = C.resolve_panel(panel, self.zones)
        classified = self.classify(panel, z if kind == "zone" else None)
        return {"devices": sorted(classified.get("devices", {}).keys()),
                "zone": (z or {}).get("name"), "panel": panel}

    # ── capture (store on) ─────────────────────────────────────────────────

    async def capture(self) -> None:
        """Event-driven capture into the store."""
        store = self.store
        if store is None or self.closed or store.closed:
            return
        self.view.refresh()
        now = dt_util.utcnow().timestamp()
        rows: list[tuple[str, dict[str, float]]] = []
        for slot in self.view.slots().values():
            kind, z = C.resolve_panel(slot, self.zones)
            if kind == "absorbed" or not self._selected(slot):
                continue
            classified = self.classify(slot, z if kind == "zone" else None)
            if not classified["metrics"] or not classified["devices"]:
                continue
            vals = self._known(slot, C.encode_snapshot(classified, self.view), now)
            if vals is None or not any(m in vals for m in classified["metrics"]):
                continue
            at, ah = C.ambient_ids(self.view.card_options(slot))
            for key, eid in (("ambient_temperature", at), ("ambient_humidity", ah)):
                if eid:
                    raw, unit = self.view.foreign(eid)
                    av = num(raw)
                    if av is not None and key == "ambient_temperature":
                        av = to_celsius(av, unit)
                    if av is not None:
                        vals[key] = av
            idle_due = (now - self.last_write.get(slot, 0.0)) >= CAPTURE_IDLE_S
            power = [d for d, spec in classified["devices"].items() if spec["effort"] == "power"]
            if not (idle_due or C.snapshot_changed(self.last_vals.get(slot), vals,
                                                   list(classified["metrics"]), power)):
                continue
            rows.append((slot, vals))
            self.last_vals[slot] = vals
            self.last_write[slot] = now
        if not rows:
            return

        def _write() -> None:
            for slot, vals in rows:
                store.append(slot, now, vals)

        try:
            await self.hass.async_add_executor_job(_write)
        except sqlite3.ProgrammingError:
            if not store.closed:
                raise
        except Exception:
            _LOGGER.exception("sf ai_store: capture write failed")

    def _known(self, slot: str, raw: dict[str, float | None],
               now: float) -> dict[str, float] | None:
        """Unknown device inputs pause the capture for up to UNKNOWN_HOLD_S, then count as off."""
        gone = [k for k, v in raw.items() if v is None]
        since = self._unknown_since.setdefault(slot, {})
        for k in [k for k in since if k not in gone]:
            del since[k]
        for k in gone:
            since.setdefault(k, now)
        if any(now - since[k] < UNKNOWN_HOLD_S for k in gone):
            return None
        return {k: (0.0 if v is None else v) for k, v in raw.items()}

    # ── learning passes ────────────────────────────────────────────────────

    async def learn_all(self, days: float | None = None, force: bool = False,
                        now: bool = False) -> None:
        """A pass over every panel; skips when one runs unless ``force``. ``now`` (the
        sf.ai_learn action) refits every panel whether or not its cadence is due."""
        if days:
            self.days = float(days)
        if self.lock.locked() and not force:
            _LOGGER.debug("sf ai_learn: a pass is already running — skipping this trigger")
            return
        async with self.lock:
            if force:
                self.last_fit_mono = 0.0
                self._slow.clear()
            if force or now:
                self._thermal_full.clear()
            self.view.refresh()
            for mac, slot in self.view.slots().items():
                if self.closed or (self.store is not None and self.store.closed):
                    return
                kind, z = C.resolve_panel(slot, self.zones)
                if kind == "absorbed" or not self._selected(slot):
                    continue
                now_m = time.monotonic()
                interval = self._panel_refit_s(slot)
                last = self._refit_mono.get(slot, 0.0)
                win = self._panel_window(slot)
                same_win = self._refit_win.get(slot, win) == win
                if (not (force or now) and same_win and last
                        and now_m - last < interval - FAST_REFIT_S / 2.0):
                    continue                     # not due yet at this panel's cadence
                self._refit_mono[slot] = now_m
                self._refit_win[slot] = win
                try:
                    await self.learn_panel(slot, mac, self.days, z if kind == "zone" else None)
                except Exception:
                    if self.closed or (self.store is not None and self.store.closed):
                        return
                    _LOGGER.exception("sf ai_learn: pass failed for panel %s (%s)", slot, mac)

    def _panel_refit_s(self, panel: str) -> float:
        """This panel's refit cadence: fast (~5 min) on the 'now' learn level, else hourly.

        Defaults to the hourly cadence for a view without card options (minimal test doubles).
        """
        try:
            level = str(C.card_opt(self.view.card_options(panel), "learn_level")
                        or "slow").strip().lower()
        except Exception:
            return REFIT_S
        return FAST_REFIT_S if level == "now" else REFIT_S

    def _panel_window(self, panel: str) -> float:
        """The panel's learn window in days (0 = all data, also without card options)."""
        try:
            return C.learn_window_days(self.view.card_options(panel))
        except Exception:
            return 0.0

    async def _run_thermal(self, panel: str, key: Any, days: float, job: Any) -> dict[str, Any]:
        """Fit the heat model of a ``days`` window: from scratch every THERMAL_FULL_S (at 10 days),
        a cheap refresh from the last full fit in between."""
        every = THERMAL_FULL_S * min(1.0, days / THERMAL_MAX_DAYS)
        started = time.monotonic()
        ent = self._thermal_full.get(panel)
        full = not (ent and ent[0] == key and started - ent[1] < every - FAST_REFIT_S / 2.0)
        keep: dict[str, Any] = {} if full or ent is None else ent[2]

        def _job() -> dict[str, Any]:
            with blas.one_thread():
                out: dict[str, Any] = job(keep)
            return out

        thermal: dict[str, Any] = await self.hass.async_add_executor_job(_job)
        if full and thermal.get("status") == "ok":
            self._thermal_full[panel] = (key, started, keep)
        return thermal

    @staticmethod
    def _thermal_inputs(classified: Mapping[str, Any]) -> tuple[Any, ...]:
        units, kinds = C.thermal_kinds(classified)
        return (tuple(sorted(units.items())), tuple(sorted(kinds.items())))

    def _slow_cached(self, panel: str) -> dict[str, Any] | None:
        ent = self._slow.get(panel)
        if ent and time.time() - ent[0] < SLOW_ANALYSIS_EVERY_S:
            return ent[1]
        return None

    async def learn_panel(self, panel: str, mac: str, days: float = BACKFILL_DAYS,
                          zone: Mapping[str, Any] | None = None) -> dict[str, Any]:
        """Classify, learn, publish one panel."""
        classified = self.classify(panel, zone)
        lights = C.light_keys(list(classified["devices"]), classified["devices"])
        if not classified["metrics"] or not classified["devices"]:
            res: dict[str, Any] = {"confidence": 0.0, "models": {}, "samples": 0}
        elif self.store is not None:
            res = await self._store_pass(panel, classified, lights)
        else:
            res = await self._recorder_pass(panel, classified, lights, days)
        if "_slow" in res:
            self._slow[panel] = (time.time(), res.pop("_slow"))
        thermal: dict[str, Any] | None = None
        job = res.pop("_thermal_job", None)
        if job is not None:
            if panel not in self._last_res:
                # First pass since the start: the heat model takes a while, so show the models and
                # the live control plan now instead of the values restored from before the restart.
                self._finish(panel, mac, dict(res), {"status": "pending"}, classified, days, zone)
            thermal = await self._run_thermal(panel, *job)
        return self._finish(panel, mac, res, thermal, classified, days, zone)

    def _finish(self, panel: str, mac: str, res: dict[str, Any], thermal: dict[str, Any] | None,
                classified: dict[str, Any], days: float,
                zone: Mapping[str, Any] | None) -> dict[str, Any]:
        """Add what the card needs around the models and publish."""
        if thermal is not None:
            res["thermal"] = thermal
        if classified["metrics"] and classified["devices"]:
            combine(res, thermal)
        res["refit_s"] = self._panel_refit_s(panel)
        res["days"] = days
        if zone:
            res["zone"] = C.zone_summary(zone, classified)
        meta = C.device_meta(classified, panel, self.view)
        if meta:
            res["device_meta"] = meta
        if classified["metrics"] and classified["devices"]:
            self._shadow_control(panel, classified, res)
        self._last_res[panel] = res
        return self._publish(mac, res)

    def _shadow_control(self, panel: str, classified: Mapping[str, Any],
                        res: dict[str, Any]) -> None:
        """Observe-only VPD control: compute the plan, log it, stash it. NEVER actuates.

        Runs on each learning pass (hourly); a faster dedicated control tick, and acting
        on plan.decision.dispatch, are later (live) refinements. Guarded so a control-hook
        error can never break a learning pass.
        """
        try:
            co = self.view.card_options(panel)
            config = vpd_config(co)
            if not config.enabled:
                self._control.pop(panel, None)
                return
            snap = C.encode_snapshot(classified, self.view)
            # encode_snapshot reads the device's cached value, which is the store/wire unit
            # (°C) regardless of the HA display unit. Tell the controller °C so it does not
            # re-interpret a °C reading as °F and double-convert it (wrong measured VPD and
            # setpoint temperature for Fahrenheit users).
            unit = "°C"
            # The published temperature model is in the DISPLAY unit; the lever math runs in
            # °C (matching the reading above), so convert a Fahrenheit temperature model back to
            # per-°C before decide inverts it — else the heater/cooler/blower output is mis-scaled.
            disp_unit = self.view.display_unit(classified["metrics"].get("temperature"))
            models_c = Ctrl.models_in_celsius(res.get("models") or {}, disp_unit)
            # Levers the controller can plan with: outlets the user gave a role, PLUS the
            # built-in accessories whose device type IS a known lever (humidifier / dehumidifier
            # / heater / cooler) — the typical SF setup. Lights stay disturbances. The blower is
            # an ambient-coupled two-metric lever: decide infers which metric it moves, and the
            # sign, per tick from the learned vent gains + the live intake readings.
            roles: dict[str, Any] = {}
            blowers: list[str] = []
            for dkey, spec in classified["devices"].items():
                base = str(dkey).rpartition(":")[2]
                if base == "blower" and spec.get("effort") == "speed":
                    blowers.append(dkey)
                    continue
                role = spec.get("role")
                if not role and base in Ctrl.ROLE_SPEC:
                    role = base
                if role:
                    roles[dkey] = role
            specs = classified["devices"]
            devices = (Ctrl.devices_from_roles(roles, specs=specs)
                       + Ctrl.ambient_levers(blowers, specs=specs))
            at, ah = C.ambient_ids(co)
            ambient: dict[str, float] = {}
            if at:
                raw, u = self.view.foreign(at)
                v = num(raw)
                if v is not None:
                    ambient["temperature"] = to_celsius(v, u)
            if ah:
                raw, _u = self.view.foreign(ah)
                v = num(raw)
                if v is not None:
                    ambient["humidity"] = v
            plan = Ctrl.plan_panel(
                models=models_c,
                temp_display=snap.get("temperature"),
                rh_pct=snap.get("humidity"),
                temp_unit=unit,
                devices=devices,
                config=config,
                overrides=gain_overrides(co),
                prev_output=self._control_prev.get(panel, {}),
                ambient=ambient,
                follow=self.view.follow(panel),
                outputs={k: snap.get(k) for k in specs},
                show_unit=disp_unit,
            )
            self._control[panel] = plan
            res["control"] = Ctrl.plan_summary(plan, config)   # rides ai_confidence for the card
            if plan.decision is not None:
                self._control_prev[panel] = {c.key: c.output_pct
                                             for c in plan.decision.commands}
                cmds = ", ".join(f"{c.key}={c.output_pct:g}%"
                                 for c in plan.decision.commands) or "hold"
                _LOGGER.debug("sf ai_control[%s] shadow=%s dispatch=%s: %s",
                              panel, config.shadow, plan.decision.dispatch, cmds)
        except Exception:
            _LOGGER.exception("sf ai_control: shadow plan failed for panel %s", panel)

    async def _store_pass(self, panel: str, classified: Mapping[str, Any],
                          lights: Sequence[str]) -> dict[str, Any]:
        store = self.store
        assert store is not None
        metrics = list(classified["metrics"])
        devices = list(classified["devices"])
        win = C.learn_window_days(self.view.card_options(panel))
        now = time.time()
        since = max(0.0, now - win * 86400.0) if win > 0 else 0.0
        span = win * 86400.0 if win > 0 else FULL_SPAN_S
        denoise = min(DENOISE_HALF_SEC, DENOISE_FRAMES * CAPTURE_FRAME_S)
        recent_since = now - RECENT_WINDOW_S
        slow = self._slow_cached(panel)
        key = (id(store), store.generation, tuple(metrics), tuple(devices), tuple(lights),
               denoise, win)

        def _load(a: float, b: float | None) -> list[Any]:
            return store.samples(panel, metrics, a, b)

        unit = self.view.display_unit(classified["metrics"].get("temperature"))
        amb_id = C.ambient_ids(self.view.card_options(panel))[0] or None
        # The heat model follows the learn level like the rate models, up to THERMAL_MAX_DAYS.
        tdays = min(win, THERMAL_MAX_DAYS) if win > 0 else THERMAL_MAX_DAYS
        th_key = (id(store), store.generation, tuple(metrics), amb_id, str(unit), tdays,
                  self._thermal_inputs(classified))

        def _fit() -> dict[str, Any]:
            cov = store.stats(panel)
            if win > 0:
                went = self._win.get(panel)
                if went is None or went[0] != key:
                    went = self._win[panel] = (key, WindowedFit(
                        IncrementalFit(metrics, devices, lights, denoise)))
                wf = went[1]
                totals = wf.update(_load, cov["first"], cov["last"], since)
                window = store.samples(panel, metrics, since) if slow is None else None
                out = learn_windowed(wf.inc, totals, window, slow=slow, span=span,
                                     denoise_sec=denoise, blocks=wf.day_blocks)
            else:
                ient = self._inc.get(panel)
                if ient is None or ient[0] != key:
                    ient = self._inc[panel] = (key, IncrementalFit(metrics, devices, lights,
                                                                   denoise))
                inc = ient[1]
                totals = inc.update(_load, cov["first"], cov["last"])
                readiness: list[Any] = []
                if slow is None and cov["last"] is not None:
                    readiness = store.samples(
                        panel, metrics, max(float(cov["first"]), cov["last"] - READINESS_SPAN_S))
                out = learn_incremental(inc, totals, readiness, slow=slow, full_span_s=span)
            out["_store_stats"] = store.stats(panel)
            out["_store_bytes"] = store.size_bytes()
            out["_store_recent"] = store.recent_samples(panel, recent_since)
            out["profiles"] = store.list_profiles()
            return out

        def _fit_one_thread() -> dict[str, Any]:
            with blas.one_thread():
                return _fit()

        def _heat(keep: dict[str, Any]) -> dict[str, Any]:
            t_since = now - tdays * 86400.0
            temp, outs, amb = store_series(
                self._thermal_window(store, panel, metrics, t_since, tdays), devices)
            return thermal_result(temp, outs, classified, ambient_c=amb, ambient_id=amb_id,
                                  t0=t_since, t1=now, unit=unit, now=now, keep=keep)

        res = await self.hass.async_add_executor_job(_fit_one_thread)
        if "temperature" in metrics:
            res["_thermal_job"] = (th_key, tdays, _heat)
        slow_new = res.pop("_slow", None)
        res = store_fields(to_display_units(res, unit))
        if slow_new is not None:
            res["_slow"] = slow_new
        return res

    def _thermal_window(self, store: AiStore, panel: str, metrics: Sequence[str], since: float,
                        days: float) -> list[Sample]:
        """The heat model's store window; after the first pass only new rows are read."""
        key = (id(store), store.generation, tuple(metrics), days)
        ent = self._tsamples.get(panel)
        if ent is None or ent[0] != key or not ent[1]:
            rows = store.samples(panel, metrics, since)
        else:
            rows = [smp for smp in ent[1] if smp.t >= since]
            rows += store.samples(panel, metrics, ent[1][-1].t + 1e-6)
        self._tsamples[panel] = (key, rows)
        return rows

    async def _recorder_pass(self, panel: str, classified: Mapping[str, Any],
                             lights: Sequence[str], days: float) -> dict[str, Any]:
        refs = C.refs_of(classified)
        amb_id = C.ambient_ids(self.view.card_options(panel))[0]
        amb_ref = C.foreign(amb_id) if amb_id else None
        if amb_ref is not None and amb_ref not in refs:
            refs.append(amb_ref)
        raw = await self.fetch_history_cached(panel, refs, days)
        slow = self._slow_cached(panel)
        temp_ref = classified["metrics"].get("temperature")
        unit = self.view.display_unit(temp_ref)
        amb_unit = self.view.foreign(amb_id)[1] if amb_id else None
        now = time.time()
        th_key = ("recorder", days, amb_id, str(unit), self._thermal_inputs(classified))

        series: list[tuple[Any, Any]] = []

        def _run() -> dict[str, Any]:
            ms, os_ = build_panel_series(raw, classified)
            out = learn(ms, os_, slow=slow, light_keys=lights)
            series.append((ms, os_))
            return out

        def _run_one_thread() -> dict[str, Any]:
            with blas.one_thread():
                return _run()

        def _heat(keep: dict[str, Any]) -> dict[str, Any]:
            ms, os_ = series[0]
            temp = [(t, to_celsius(v, unit)) for t, v in ms.get("temperature", [])]
            amb = ([(t, to_celsius(num(v), amb_unit)) for t, v in raw.get(amb_ref, [])]
                   if amb_ref is not None else None)
            return thermal_result(temp, os_, classified, ambient_c=amb, ambient_id=amb_id or None,
                                  t0=now - days * 86400.0, t1=now, unit=unit, now=now, keep=keep)

        res: dict[str, Any] = await self.hass.async_add_executor_job(_run_one_thread)
        if temp_ref is not None:
            res["_thermal_job"] = (th_key, days, _heat)
        res["store_enabled"] = False
        return res

    def _publish(self, mac: str, res: dict[str, Any]) -> dict[str, Any]:
        """Publish onto the ai_confidence sensor when the model changed (M1)."""
        body = dedupe_body(res)
        now_wall = time.time()
        mono = time.monotonic()
        prev = self._published.get(mac)
        if prev is not None and prev[0] == body:
            res["last_fit"] = prev[1]
            if mono - prev[2] < COUNTER_REFRESH_S:
                return res
            self._published[mac] = (body, prev[1], mono)
        else:
            res["last_fit"] = now_wall
            self._published[mac] = (body, now_wall, mono)
        payload = json.dumps(res)
        self._publish_raw(mac, payload)
        self._live_payload[mac] = payload
        return res

    def _publish_live(self, mac: str, res: dict[str, Any]) -> None:
        """Republish for a real-time control refresh, bypassing the model-change dedupe so the
        live measured VPD / setpoint / commands stay current, but writing only when the payload
        actually changed. The control/telemetry attributes are unrecorded (SfAiSensor) and the
        confidence state only moves on a real refit, so this does not grow the recorder."""
        prev = self._published.get(mac)
        res["last_fit"] = prev[1] if prev is not None else (res.get("last_fit") or time.time())
        payload = json.dumps(res)
        if self._live_payload.get(mac) == payload:
            return                       # nothing moved since the last publish
        self._live_payload[mac] = payload
        mono = prev[2] if prev is not None else time.monotonic()
        self._published[mac] = (dedupe_body(res), res["last_fit"], mono)
        self._publish_raw(mac, payload)

    async def control_live(self) -> None:
        """Observe-only real-time refresh: recompute each VPD-enabled panel's shadow plan from
        the latest learned model + current live readings and republish, independent of the model
        refit. Never re-fits the model and never actuates."""
        if self.closed or (self.store is not None and self.store.closed):
            return
        self.view.refresh()
        for mac, slot in self.view.slots().items():
            kind, z = C.resolve_panel(slot, self.zones)
            if kind == "absorbed" or not self._selected(slot):
                continue
            res = self._last_res.get(slot)
            if res is None:
                continue                 # no model yet; the first refit seeds it
            if not vpd_config(self.view.card_options(slot)).enabled:
                continue
            classified = self.classify(slot, z if kind == "zone" else None)
            if not classified["metrics"] or not classified["devices"]:
                continue
            try:
                self._shadow_control(slot, classified, res)
                self._publish_live(mac, res)
            except Exception:
                _LOGGER.exception("sf ai_control: live refresh failed for panel %s", slot)

    def forget_capture_state(self) -> None:
        """After a store wipe: the next capture stores a fresh baseline row."""
        self.last_vals.clear()
        self.last_write.clear()
        self._tsamples.clear()
        self._thermal_full.clear()

    # ── recorder history (store off) ───────────────────────────────────────

    async def fetch_history_cached(self, panel: str, refs: Sequence[C.Ref],
                                   days: float) -> dict[C.Ref, list[tuple[float, Any]]]:
        """Full window first, then only new rows, keyed by Ref."""
        eid_of = {ref: eid for ref in refs if (eid := self.view.entity_id(ref))}
        eids = sorted(set(eid_of.values()))
        key = (tuple(eids), float(days))
        end = dt_util.utcnow()
        mono = time.monotonic()
        ent = self._hist.get(panel)
        if ent is None or ent["key"] != key or mono - ent["full_at"] >= HISTORY_FULL_REFRESH_S:
            raw = await fetch_window(self.hass, eids, end - timedelta(days=days), end, True)
            self._hist[panel] = {"key": key, "end": end, "full_at": mono, "raw": raw}
        else:
            since = ent["end"] - timedelta(seconds=HISTORY_OVERLAP_S)
            new = await fetch_window(self.hass, eids, since, end, False)
            window_start = (end - timedelta(days=days)).timestamp()
            raw = await self.hass.async_add_executor_job(merge_history, ent["raw"], new,
                                                         window_start)
            ent["end"], ent["raw"] = end, raw
        return {ref: raw[eid] for ref, eid in eid_of.items() if eid in raw}


async def fetch_window(hass: HomeAssistant, entity_ids: Sequence[str], start: Any, end: Any,
                       include_start_state: bool) -> dict[str, list[tuple[float, Any]]]:
    """Recorder states in (start, end), ascending, parsed in the executor."""

    def _run() -> dict[str, list[tuple[float, Any]]]:
        states = history.get_significant_states(
            hass, start, end, list(entity_ids), include_start_time_state=include_start_state,
            minimal_response=True, no_attributes=True)
        out: dict[str, list[tuple[float, Any]]] = {}
        for eid, rows in (states or {}).items():
            series: list[tuple[float, Any]] = []
            pool: dict[Any, Any] = {}
            for st in rows:
                when = getattr(st, "last_updated", None) or getattr(st, "last_changed", None)
                val = getattr(st, "state", None)
                if isinstance(st, dict):
                    when = st.get("last_updated") or st.get("last_changed")
                    val = st.get("state")
                ts = row_ts(when)
                if ts is None:
                    continue
                series.append((ts, pool.setdefault(val, val)))
            series.sort(key=lambda p: p[0])
            out[eid] = series
        return out

    if not entity_ids:
        return {}
    return await get_instance(hass).async_add_executor_job(_run)
