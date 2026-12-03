"""Test kit for the hub: fake links that record injected requests and answer like a device."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from dataclasses import replace
from typing import Any

from custom_components.sf.core import api
from custom_components.sf.core.api import HubSettings, canonical_mac
from custom_components.sf.core.hub import Hub, HubTimings
from custom_components.sf.core.wire import mqtt

FAST = HubTimings(initial_delay=0.0, step_pause=0.0, periodic_interval=0, confirm_delay=0.01,
                  cb_retry=(0.01, 0.01, 0.01), sweep_interval=3600, read_timeout=0.2)


class Listener:
    def __init__(self) -> None:
        self.events: list[api.HubEvent] = []

    def handle(self, event: api.HubEvent) -> None:
        self.events.append(event)

    def of(self, kind: type) -> list[Any]:
        return [e for e in self.events if isinstance(e, kind)]

    def states(self, mac: str | None = None) -> dict[str, str]:
        return {e.field: e.value for e in self.of(api.StateChanged) if mac is None or e.mac == mac}


class FakeLink:
    """A device connection. ``responder`` answers requests like the device would."""

    def __init__(self, client_id: str, peer_ip: str = "192.0.2.5") -> None:
        self.client_id = client_id
        self.mac = canonical_mac(client_id)
        self.peer_ip = peer_ip
        self.closed = False
        self.sent: list[dict[str, Any]] = []
        self.topics: list[str] = []
        self.responder: Callable[[dict[str, Any]], dict[str, Any] | None] | None = None
        self.hub: Hub | None = None

    def send_to_device(self, frame: bytes) -> bool:
        if self.closed:
            return False
        (f,) = mqtt.FrameReader().feed(frame)
        pub = mqtt.decode_publish(f)
        req = json.loads(pub.payload)
        self.sent.append(req)
        self.topics.append(pub.topic)
        if self.responder is not None and self.hub is not None:
            reply = self.responder(req)
            if reply is not None:
                hub, link = self.hub, self
                asyncio.get_running_loop().call_soon(lambda: device_frame(hub, link, reply))
        return True

    def close(self) -> None:
        self.closed = True

    def methods(self) -> list[str]:
        return [r["method"] for r in self.sent]

    def reads(self) -> list[Any]:
        return [r.get("params", {}).get("keyPath") if r["method"] == "getConfigField"
                else r["method"] for r in self.sent]


def device_frame(hub: Hub, link: FakeLink, message: dict[str, Any]) -> None:
    """Deliver one UP frame from ``link`` to the hub."""
    msg = {"pid": link.client_id, "uid": "u1", "code": 200, "msg": "ok", **message}
    topic = f"SF/GGS/CB/API/UP/{link.client_id}"
    hub.device_publish(link, mqtt.Publish(topic, json.dumps(msg).encode(), 0, False, False, None))


def make_hub(*, quiet: bool = False, **settings: Any) -> tuple[Hub, Listener]:
    """A hub with fast timings; ``quiet`` holds back the connect poll (initial delay 1 h)."""
    listener = Listener()
    timings = replace(FAST, initial_delay=3600.0) if quiet else FAST
    hub = Hub(listener, HubSettings(**settings), timings=timings)
    return hub, listener


def connect(hub: Hub, client_id: str, peer_ip: str = "192.0.2.5") -> FakeLink:
    link = FakeLink(client_id, peer_ip)
    link.hub = hub
    hub.link_opened(link)
    return link


CB_FRAME = {"sensor": {"temp": 24.5, "humi": 61.0},
            "light": {"mOnOff": 1, "mLevel": 80},
            "fan": {"mOnOff": 1, "mLevel": 7, "shakeLevel": 3, "natural": 0}}


def detect(hub: Hub, link: FakeLink, data: dict[str, Any] | None = None, frames: int = 3) -> None:
    for _ in range(frames):
        device_frame(hub, link, {"method": "getDevSta", "data": data or CB_FRAME})


def config_responder(blocks: dict[str, Any], config_file: dict[str, Any] | None = None
                     ) -> Callable[[dict[str, Any]], dict[str, Any] | None]:
    """Answers getConfigField with ``blocks[keyPath[-1]]`` (echoing msgId) and getConfigFile."""

    def answer(req: dict[str, Any]) -> dict[str, Any] | None:
        if req["method"] == "getConfigField":
            last = req["params"]["keyPath"][-1]
            data = {last: blocks[last]} if last in blocks else {}
            return {"method": "getConfigField", "msgId": req["msgId"], "data": data}
        if req["method"] == "getConfigFile" and config_file is not None:
            return {"method": "getConfigFile", "msgId": req["msgId"],
                    "data": {"configFile": config_file}}
        return None

    return answer
