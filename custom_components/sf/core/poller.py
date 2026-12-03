"""Declarative poll plans: what the bridge reads at connect and every 10 minutes, per device type.

The original code had two hand-written copies of these lists (periodic, connect, "Duplicated code"). The cadence is unchanged:

- Connect: 3 s after detection; time-zone sync first when control is allowed, then 0.5 s;
  SE lights read only the config file; everyone else reads the 7 modules and ``["target"]`` 0.5 s
  apart, the S-Station also ``["system","scroff"]`` (invariant 15); panels and strips then read the
  config file and backfill both logs; a panel retries target + config file at 8/20/45 s while
  target, calibration and alarm are all still unread.
- Periodic, every 600 s per session in turn: target, scroff (S-Station), alarm log, op
  log, config file, outlet blocks, then the 7 modules 0.5 s apart; SE lights only the config file.
"""
from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum

from .api import FULL_TYPES, STRIP_TYPES, DeviceType
from .store import CONFIG_FILE_ONLY, key_of

INITIAL_DELAY_SEC = 3.0          #
STEP_PAUSE_SEC = 0.5             #
PERIODIC_INTERVAL_SEC = 600.0    # config_poll_interval_sec
PERIODIC_ERROR_BACKOFF_SEC = 30.0  #
CB_RETRY_DELAYS_SEC = (8.0, 20.0, 45.0)   #
CONFIRM_DELAY_SEC = 0.8          # v3.19.299

MODULE_PATHS: tuple[tuple[str, ...], ...] = (
    ("device", "light"), ("device", "light2"), ("device", "fan"), ("device", "blower"),
    ("device", "heater"), ("device", "humidifier"), ("device", "dehumidifier"),
)


class Kind(StrEnum):
    FIELD = "getConfigField"
    FILE = "getConfigFile"
    ALARM_LOG = "getAlarmLog"     # cursor filled in when sent
    OP_LOG = "getDevOpLog"
    TIME_ZONE = "setDevTimezone"  # only when control is allowed


@dataclass(frozen=True, slots=True)
class Step:
    """One request of a plan; ``pause`` is the wait after sending it."""

    kind: Kind
    key_path: tuple[str, ...] | None = None
    pause: float = 0.0


def _field(*path: str, pause: float = 0.0) -> Step:
    return Step(Kind.FIELD, tuple(path), pause)


def connect_plan(device_type: DeviceType, *, sync_time: bool) -> tuple[Step, ...]:
    """Steps after the initial delay. The CB retry loop is separate."""
    steps: list[Step] = []
    if sync_time:
        steps.append(Step(Kind.TIME_ZONE, pause=STEP_PAUSE_SEC))
    if device_type is DeviceType.SE:
        steps.append(Step(Kind.FILE))
        return tuple(steps)
    steps += [_field(*p, pause=STEP_PAUSE_SEC) for p in (*MODULE_PATHS, ("target",))]
    if device_type is DeviceType.ST:
        steps.append(_field("system", "scroff", pause=STEP_PAUSE_SEC))
    if device_type in FULL_TYPES:
        steps += [Step(Kind.FILE), Step(Kind.ALARM_LOG), Step(Kind.OP_LOG)]
    return tuple(steps)


def connect_retry(device_type: DeviceType) -> tuple[float, ...]:
    """Delays of the panel's config retries; empty for other types."""
    return CB_RETRY_DELAYS_SEC if device_type is DeviceType.CB else ()


RETRY_STEPS = (_field("target"), Step(Kind.FILE))


def periodic_plan(device_type: DeviceType | None, evidence: frozenset[str] | set[str]) -> tuple[Step, ...]:
    """One periodic pass for one session."""
    steps: list[Step] = []
    outlet_blocks: list[str] = ["outlet"] if device_type in STRIP_TYPES else []
    outlet_blocks += [b for b in ("ps5", "ps10") if b in evidence and b not in outlet_blocks]
    full = device_type in FULL_TYPES
    if full:
        steps.append(_field("target"))
    if device_type is DeviceType.ST:
        steps.append(_field("system", "scroff"))
    if full:
        steps += [Step(Kind.ALARM_LOG), Step(Kind.OP_LOG), Step(Kind.FILE)]
    for block in outlet_blocks:
        steps.append(_field("outlet") if block == "outlet" else _field("device", block))
    if device_type is DeviceType.SE:
        steps.append(Step(Kind.FILE))
        return tuple(steps)
    steps += [_field(*p, pause=STEP_PAUSE_SEC) for p in MODULE_PATHS]
    return tuple(steps)


def confirm_read(key_path: list[str] | tuple[str, ...] | None) -> Step | None:
    """The read that confirms a setConfigField.

    A standalone strip's outlet (or LED) confirms with the whole ``["outlet"]`` block, because a
    targeted read answers with a bare block (invariant 12); a plan write confirms with the config
    file (invariant 14); everything else with the module (first two keyPath elements). Blocks that
    only the config file carries (calibration, soil config) also confirm with the config file:
    the original targeted confirm read for them was never answered (invariant 13).
    """
    if not key_path:
        return None
    kp = [str(x) for x in key_path]
    if kp[0] == "plan" or key_of(kp[:2]) in CONFIG_FILE_ONLY or kp[0] in CONFIG_FILE_ONLY:
        return Step(Kind.FILE)
    if kp[0] == "outlet":
        return _field("outlet")
    return _field(*kp[:2])
