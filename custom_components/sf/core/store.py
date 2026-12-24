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
  one on the device). A block can also be *doubted*: the live frames show that somebody changed
  the device since we read it, so the next command reads it again before it builds on it.
- :class:`LiveState` holds the merged per-module view the display decoders fall back to for
  config-only keys (exactly the original code cache, so decoded strings stay identical), the last
  non-zero level per module, and the log cursors. Nothing in it is ever written to a device.
"""
from __future__ import annotations

import asyncio
import contextlib
import copy
from collections.abc import Callable, Iterable, Mapping, Sequence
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
        self._doubted: set[str] = set()        # changed on the device since we read them

    @property
    def generation(self) -> int:
        """Advances with every fold. A request remembers it when it is sent."""
        return self._generation

    def is_loaded(self, key: str) -> bool:
        """There is a block a command may build on."""
        return key in self._blocks and key not in self._doubted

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
        self._doubted.discard(key)
        self._blocks[key] = Block(copy.deepcopy(value), self._clock(), source)
        for fut in self._waiters.pop(key, []):
            if not fut.done():
                fut.set_result(None)
        return True

    def fold(self, key: str, value: Any) -> None:
        """A block we just wrote (optimistic, invariant 27); keeps the block loaded."""
        self._generation += 1
        self._written[key] = self._generation
        self._doubted.discard(key)
        self._blocks[key] = Block(copy.deepcopy(value), self._clock(), "write")

    def fold_path(self, key_path: Sequence[str], value: Any) -> None:
        """What the SF app wrote at ``key_path``, seen on the cloud leg: a command sent before the
        confirm read must build on it, or it would undo it. Merged, in case it is not the whole
        block; a block we never read is left alone."""
        def onto(old: Any) -> Any:
            return {**old, **value} if isinstance(old, dict) and isinstance(value, dict) else value

        key, parent = key_of(tuple(key_path)), key_of(tuple(key_path[:-1]))
        if key in self._blocks:
            self.fold(key, onto(self._blocks[key].value))
        elif parent in self._blocks and isinstance(self._blocks[parent].value, dict):
            block = self.copy_of(parent)
            block[key_path[-1]] = onto(block.get(key_path[-1]))
            self.fold(parent, block)

    def doubt(self, key: str) -> None:
        """The device reports something else than this block says. Not while a write of ours is
        still to be re-read: the live frames are behind then."""
        if key in self._blocks and key not in self._written:
            self._doubted.add(key)

    def trust(self, keys: Iterable[str]) -> None:
        """No answer came: what we have is still the best there is."""
        self._doubted.difference_update(keys)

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
        if self.is_loaded(key):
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
        return self.is_loaded(key)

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
    seen: dict[str, tuple[Any, ...]] = field(default_factory=dict)     # see changed_by_hand()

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


# Their live ``on``/``level`` equal the stored ``mOnOff``/``mLevel`` while they are in Manual. Not
# the climate devices: on/off is the op log's (invariant 29) and the level pulses (invariant 30).
_FOLLOW = ("light", "light2", "fan", "blower")
_STRIPS = ("outlet", "ps5", "ps10")
_OWN = ("modeType", "mOnOff", "mLevel")


def changed_by_hand(store: DeviceStore, d: Mapping[str, Any]) -> list[str]:
    """Blocks that no longer describe the device: a getDevSta shows an on/off, level or mode that is
    new and not what we have on file, so somebody used the controller's own screen or knob.

    Only what is *new* counts: something that always differs must not cost a read per command.
    """
    out: list[str] = []
    for module in VIEW_MODULES:
        live = d.get(module)
        key = OUTLET if module == OUTLET else module_key(module)
        blk = store.config.get(key)
        if not isinstance(live, dict) or blk is None or not isinstance(blk.value, dict):
            continue
        if module in _STRIPS:
            parts = [(f"{key}/{n}", o, blk.value.get(n)) for n, o in live.items()]
        else:
            parts = [(key, live, blk.value)]
        for name, now, stored in parts:
            if isinstance(now, dict) and isinstance(stored, dict) and _news(
                    store.live.seen, name, now, stored, module in _FOLLOW or module in _STRIPS):
                out.append(key)
    return out


def _news(seen: dict[str, tuple[Any, ...]], name: str, now: Mapping[str, Any],
          stored: Mapping[str, Any], follows: bool) -> bool:
    values = tuple(_number(now.get(k)) for k in (*_OWN, "on", "level"))
    if seen.get(name) == values:
        return False
    seen[name] = values
    pairs = list(zip(values, _OWN, strict=False))
    if follows and not _number(stored.get("modeType")):
        on, level = values[3:]
        pairs.append((on, "mOnOff"))
        if on:
            pairs.append((level, "mLevel"))
    return any(v is not None and k in stored and v != _number(stored[k]) for v, k in pairs)


def _number(value: object) -> int | None:
    try:
        return int(float(value))  # type: ignore[arg-type]
    except (ValueError, TypeError, OverflowError):
        return None
