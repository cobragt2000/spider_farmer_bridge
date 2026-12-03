"""Per-device state: what the device has stored (ConfigStore) and what it is doing (LiveState).

The original code kept one merged cache per module (``device_state``/``light_state``/``fan_state``,
) that live ``getDevSta`` frames filled before any config read, so "cached" never meant
"read from the device" and writes were built from live values. Here:

- :class:`ConfigStore` holds config blocks only as the device reported them in getConfigField /
  getConfigFile responses, each with a ``loaded_at`` timestamp. Command builders only ever start
  from a loaded block; :meth:`ConfigStore.wait_loaded` lets the hub read a block and wait for it.
  A write folds its new block back in immediately (invariant 27). Every fold advances a write
  generation; a read answer whose request was sent before the last fold of a block is older
  than what we wrote and must not replace it (audit C1: the next write would undo the earlier
  one on the device).
- :class:`LiveState` holds the merged per-module view the display decoders fall back to for
  config-only keys (exactly the original code cache, so decoded strings stay identical), the last
  non-zero level per module, and the log cursors. Nothing in it is ever written to a device.
"""
from __future__ import annotations

import asyncio
import contextlib
import copy
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from .devices.logs import LogCursor

# Config block keys: the keyPath joined with "/" (the wire address of the block).
TARGET = "target"
CALIBRATION = "calibration"
ALARM = "alarm"
SENCONFIG = "device/senConfig"
PLAN = "plan"
SE_LIGHT = "configFile/light"      # SE lights: configFile.light (getConfigFile only)
OUTLET = "outlet"                  # a strip's own top-level outlet block
SCROFF = "system/scroff"

# getConfigFile carries these blocks; the targeted reads below do not answer for them
# (invariants 13 and 14), so reading them means requesting the whole config file.
CONFIG_FILE_ONLY = frozenset({CALIBRATION, SENCONFIG, PLAN, SE_LIGHT, ALARM})

# Modules merged into the live view.
VIEW_MODULES = ("light", "light2", "blower", "fan", "heater", "humidifier", "dehumidifier",
                "outlet", "ps5", "ps10")
LEVEL_MODULES = ("light", "light2", "fan", "blower", "heater", "humidifier")


def module_key(module: str) -> str:
    """``device/<module>`` for light, light2, fan, blower, heater, humidifier, dehumidifier, ps5…"""
    return f"device/{module}"


def key_of(key_path: list[str] | tuple[str, ...]) -> str:
    return "/".join(str(x) for x in key_path)


def read_path(key: str) -> list[str] | None:
    """keyPath of the targeted getConfigField that answers for ``key``; None: getConfigFile only."""
    if key in CONFIG_FILE_ONLY:
        return None
    return key.split("/")


@dataclass(frozen=True, slots=True)
class Block:
    """One config block. ``value`` None means "read, and the device has none" (e.g. no plan)."""

    value: Any
    loaded_at: float
    source: str           # getConfigField | getConfigFile | write


