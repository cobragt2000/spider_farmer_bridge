"""Device-type detection from ``getDevSta`` evidence. Pure: the caller passes the time.

Rules:
- Outlets are the only strip signal; panels never report outlets (invariant 6). One outlet is an
  S-Station, more than 5 a PS10 (conclusive), 2-5 a PS5 (tentative).
- ``lightModel`` marks an SE light (conclusive, invariant 10).
- Accessory blocks without outlets suggest a panel; lights only suggest a light controller.
- An all-zero air-sensor block means no probe (invariant 7).
- Ambiguous evidence waits for 3 frames or 8 s after the first frame (invariant 8).
- A tentative type is replaced when later evidence contradicts it.
"""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from ..api import DeviceType
from .outlet import outlet_numbers
from .sensors import air_sensor_live

DETECT_MIN_FRAMES = 3        #
DETECT_MAX_WAIT_SEC = 8.0    #
ACCESSORY_MARKERS = frozenset({"fan", "blower", "sensor", "heater", "humidifier", "dehumidifier"})
_AIR_TOKENS = ("temp", "humi", "co2", "vpd", "ppfd", "isDaySensor", "isDayEnvTarget")
_POWER_KEYS = ("vRms", "aRms", "wattP", "energy")


def classify(evidence: frozenset[str] | set[str], max_outlet: int) -> tuple[DeviceType | None, bool]:
    """(type, conclusive) from accumulated evidence."""
    if "selight" in evidence:
        return DeviceType.SE, True
    if max_outlet > 5:
        return DeviceType.PS10, True
    if max_outlet > 1:
        return DeviceType.PS5, False
    if max_outlet == 1:
        return DeviceType.ST, False
    if evidence & ACCESSORY_MARKERS:
        return DeviceType.CB, False
    if "light" in evidence or "light2" in evidence:
        return DeviceType.LC, False
    return None, False


def frame_evidence(d: Mapping[str, Any]) -> set[str]:
    """Evidence tokens of one live frame."""
    present = {str(k) for k, v in d.items() if _truthy(v)}
    sensor = d.get("sensor")
    if isinstance(sensor, dict) and air_sensor_live(sensor):
        present |= {f"sensor:{k}" for k in _AIR_TOKENS if k in sensor}
    if "lightModel" in d:
        present.add("selight")
    out = d.get("outlet")
    if isinstance(out, dict) and any(k in out for k in _POWER_KEYS):
        present.add("power")
    return present


def _truthy(v: object) -> bool:
    try:
        return bool(v)
    except Exception:
        return False


@dataclass(frozen=True, slots=True)
class DetectionUpdate:
    """What one frame changed. ``new_type`` is set on first detection and on a retype."""

    new_blocks: frozenset[str]
    new_outlets: tuple[int, ...]
    new_type: DeviceType | None = None
    previous_type: DeviceType | None = None
    settled: bool = False       # the detection window just closed for this type (prune once)


@dataclass
class Detector:
    """Evidence accumulated over one session's live frames."""

    evidence: set[str] = field(default_factory=set)
    outlets: set[int] = field(default_factory=set)
    max_outlet: int = 0
    frames: int = 0
    first_frame_at: float = 0.0
    type: DeviceType | None = None
    conclusive: bool = False
    pruned: bool = False

    def window_closed(self, now: float) -> bool:
        return (self.frames >= DETECT_MIN_FRAMES
                or (now - self.first_frame_at) >= DETECT_MAX_WAIT_SEC)

    def observe(self, d: Mapping[str, Any], now: float) -> DetectionUpdate:
        """Merge one getDevSta ``data`` block."""
        if self.frames == 0:
            self.first_frame_at = now
        self.frames += 1
        present = frame_evidence(d)
        new_blocks = frozenset(present - self.evidence)
        self.evidence |= present
        new_outlets: list[int] = []
        for n in outlet_numbers(d.get("outlet")):
            if n not in self.outlets:
                self.outlets.add(n)
                self.max_outlet = max(self.max_outlet, n)
                new_outlets.append(n)
        detected, conclusive = classify(self.evidence, self.max_outlet)
        new_type: DeviceType | None = None
        previous: DeviceType | None = None
        if self.type is None:
            if detected and (conclusive or self.window_closed(now)):
                new_type = detected
        elif not self.conclusive and detected and detected != self.type:
            previous = self.type
            new_type = detected
            self.pruned = False           # re-evaluate outlet pruning under the new type
        if new_type is not None:
            self.type = new_type
            self.conclusive = conclusive
        settled = False
        if self.type is not None and not self.pruned and self.window_closed(now):
            self.pruned = True
            settled = True
        return DetectionUpdate(new_blocks=new_blocks, new_outlets=tuple(new_outlets),
                               new_type=new_type, previous_type=previous, settled=settled)

    def absent_outlets(self) -> frozenset[int]:
        """Outlet numbers the type could have but the device never reported.

        A panel never reports outlets, so nothing is pruned for it (the original code gated this on ``hasOutlets``).
        """
        if self.type not in (DeviceType.PS5, DeviceType.PS10, DeviceType.ST):
            return frozenset()
        top = 1 if self.type is DeviceType.ST else 10 if self.type is DeviceType.PS10 else 5
        return frozenset(n for n in range(1, top + 1) if n not in self.outlets)
