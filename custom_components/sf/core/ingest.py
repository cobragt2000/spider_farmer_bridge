"""Device frame -> store updates and hub events.

The order of the original code is kept, because the HA layer depends on it: heartbeat, logs,
``getSysSta``, plan progress, detection and discovery, cache, soil probes, pruning, config
blocks, outlet blocks, then the decoded state. Differences: the base ``target`` is
never published while a plan runs, ps5/ps10 blocks are attributed only when
exactly one strip and one panel qualify, malformed blocks are skipped instead of
aborting the whole frame, and device responses are matched against our requests to surface a
failure ``code``.
"""
from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any, Protocol

from .api import (
    FULL_TYPES,
    STRIP_TYPES,
    AirCalibrationReported,
    AlarmEntries,
    AlarmSettingsReported,
    AvailabilityChanged,
    BlocksSeen,
    CommandRejected,
    DeviceRegistered,
    DeviceRetyped,
    EvidenceSettled,
    HubEvent,
    OpLogEntries,
    Origin,
    OutletModeReport,
    OutletModesReported,
    OutletSeen,
    PlanConfigured,
    PlanProgressed,
    SoilConfigReported,
    SoilProbeFirmware,
    SoilProbeSeen,
    StateChanged,
    TempUnit,
    canonical_mac,
)
from .devices import alarm, calibration, logs, outlet, plan, se_light, sensors, status, system, target
from .devices.common import as_dict
from .protocol import envelope
from .protocol.envelope import Message, Topic
from .protocol.pending import is_failure
from .session import DeviceSession
from .store import (
    ALARM,
    CALIBRATION,
    CONFIG_FILE_ONLY,
    OUTLET,
    PLAN,
    SCROFF,
    SE_LIGHT,
    SENCONFIG,
    TARGET,
    changed_by_hand,
    key_of,
    module_key,
)

_LOGGER = logging.getLogger(__name__)

REGISTER_REFRESH_SEC = 60.0      # ensure_discovery
CONFIG_MODULES = ("light", "light2", "fan", "blower", "heater", "humidifier", "dehumidifier",
                  "ps5", "ps10")
_LIGHT_MODE_FIELDS = frozenset({"light_1_mode", "light_2_mode"})


class IngestHost(Protocol):
    """What frame processing needs from the hub."""

    @property
    def unit(self) -> TempUnit: ...

    def now(self) -> float: ...

    def emit(self, event: HubEvent) -> None: ...

    def strip_owner(self, block: str, reporter: DeviceSession) -> DeviceSession | None: ...

    def next_log_page(self, session: DeviceSession, method: str, cursor: int) -> None: ...

    def device_typed(self, session: DeviceSession) -> None: ...


def emit_states(host: IngestHost, s: DeviceSession, states: Mapping[str, str],
                origin: Origin) -> None:
    """Publish decoded states for ``s``; while a plan runs, a non-manual light mode reads
    "PPFD - Plan" (original, applied here because the core owns the plan state)."""
    for fld, decoded in states.items():
        value = decoded
        if s.plan.active and fld in _LIGHT_MODE_FIELDS and value in ("Time Slot", "PPFD"):
            value = "PPFD - Plan"
        s.published[fld] = value
        host.emit(StateChanged(s.mac, fld, value, origin))


def ingest(host: IngestHost, s: DeviceSession, topic: Topic, msg: Message) -> None:
    """Process one UP frame of ``s``."""
    now = host.now()
    s.last_frame_at = now
    if s.stale:
        s.stale = False
        host.emit(AvailabilityChanged(s.mac, True))
    _check_attribution(s, topic, msg)
    answered = s.pending.match(msg)
    if answered is not None and is_failure(msg.code):
        host.emit(CommandRejected(s.mac, answered.method, answered.key_path, msg.code, msg.msg))
    elif (answered is not None and answered.method == envelope.GET_CONFIG_FIELD
          and answered.key_path and answered.key_path[-1] not in as_dict(msg.data)):
        _mark_absent(s, answered.key_path)
    method = msg.method
    raw_data = msg.data
    if method in (envelope.GET_ALARM_LOG, envelope.GET_DEV_OP_LOG):
        _ingest_log(host, s, method, raw_data)
        return
    if method == envelope.GET_SYS_STA:
        emit_states(host, s, sensors.decode_sys(as_dict(raw_data).get("sys")), Origin.SYSTEM)
        return
    if method not in envelope.STATE_METHODS:
        return
    if msg.uid and s.uid != msg.uid:
        s.uid = msg.uid
    d = as_dict(raw_data)
    if method == envelope.GET_DEV_STA:
        _live_extras(host, s, d)
        settled = _detect(host, s, d, now)
    else:
        settled = False
    s.store.live.merge(d)
    if method == envelope.GET_DEV_STA:
        for key in changed_by_hand(s.store, d):
            s.store.config.doubt(key)
    sent_gen = answered.gen if answered is not None else None
    if method == envelope.GET_CONFIG_FIELD:
        _load_field_blocks(s, d, sent_gen)
    elif method == envelope.GET_CONFIG_FILE:
        _load_file_blocks(s, d, sent_gen)
    _soil_probes(host, s, d)
    if settled and s.info is not None:
        host.emit(EvidenceSettled(s.info, frozenset(s.detector.evidence),
                                  frozenset(s.detector.outlets), s.detector.absent_outlets()))
    if method == envelope.GET_DEV_STA:
        states = status.decode_status(d, s.store.live.views, s.plan.active, s.gears(), host.unit)
        emit_states(host, s, states, Origin.LIVE)
        return
    _config_frame(host, s, method, d)


