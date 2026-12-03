"""Per-device session state owned by the hub.

A session lives from the device's CONNECT until the connection that owns it ends; a reconnect
from the same source replaces the link but keeps the session (original ``bind_session`` reuse,
). It owns its stores, detection state, plan state, pending requests and its tasks.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any, Protocol

from .api import DeviceInfo, DeviceType, PlanStage, canonical_mac
from .devices.detection import Detector
from .protocol import envelope
from .protocol.pending import PendingTable
from .store import DeviceStore
from .tasks import TaskOwner

_LOGGER = logging.getLogger(__name__)


class Link(Protocol):
    """The transport connection as the session uses it (``transport.link.DeviceLink``)."""

    @property
    def mac(self) -> str: ...

    @property
    def peer_ip(self) -> str: ...

    @property
    def closed(self) -> bool: ...

    client_id: str

    def send_to_device(self, frame: bytes) -> bool: ...

    def close(self) -> None: ...


@dataclass
class PlanState:
    """Grow-plan knowledge used for decoding and routing."""

    active: bool = False
    stage_id: Any = None
    stages: list[PlanStage] = field(default_factory=list)


class DeviceSession:
    """Everything the hub keeps per connected device."""

    def __init__(self, link: Link, clock: Callable[[], float],
                 msg_id: Callable[[], str]) -> None:
        self.link = link
        self.mac_raw = link.client_id
        self.mac = canonical_mac(link.client_id)
        self.uid = ""
        self.prefix = envelope.DEFAULT_PREFIX
        self.detector = Detector()
        self.store = DeviceStore.create(clock)
        self.plan = PlanState()
        self.pending = PendingTable(clock)
        self.tasks = TaskOwner(f"sf-{self.mac}")
        self.last_frame_at = clock()
        self.stale = False
        self.registered_at: float | None = None
        self.initial_poll_started = False
        self.known_probes: set[str] = set()
        self.probe_firmware: dict[str, Any] = {}
        self.published: dict[str, str] = {}      # last value per field (for gears)
        self.pending_confirms: set[tuple[str, ...]] = set()
        self.hosted_outlets: dict[str, set[int]] = {}   # panel: outlets of its live ps5/ps10
        self._clock = clock
        self._msg_id = msg_id
        self._relink_waiters: list[asyncio.Future[None]] = []

    @property
    def device_type(self) -> DeviceType | None:
        return self.detector.type

    @property
    def info(self) -> DeviceInfo | None:
        if self.detector.type is None:
            return None
        return DeviceInfo(self.mac, self.mac_raw, self.detector.type, self.detector.conclusive)

    @property
    def connected(self) -> bool:
        return not self.link.closed

    def relink(self, link: Link) -> None:
        """A reconnect that keeps this session (same source); wakes :meth:`wait_connected`."""
        self.link = link
        for fut in self._relink_waiters:
            if not fut.done():
                fut.set_result(None)
        self._relink_waiters.clear()

    async def wait_connected(self, within: float) -> bool:
        """True once a live link is attached (now or by :meth:`relink`), False after ``within``."""
        if self.connected:
            return True
        fut: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._relink_waiters.append(fut)
        try:
            await asyncio.wait_for(fut, within)
        except TimeoutError:
            pass
        finally:
            if fut in self._relink_waiters:
                self._relink_waiters.remove(fut)
        return self.connected

    def gears(self) -> dict[str, str | None]:
        """Last decoded heater/humidifier gear (original read HA's state back)."""
        return {g: self.published.get(f"{g}_gear") for g in ("heater", "humidifier")}

    def request(self, method: str, params: Mapping[str, Any] | None = None) -> dict[str, Any]:
        """A request envelope for this device (uid learned from its frames)."""
        return envelope.build_request(method, self.mac_raw, self.uid, self._msg_id(), params)

    def send(self, request: Mapping[str, Any]) -> bool:
        """Queue a request towards the device; remember it for response matching."""
        try:
            frame = envelope.encode_request(self.prefix, self.mac_raw, request)
        except ValueError:                       # NaN/Infinity: not JSON (audit C4)
            _LOGGER.warning("[%s] %s not sent: non-finite number", self.mac, request.get("method"))
            return False
        if not self.link.send_to_device(frame):
            _LOGGER.debug("[%s] %s not sent: link closing", self.mac, request.get("method"))
            return False
        self.pending.add(dict(request), self.store.config.generation)
        _LOGGER.debug("[%s] sent %s", self.mac, request.get("method"))
        return True

    def close(self) -> None:
        self.tasks.cancel()
        self.store.close()