class ConfigStore:
    """Config blocks of one device, keyed by wire address."""

    def __init__(self, clock: Callable[[], float]) -> None:
        self._clock = clock
        self._blocks: dict[str, Block] = {}
        self._waiters: dict[str, list[asyncio.Future[None]]] = {}
        self._generation = 0
        self._written: dict[str, int] = {}     # key -> generation of a write not yet re-read

    @property
    def generation(self) -> int:
        """Advances with every fold. A request remembers it when it is sent."""
        return self._generation

    def is_loaded(self, key: str) -> bool:
        return key in self._blocks

    def get(self, key: str) -> Block | None:
        return self._blocks.get(key)

    def copy_of(self, key: str) -> Any:
        """Deep copy of a loaded block's value (builders never share objects with the store)."""
        return copy.deepcopy(self._blocks[key].value)

    def keys(self) -> list[str]:
        return sorted(self._blocks)

    def load(self, key: str, value: Any, source: str, sent_gen: int | None = None) -> bool:
        """A block as the device reported it. Returns False when the answer was ignored.

        ``sent_gen`` is :attr:`generation` when the request this answers was sent (None: not our
        request, or not matched). After a write of ``key``, only the answer to a request sent
        after that write may replace the folded block; anything older or unattributable is
        ignored until then (audit C1).
        """
        written = self._written.get(key)
        if written is not None:
            if sent_gen is None or sent_gen < written:
                return False
            del self._written[key]
        self._blocks[key] = Block(copy.deepcopy(value), self._clock(), source)
        for fut in self._waiters.pop(key, []):
            if not fut.done():
                fut.set_result(None)
        return True

    def fold(self, key: str, value: Any) -> None:
        """A block we just wrote (optimistic, invariant 27); keeps the block loaded."""
        self._generation += 1
        self._written[key] = self._generation
        self._blocks[key] = Block(copy.deepcopy(value), self._clock(), "write")

    def update_outlet(self, key: str, outlet_key: str, obj: Mapping[str, Any]) -> None:
        """Fold one written outlet object into its loaded strip block."""
        blk = self._blocks.get(key)
        value = copy.deepcopy(blk.value) if blk and isinstance(blk.value, dict) else {}
        value.setdefault(outlet_key, {})
        if isinstance(value[outlet_key], dict):
            value[outlet_key].update(copy.deepcopy(dict(obj)))
        else:
            value[outlet_key] = copy.deepcopy(dict(obj))
        self.fold(key, value)

    async def wait_loaded(self, key: str, within: float) -> bool:
        """Wait until ``key`` is loaded (now or by a later :meth:`load`); False on timeout."""
        if key in self._blocks:
            return True
        fut: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._waiters.setdefault(key, []).append(fut)
        try:
            await asyncio.wait_for(fut, within)
        except TimeoutError:
            pass
        finally:
            waiters = self._waiters.get(key)
            if waiters and fut in waiters:
                waiters.remove(fut)
        return key in self._blocks

    def release_waiters(self) -> None:
        """The device is gone: wake every waiter; :meth:`wait_loaded` then returns False.

        Waiters are resolved, not cancelled: the caller's task was not cancelled, so it must get
        a result (``not_loaded``), not a ``CancelledError`` (audit C14).
        """
        for futs in self._waiters.values():
            for fut in futs:
                if not fut.done():
                    fut.set_result(None)
        self._waiters.clear()


@dataclass
class LiveState:
    """What the device reports right now, plus display fallbacks and log cursors."""

    views: dict[str, dict[str, Any]] = field(default_factory=dict)
    last_level: dict[str, int] = field(default_factory=dict)
    alarm_cursor: LogCursor = field(default_factory=LogCursor)
    oplog_cursor: LogCursor = field(default_factory=LogCursor)

    def merge(self, d: Mapping[str, Any]) -> None:
        """Merge the module blocks of a getDevSta/getConfigField ``data``."""
        for module in VIEW_MODULES:
            blk = d.get(module)
            if isinstance(blk, dict):
                self.views.setdefault(module, {}).update(copy.deepcopy(blk))
        for module in LEVEL_MODULES:
            blk = d.get(module)
            if isinstance(blk, dict):
                lvl = blk.get("level", blk.get("mLevel", 0))
                if isinstance(lvl, int | float) and not isinstance(lvl, bool) and lvl > 0:
                    self.last_level[module] = int(lvl)

    def fold(self, module: str, block: Mapping[str, Any]) -> None:
        """A written module block also updates the display view."""
        self.views.setdefault(module, {}).update(copy.deepcopy(dict(block)))

    def view(self, module: str) -> dict[str, Any]:
        return self.views.get(module, {})


@dataclass
class DeviceStore:
    """Everything the core keeps per device."""

    config: ConfigStore
    live: LiveState = field(default_factory=LiveState)

    @classmethod
    def create(cls, clock: Callable[[], float]) -> DeviceStore:
        return cls(config=ConfigStore(clock))

    def close(self) -> None:
        with contextlib.suppress(RuntimeError):
            self.config.release_waiters()