def _mark_absent(s: DeviceSession, key_path: tuple[str, ...]) -> None:
    """The device answered our targeted read without the block: it has none (capture
    2026-11-20: ``["device","light2"]`` -> ``data: {}``). Blocks only the config file carries are
    never marked, a targeted read is not their source (invariant 13)."""
    key = key_of(key_path)
    if key not in CONFIG_FILE_ONLY and s.store.config.get(key) is None:
        s.store.config.load(key, None, "absent")


def _check_attribution(s: DeviceSession, topic: Topic, msg: Message) -> None:
    topic_mac = canonical_mac(topic.mac) if topic.mac else ""
    pid_mac = canonical_mac(msg.pid)
    if (topic_mac and topic_mac != s.mac) or (pid_mac and pid_mac != s.mac):
        _LOGGER.warning("attribution mismatch on session %s: topic %s pid %s method %s",
                        s.mac, topic_mac or "?", pid_mac or "?", msg.method)


def _ingest_log(host: IngestHost, s: DeviceSession, method: str, data: Any) -> None:
    """Cursor-paged alarm / op log (invariant 33)."""
    page = logs.page_list(data)
    if method == envelope.GET_ALARM_LOG:
        alarm_entries = logs.decode_alarm_page(data)
        if alarm_entries:
            host.emit(AlarmEntries(s.mac, tuple(alarm_entries)))
        nxt = s.store.live.alarm_cursor.advance(page)
    else:
        op_entries = logs.decode_oplog_page(data)
        if op_entries:
            host.emit(OpLogEntries(s.mac, tuple(op_entries)))
        nxt = s.store.live.oplog_cursor.advance(page)
    if nxt is not None:
        host.next_log_page(s, method, nxt)


def _live_extras(host: IngestHost, s: DeviceSession, d: Mapping[str, Any]) -> None:
    """alarmLast, oplogLast and plan progress pushed in every getDevSta."""
    al = d.get("alarmLast")
    if isinstance(al, dict) and al.get("epoch") is not None:
        entry = logs.alarm_entry(al)
        if entry:
            host.emit(AlarmEntries(s.mac, (entry,)))
    ol = d.get("oplogLast")
    if isinstance(ol, dict) and ol.get("epoch") is not None:
        op = logs.oplog_entry(ol)
        if op:
            host.emit(OpLogEntries(s.mac, (op,)))
    for block in ("ps5", "ps10"):
        if isinstance(d.get(block), dict):
            s.hosted_outlets.setdefault(block, set()).update(outlet.outlet_numbers(d[block]))
    pl = d.get("plan")
    if isinstance(pl, dict):
        if pl.get("stageId") is not None:
            s.plan.stage_id = pl.get("stageId")
        host.emit(PlanProgressed(s.mac, plan.progress_of(pl)))


def _detect(host: IngestHost, s: DeviceSession, d: Mapping[str, Any], now: float) -> bool:
    """Evidence, detection and discovery events. Returns True when pruning is due."""
    before = s.info
    upd = s.detector.observe(d, now)
    if before is not None:
        if upd.new_blocks:
            host.emit(BlocksSeen(before, upd.new_blocks))
        for n in upd.new_outlets:
            host.emit(OutletSeen(before, n))
    info = s.info
    if upd.new_type is not None and info is not None:
        if upd.previous_type is None:
            s.registered_at = now
            host.emit(DeviceRegistered(info, initial=True))
        else:
            host.emit(DeviceRetyped(info, upd.previous_type))
        host.emit(BlocksSeen(info, frozenset(s.detector.evidence)))
        for n in sorted(s.detector.outlets):
            host.emit(OutletSeen(info, n))
    if info is not None:
        if s.registered_at is None or now - s.registered_at > REGISTER_REFRESH_SEC:
            initial = s.registered_at is None
            s.registered_at = now
            host.emit(DeviceRegistered(info, initial=initial))
        if not s.initial_poll_started:
            s.initial_poll_started = True
            host.device_typed(s)
    return upd.settled


