"""Connect and periodic poll plans: the request sequence the connect plan emits per device type.

Self-owned regression of ``core.poller.connect_plan`` / ``connect_retry`` / ``periodic_plan``. The
expected timelines below are the integration's own current output; this test does not compare
against any other implementation.
"""
from __future__ import annotations

from typing import Any

from custom_components.sf.core import poller
from custom_components.sf.core.api import DeviceType
from custom_components.sf.core.poller import Kind, Step

_METHOD = {Kind.FIELD: "getConfigField", Kind.FILE: "getConfigFile", Kind.ALARM_LOG: "getAlarmLog",
           Kind.OP_LOG: "getDevOpLog", Kind.TIME_ZONE: "setDevTimezone"}


def timeline(dtype: DeviceType, *, config_loaded: bool) -> list[tuple[float, str, Any]]:
    """(t, method, keyPath) of the connect sequence, t from the first typed frame."""
    t = poller.INITIAL_DELAY_SEC
    out: list[tuple[float, str, Any]] = []
    for step in poller.connect_plan(dtype, sync_time=True):
        out.append((round(t, 3), _METHOD[step.kind], list(step.key_path) if step.key_path else None))
        t += step.pause
    if not config_loaded:
        for delay in poller.connect_retry(dtype):
            t += delay
            out += [(round(t, 3), _METHOD[s.kind], list(s.key_path) if s.key_path else None)
                    for s in poller.RETRY_STEPS]
    return out


# Expected connect timelines, captured from the current connect_plan. A control box first types its
# gear fields, then target, then the file/alarm/oplog reads; an unloaded config retries target+file.
_CB_LOADED = [
    (3.0, "setDevTimezone", None),
    (3.5, "getConfigField", ["device", "light"]),
    (4.0, "getConfigField", ["device", "light2"]),
    (4.5, "getConfigField", ["device", "fan"]),
    (5.0, "getConfigField", ["device", "blower"]),
    (5.5, "getConfigField", ["device", "heater"]),
    (6.0, "getConfigField", ["device", "humidifier"]),
    (6.5, "getConfigField", ["device", "dehumidifier"]),
    (7.0, "getConfigField", ["target"]),
    (7.5, "getConfigFile", None),
    (7.5, "getAlarmLog", None),
    (7.5, "getDevOpLog", None),
]
_CB_RETRY = [
    (15.5, "getConfigField", ["target"]), (15.5, "getConfigFile", None),
    (35.5, "getConfigField", ["target"]), (35.5, "getConfigFile", None),
    (80.5, "getConfigField", ["target"]), (80.5, "getConfigFile", None),
]


def test_connect_timeline_cb_loaded() -> None:
    assert timeline(DeviceType.CB, config_loaded=True) == _CB_LOADED


def test_connect_timeline_cb_unloaded_retries_target_and_file() -> None:
    assert timeline(DeviceType.CB, config_loaded=False) == _CB_LOADED + _CB_RETRY


def test_connect_timeline_single_outlet_adds_screen_off() -> None:
    # ST types an extra system/scroff field, pushing the file reads to 8.0 s.
    tl = timeline(DeviceType.ST, config_loaded=True)
    assert (7.5, "getConfigField", ["system", "scroff"]) in tl
    assert tl[-3:] == [(8.0, "getConfigFile", None), (8.0, "getAlarmLog", None),
                       (8.0, "getDevOpLog", None)]


def test_connect_timeline_light_controller_has_no_file_reads() -> None:
    # LC ends after target: no file/alarm/oplog reads.
    tl = timeline(DeviceType.LC, config_loaded=True)
    assert tl[-1] == (7.0, "getConfigField", ["target"])
    assert not any(m in {"getConfigFile", "getAlarmLog", "getDevOpLog"} for _, m, _ in tl)


def test_connect_timeline_se_is_timezone_then_file_only() -> None:
    assert timeline(DeviceType.SE, config_loaded=True) == [
        (3.0, "setDevTimezone", None), (3.5, "getConfigFile", None)]


def test_periodic_plan_per_type() -> None:
    cb = poller.periodic_plan(DeviceType.CB, {"ps5"})
    assert [s.kind for s in cb[:4]] == [Kind.FIELD, Kind.ALARM_LOG, Kind.OP_LOG, Kind.FILE]
    assert Step(Kind.FIELD, ("device", "ps5")) in cb
    assert cb[-7:] == tuple(Step(Kind.FIELD, p, poller.STEP_PAUSE_SEC) for p in poller.MODULE_PATHS)
    st = poller.periodic_plan(DeviceType.ST, set())
    assert st[:2] == (Step(Kind.FIELD, ("target",)), Step(Kind.FIELD, ("system", "scroff")))
    assert Step(Kind.FIELD, ("outlet",)) in st
    assert poller.periodic_plan(DeviceType.SE, set()) == (Step(Kind.FILE),)
    lc = poller.periodic_plan(DeviceType.LC, set())
    assert all(s.kind is Kind.FIELD and s.key_path in poller.MODULE_PATHS for s in lc)
    assert poller.PERIODIC_INTERVAL_SEC == 600.0


def test_connect_plan_without_control_has_no_time_sync() -> None:
    assert all(s.kind is not Kind.TIME_ZONE
               for s in poller.connect_plan(DeviceType.CB, sync_time=False))
    assert poller.connect_retry(DeviceType.PS5) == ()
