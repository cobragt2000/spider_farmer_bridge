"""JSON envelopes and MQTT topics of the Spider Farmer controller API.

- Request (bridge -> device): ``{method, pid, params?, msgId, uid}`` on
  ``SF/GGS/{prefix}/API/DOWN/{MAC upper, no colons}`` as QoS-0 PUBLISH.
- Report/response (device -> bridge/cloud): ``{method, pid, pcode?, uid, code, msg, data}`` on
  ``SF/GGS/{prefix}/API/UP/{MAC}`` (fixture original tests/).

The original code built the request envelope about 25 times and used two msgId schemes, one of which
could collide ("Matching responses"). Here there is one builder and one generator.
"""
from __future__ import annotations

import itertools
import json
import secrets
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from ..wire import mqtt

DEFAULT_PREFIX = "CB"      # learned from SUBSCRIBE or cloud DOWN frames
TOPIC_ROOT = ("SF", "GGS")

# Methods the bridge reads (device answers) and writes.
GET_DEV_STA = "getDevSta"
GET_CONFIG_FIELD = "getConfigField"
GET_CONFIG_FILE = "getConfigFile"
GET_ALARM_LOG = "getAlarmLog"
GET_DEV_OP_LOG = "getDevOpLog"
GET_SYS_STA = "getSysSta"
SET_CONFIG_FIELD = "setConfigField"
SET_CONFIG_FILE = "setConfigFile"
STATE_METHODS = frozenset({GET_DEV_STA, GET_CONFIG_FIELD, GET_CONFIG_FILE})
# Methods whose ``pid`` the original code sent as upper-case MAC without colons;
# everything else uses the CONNECT client id unchanged.
_UPPER_PID_METHODS = frozenset({"setSensorHeating", "setDevRestart"})


@dataclass(frozen=True, slots=True)
class Topic:
    """A parsed ``SF/GGS/{prefix}/API/{UP|DOWN}/{mac}`` topic."""

    prefix: str
    direction: str
    mac: str

    @classmethod
    def parse(cls, topic: str) -> Topic | None:
        parts = topic.split("/")
        if (len(parts) < 6 or parts[0] != "SF" or parts[1] != "GGS" or parts[3] != "API"
                or parts[4] not in ("UP", "DOWN")):
            return None
        return cls(prefix=parts[2], direction=parts[4], mac=parts[5])


def down_topic(prefix: str, mac_raw: str) -> str:
    return f"SF/GGS/{prefix}/API/DOWN/{mac_raw.upper().replace(':', '')}"


def prefix_from_filter(topic_filter: str) -> str | None:
    """DOWN prefix from a SUBSCRIBE filter."""
    parts = topic_filter.split("/")
    if (len(parts) >= 6 and parts[0] == "SF" and parts[1] == "GGS" and parts[3] == "API"
            and parts[4] == "DOWN" and parts[2]):
        return parts[2]
    return None


@dataclass(frozen=True, slots=True)
class Message:
    """A decoded JSON envelope (either direction)."""

    method: str | None
    pid: str
    uid: str
    msg_id: str | None
    code: Any
    msg: str
    params: Mapping[str, Any]
    data: Any
    raw: Mapping[str, Any]

    @property
    def key_path(self) -> tuple[str, ...] | None:
        kp = self.params.get("keyPath")
        if isinstance(kp, list | tuple) and kp:
            return tuple(str(x) for x in kp)
        return None


def parse_message(payload: bytes) -> Message | None:
    """JSON payload -> :class:`Message`; None when it is not a JSON object."""
    try:
        body = json.loads(payload)
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(body, dict):
        return None
    method = body.get("method")
    params = body.get("params")
    msg_id = body.get("msgId")
    return Message(
        method=method if isinstance(method, str) else None,
        pid=str(body.get("pid", "")),
        uid=str(body.get("uid", "") or ""),
        msg_id=str(msg_id) if msg_id is not None else None,
        code=body.get("code"),
        msg=str(body.get("msg", "") or ""),
        params=params if isinstance(params, dict) else {},
        data=body.get("data", {}),
        raw=body,
    )


class MsgIdGenerator:
    """Unique, chronologically sortable message ids: ms timestamp + 7 hex digits (20 characters).

    The suffix is a per-generator counter with a random start, so two ids in the same
    millisecond never collide (the original code poll ids ``str(int(time*1000))`` could). Seven hex
    digits, not the original eight: the original ids are 13 (polls) or 21 (commands)
    characters, so an id of ours can never equal one of the original, also when both run on
    the same device connection (the parallel test, docs/PARALLEL-TEST.md) and a response is
    matched by its echoed ``msgId``. Nothing parses an id; matching compares whole strings.
    """

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._counter = itertools.count(secrets.randbits(27))

    def __call__(self) -> str:
        return f"{int(self._clock() * 1000)}{next(self._counter) & 0xFFFFFFF:07x}"


def build_request(method: str, mac_raw: str, uid: str, msg_id: str,
                  params: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """The one request envelope. ``params`` is omitted when None (getDevSta, getConfigFile)."""
    pid = mac_raw.upper().replace(":", "") if method in _UPPER_PID_METHODS else mac_raw
    req: dict[str, Any] = {"method": method, "pid": pid}
    if params is not None:
        req["params"] = dict(params)
    req["msgId"] = msg_id
    req["uid"] = uid
    return req


def encode_request(prefix: str, mac_raw: str, request: Mapping[str, Any]) -> bytes:
    """QoS-0 PUBLISH frame for an injected request (compact JSON).

    Raises ValueError for NaN/Infinity, which are not JSON (audit C4).
    """
    payload = json.dumps(request, separators=(",", ":"), allow_nan=False).encode()
    return mqtt.encode_publish(down_topic(prefix, mac_raw), payload)


def response_key(method: str | None, params: Mapping[str, Any]) -> str:
    """Matching key of a request: method plus the last keyPath element.

    A getConfigField response carries the block under ``data[keyPath[-1]]`` (bare for targeted
    reads, invariant 12), which is the only correlation the device gives when ``msgId`` is not
    echoed.
    """
    kp = params.get("keyPath")
    last = str(kp[-1]) if isinstance(kp, list | tuple) and kp else ""
    return f"{method or ''}:{last}"