def _load_field_blocks(s: DeviceSession, d: Mapping[str, Any], gen: int | None) -> None:
    """getConfigField answers carry the block under the last keyPath element (invariant 12).

    ``gen``: write generation when the answered request was sent (None: unmatched), see
    :meth:`ConfigStore.load`.
    """
    cfg = s.store.config
    src = envelope.GET_CONFIG_FIELD
    for module in CONFIG_MODULES:
        if isinstance(d.get(module), dict):
            cfg.load(module_key(module), d[module], src, gen)
    for key, store_key in (("target", TARGET), ("outlet", OUTLET), ("alarm", ALARM),
                           ("calibration", CALIBRATION)):
        if isinstance(d.get(key), dict):
            cfg.load(store_key, d[key], src, gen)
    if isinstance(d.get("senConfig"), list):
        cfg.load(SENCONFIG, d["senConfig"], src, gen)
    scroff = system.bare_scroff(d)
    if scroff is not None:
        cfg.load(SCROFF, scroff, src, gen)


def _load_file_blocks(s: DeviceSession, d: Mapping[str, Any], gen: int | None) -> None:
    """getConfigFile carries the whole stored configuration (invariants 13, 14)."""
    cf = d.get("configFile")
    if not isinstance(cf, dict):
        return
    cfg = s.store.config
    src = envelope.GET_CONFIG_FILE
    dev = as_dict(cf.get("device"))
    for module in CONFIG_MODULES:
        if isinstance(dev.get(module), dict):
            cfg.load(module_key(module), dev[module], src, gen)
    sen = _senconfig_of(d)
    if sen is not None:
        cfg.load(SENCONFIG, sen, src, gen)
    for key, store_key in (("calibration", CALIBRATION), ("alarm", ALARM), ("target", TARGET),
                           ("light", SE_LIGHT)):
        if isinstance(cf.get(key), dict):
            cfg.load(store_key, cf[key], src, gen)
    if isinstance(cf.get("outlet"), dict) and s.device_type in STRIP_TYPES:
        cfg.load(OUTLET, cf["outlet"], src, gen)
    if "plan" in cf:
        _, plan_blk = plan.plan_block(d)
        cfg.load(PLAN, plan_blk, src, gen)     # None: read, the device has no plan
    elif s.device_type in FULL_TYPES and not _plan_loaded(s):
        # A file without "plan" says "no plan" only while we know of none. A loaded plan is kept:
        # a partial file (or the answer to an app request) must not make the next set_plan
        # rebuild every stage from scratch (audit C10; the original code kept its plan_cfg).
        cfg.load(PLAN, None, src, gen)
    present, scroff = system.configfile_scroff(d)
    if present:
        cfg.load(SCROFF, scroff, src, gen)


def _plan_loaded(s: DeviceSession) -> bool:
    blk = s.store.config.get(PLAN)
    return blk is not None and isinstance(blk.value, dict)


def _senconfig_of(d: Mapping[str, Any]) -> list[Any] | None:
    """senConfig in getConfigField (``data.senConfig``) or getConfigFile."""
    if isinstance(d.get("senConfig"), list):
        return list(d["senConfig"])
    cf = as_dict(d.get("configFile"))
    if isinstance(cf.get("senConfig"), list):
        return list(cf["senConfig"])
    dev = as_dict(cf.get("device"))
    if isinstance(dev.get("senConfig"), list):
        return list(dev["senConfig"])
    return None


def _soil_probes(host: IngestHost, s: DeviceSession, d: Mapping[str, Any]) -> None:
    """Probe firmware and discovery, only once the type is known (invariant 9)."""
    info = s.info
    if info is None:
        return
    for probe_id, fw, has_fw in sensors.soil_probes(d.get("sensors")):
        if has_fw and (probe_id not in s.probe_firmware or s.probe_firmware[probe_id] != fw):
            s.probe_firmware[probe_id] = fw
            host.emit(SoilProbeFirmware(s.mac, probe_id, fw))
        if probe_id not in s.known_probes:
            s.known_probes.add(probe_id)
            host.emit(SoilProbeSeen(info, probe_id))


def _config_frame(host: IngestHost, s: DeviceSession, method: str, d: Mapping[str, Any]) -> None:
    """getConfigField / getConfigFile after the caches."""
    scroff = system.bare_scroff(d)
    if scroff is not None:
        emit_states(host, s, {"display_off": system.scroff_minutes(scroff)}, Origin.CONFIG)
    typed = s.info is not None
    if typed:
        _config_blocks(host, s, method, d)
    tgt = d.get("target") if method == envelope.GET_CONFIG_FIELD else as_dict(
        d.get("configFile")).get("target")
    # Only while no plan runs; the running stage owns the env tiles (invariant 25,
    # item 5: the original code published getConfigField targets regardless).
    if (isinstance(tgt, dict) and tgt and not s.plan.active
            and (typed or method == envelope.GET_CONFIG_FIELD)):
        emit_states(host, s, target.decode(tgt, host.unit), Origin.CONFIG)
    if method == envelope.GET_CONFIG_FIELD:
        _outlet_blocks(host, s, d)
        if "led" in d and not any(k in d for k in ("outlet", "ps5", "ps10")):
            emit_states(host, s, outlet.decode_config({"led": d["led"]}), Origin.CONFIG)
        emit_states(host, s, status.decode_config_response(d), Origin.CONFIG)
        return
    cf = as_dict(d.get("configFile"))
    light_cfg = se_light.config_of(d)
    if light_cfg is not None:
        emit_states(host, s, se_light.decode_config(light_cfg), Origin.CONFIG)
    if isinstance(cf.get("device"), dict):
        emit_states(host, s, status.decode_config_response(cf["device"]), Origin.CONFIG)
    if isinstance(cf.get("outlet"), dict) and s.device_type in STRIP_TYPES:
        _outlet_block(host, s, cf["outlet"])


def _config_blocks(host: IngestHost, s: DeviceSession, method: str, d: Mapping[str, Any]) -> None:
    sen = _senconfig_of(d)
    if sen:
        states, labels = calibration.decode_soil(sen, host.unit)
        host.emit(SoilConfigReported(s.mac, tuple(e for e in sen if isinstance(e, dict)),
                                     states, labels))
    cal = d.get("calibration") if isinstance(d.get("calibration"), dict) else as_dict(
        d.get("configFile")).get("calibration")
    if isinstance(cal, dict) and cal:
        host.emit(AirCalibrationReported(s.mac, dict(cal), calibration.decode_air(cal, host.unit)))
    al = alarm.block_of(d)
    if al:
        host.emit(AlarmSettingsReported(s.mac, dict(al), alarm.decode(al, host.unit)))
    if method != envelope.GET_CONFIG_FILE:
        return
    has_cf, _ = plan.plan_block(d)
    # The store decides: the file's plan, our newer plan write (C1) or the kept plan (C10).
    stored = s.store.config.get(PLAN)
    active, stages = plan.parse(stored.value if stored is not None else None)
    s.plan.active = active
    s.plan.stages = stages
    cf = as_dict(d.get("configFile"))
    present = has_cf and ("plan" in cf or isinstance(cf.get("target"), dict))
    host.emit(PlanConfigured(s.mac, active, tuple(stages), present))
    found, scroff = system.configfile_scroff(d)
    if found:
        emit_states(host, s, {"display_off": system.scroff_minutes(scroff)}, Origin.CONFIG)


def _outlet_blocks(host: IngestHost, s: DeviceSession, d: Mapping[str, Any]) -> None:
    """Outlet config blocks of a getConfigField."""
    for block in ("ps5", "ps10", "outlet"):
        blk = d.get(block)
        if not isinstance(blk, dict):
            continue
        owner = s if block == "outlet" else host.strip_owner(block, s)
        if owner is None:
            continue
        _outlet_block(host, owner, blk)


def _outlet_block(host: IngestHost, owner: DeviceSession, blk: Mapping[str, Any]) -> None:
    """Announce the outlet modes first (env adoption), then their states."""
    reports = tuple(
        OutletModeReport(int(str(k)[1:]), o.get("modeType"), o.get("tempAdd"), o.get("humiAdd"),
                         outlet.mode_label(o.get("modeType"), o.get("devType")))
        for k, o in blk.items()
        if str(k).startswith("O") and str(k)[1:].isdigit() and isinstance(o, dict))
    host.emit(OutletModesReported(owner.mac, owner.device_type, reports))
    emit_states(host, owner, outlet.decode_config(blk, host.unit), Origin.CONFIG)
