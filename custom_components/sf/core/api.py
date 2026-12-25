"""Typed interface between the protocol core and the Home Assistant layer.

The original proxy talked to the HA side through ``bus.publish(topic, str)`` plus about 25 optional
callbacks looked up with ``getattr`` ("Interface to the HA side"). This
module replaces both with explicit, documented events and requests:

- Device -> HA: the hub calls ``HubListener.handle(event)`` with one of the :data:`HubEvent`
  dataclasses below, in the order the original code made the corresponding call. Every event names the original call it replaces.
- HA -> device: the HA layer calls ``HubControl.execute(request)`` with a :class:`Command` (the original ``ggs/ha/{mac}/{field}[/{sub}]/set`` topics) or one of the typed write requests (the original ``MITMProxy.write_*`` methods). The result is explicit (:class:`CommandResult`); the original code swallowed errors and reported success when nothing was sent.

State values (``StateChanged.value``) are exactly the original strings: ``"ON"``/``"OFF"``, ``HH:MM``
clock times, ``HH:MM:SS`` durations, JSON documents for ``light_{n}``, ``fan``, ``blower``,
``outlet_{n}_ts_schedule``, ``se_schedule`` … and temperatures in the HA unit (°C or °F), which is
passed to the hub as a :class:`TempUnit` instead of the original module global
.

Ownership of the original value overrides:

- Kept in the core because the core owns the state they depend on: the light-mode label
  "PPFD - Plan" while a grow plan runs, and the
  op-log/gear rule for climate accessories (the core tracks the gear it decoded itself instead of reading HA's published state back, original ``cached``).
- Left to the HA layer because they depend on HA options: the external-sensor mirror
   and the virtual outlet environment modes
  (``env_outlet_mode_override`` / ``env_outlet_modetype_override`` / ``maybe_adopt_env_outlet``). The hub announces outlet modes with :class:`OutletModesReported` before the
  matching :class:`StateChanged` events (original order: adopt first, then publish).

This module has no Home Assistant import and no runtime dependency on the rest of the core.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Protocol, TypedDict

# ── Basic types ──────────────────────────────────────────────────────────────


class DeviceType(StrEnum):
    """Wire device types."""

    CB = "cb"        # display panel ("Display Panel")
    PS5 = "ps5"      # power strip AC5
    PS10 = "ps10"    # power strip AC10
    ST = "st"        # S-Station (single smart plug)
    LC = "lc"        # light controller
    SE = "se"        # standalone SE light (flat schema, pcode 1005)


STRIP_TYPES = frozenset({DeviceType.PS5, DeviceType.PS10, DeviceType.ST})
FULL_TYPES = frozenset({DeviceType.CB, DeviceType.PS5, DeviceType.PS10, DeviceType.ST})


class TempUnit(StrEnum):
    """Display unit for temperatures. The wire is always °C."""

    CELSIUS = "°C"
    FAHRENHEIT = "°F"

    @classmethod
    def parse(cls, value: str) -> TempUnit:
        """Same rule as original ``set_unit``: anything ending in C is Celsius."""
        return cls.CELSIUS if str(value).strip().upper().endswith("C") else cls.FAHRENHEIT


def canonical_mac(raw: str) -> str:
    """Lowercase MAC without separators."""
    return raw.replace(":", "").replace("-", "").lower()


@dataclass(frozen=True, slots=True)
class DeviceInfo:
    """A detected controller. Replaces the original code ``device_cfg`` dict ``{"mac", "type"}``."""

    mac: str            # canonical (lowercase, no separators)
    mac_raw: str        # MQTT CONNECT client id as sent by the device
    type: DeviceType
    conclusive: bool    # False = tentative type that later evidence may correct

    def device_cfg(self) -> dict[str, str]:
        """The original ``device_cfg`` shape, for code that still expects it."""
        return {"mac": self.mac_raw, "type": self.type.value.upper()}


class Origin(StrEnum):
    """Which kind of device frame produced a state value."""

    LIVE = "live"              # getDevSta (self-report every ~6-10 s, or on demand)
    CONFIG = "config"          # getConfigField / getConfigFile
    SYSTEM = "system"          # getSysSta (only when the app asks)
    OPTIMISTIC = "optimistic"  # published right after a write, before the device confirms


# ── JSON-shaped payloads handed to the HA layer ──────────────────────────────


class AlarmEntry(TypedDict):
    """One alarm-log entry."""

    id: Any
    epoch: Any
    time: str | None
    devType: Any
    device: str | None
    alarmType: Any
    alarm: str


class OpLogEntry(TypedDict):
    """One operation-log entry."""

    id: Any
    epoch: Any
    time: str | None
    opType: Any
    modeType: Any
    devType: Any
    subidx: Any
    env: Any


class PlanLight(TypedDict):
    """A plan stage's light1/light2 block as the card edits it."""

    mode: str
    go_dark: Any
    turn_off: Any
    ts_start: str
    ts_stop: str
    ts_bri: int
    ts_fade: int
    ppfd_target: int
    ppfd_start: str
    ppfd_stop: str
    ppfd_fade: int
    ppfd_min: int
    ppfd_max: int


class PlanStage(TypedDict):
    """One grow-plan stage, flat, wire units."""

    stageId: Any
    label: str
    start: Any
    end: Any
    temp_day: Any
    temp_night: Any
    temp_dz: Any
    humi_day: Any
    humi_night: Any
    humi_dz: Any
    co2_day: Any
    co2_night: Any
    co2_dz: Any
    alarm: Any
    light1: PlanLight | None
    light2: PlanLight | None


class PlanProgress(TypedDict):
    """Live plan progress from getDevSta ``plan``."""

    running: bool
    stageId: Any
    totalDays: Any
    planted: Any
    remain: Any
    progress: Any


# ── Events: core -> HA ───────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class StateChanged:
    """A value for ``ggs/ha/{mac}/{field}/state``.

    ``field`` is the topic field (``temperature``, ``light_1``, ``outlet_3_mode`` …), ``value`` the
    exact original string. Values are emitted on every decode, not only on change; the HA layer deduplicates if it wants to.
    """

    mac: str
    field: str
    value: str
    origin: Origin

    @property
    def topic(self) -> str:
        return f"ggs/ha/{self.mac}/{self.field}/state"


@dataclass(frozen=True, slots=True)
class AvailabilityChanged:
    """``ggs/ha/{mac}/availability`` online/offline.

    Emitted on CONNECT (online), on the end of the connection that still owns the session
    (offline, invariant 3), when the stale sweep finds no frame for ``offline_timeout``
    seconds (offline) and on the first frame after that (online).
    """

    mac: str
    online: bool


@dataclass(frozen=True, slots=True)
class DeviceRegistered:
    """``register_device(device_cfg)``.

    ``initial`` is True right after detection. The original code repeats the call at most every 60 s on
    live frames so the HA side re-evaluates strip nesting; the hub keeps that cadence
    (``hub.REGISTER_REFRESH_SEC``).
    """

    device: DeviceInfo
    initial: bool


@dataclass(frozen=True, slots=True)
class DeviceRetyped:
    """``retype_device(device_cfg)``: stronger evidence replaced a tentative type."""

    device: DeviceInfo
    previous: DeviceType


@dataclass(frozen=True, slots=True)
class BlocksSeen:
    """``blocks_seen(mac_raw, blocks, device_cfg)``: evidence tokens the device reported.

    Tokens: block names with a truthy value (``light``, ``fan``, ``sys`` …), per-field air-sensor
    tokens ``sensor:temp`` … (only when a real probe is attached, invariant 7), ``selight`` and
    ``power``. After detection or a retype the whole evidence set is sent again.
    """

    device: DeviceInfo
    blocks: frozenset[str]


@dataclass(frozen=True, slots=True)
class OutletSeen:
    """``outlet_seen(mac_raw, n, device_cfg)``: the device reported outlet ``O{n}`` (v3.0.11)."""

    device: DeviceInfo
    number: int


@dataclass(frozen=True, slots=True)
class SoilProbeFirmware:
    """``note_soil_type(serial, mst_fw_ver)``: 65535 marks a Basic probe, anything else Pro.

    Emitted before :class:`SoilProbeSeen` for the same probe, and
    afterwards only when the firmware value changes.
    """

    mac: str
    probe_id: str
    firmware: Any


@dataclass(frozen=True, slots=True)
class SoilProbeSeen:
    """``register_soil(mac_raw, probe_id, device_cfg)``, once per probe and session (invariant 9)."""

    device: DeviceInfo
    probe_id: str


@dataclass(frozen=True, slots=True)
class EvidenceSettled:
    """End of the detection window (3 frames or 8 s after the first).

    Replaces ``prune_outlet`` for every outlet in ``absent_outlets`` and ``prune_blocks(mac_raw,
    evidence, device_cfg)``. Emitted once per session (again after a retype).
    """

    device: DeviceInfo
    evidence: frozenset[str]
    outlets: frozenset[int]
    absent_outlets: frozenset[int]


@dataclass(frozen=True, slots=True)
class AlarmEntries:
    """``apply_alarms(mac_raw, entries)``: alarm-log page or the live ``alarmLast`` entry."""

    mac: str
    entries: tuple[AlarmEntry, ...]


@dataclass(frozen=True, slots=True)
class OpLogEntries:
    """``apply_oplog(mac_raw, entries)``: op-log page or the live ``oplogLast`` entry.

    The op log is the only source for climate "off" events (invariant 33). Use
    :func:`custom_components.sf.core.devices.logs.climate_activity` to derive the original
    ``{heater,humidifier,dehumidifier,blower}_active/_offline`` states from the merged list.
    """

    mac: str
    entries: tuple[OpLogEntry, ...]


@dataclass(frozen=True, slots=True)
class PlanConfigured:
    """``apply_plan(mac_raw, active, stages, present)`` from a getConfigFile."""

    mac: str
    active: bool
    stages: tuple[PlanStage, ...]
    present: bool


@dataclass(frozen=True, slots=True)
class PlanProgressed:
    """``apply_plan_progress(mac_raw, progress)`` from every getDevSta with a ``plan`` block."""

    mac: str
    progress: PlanProgress


@dataclass(frozen=True, slots=True)
class SoilConfigReported:
    """``apply_soil_labels(mac_raw, senConfig)``: the full soil-probe config array.

    ``states`` holds the per-probe calibration/substrate values the original bus published
     already converted to the display unit; ``labels`` maps probe id -> app label.
    """

    mac: str
    entries: tuple[Mapping[str, Any], ...]
    states: Mapping[str, str]
    labels: Mapping[str, str]


@dataclass(frozen=True, slots=True)
class AirCalibrationReported:
    """``apply_air_calibration(mac_raw, cal)`` with the display values."""

    mac: str
    calibration: Mapping[str, Any]
    states: Mapping[str, str]


@dataclass(frozen=True, slots=True)
class AlarmSettingsReported:
    """``apply_alarm_settings(mac_raw, alarm)``; ``decoded`` is the card JSON."""

    mac: str
    alarm: Mapping[str, Any]
    decoded: Mapping[str, Any] | None


@dataclass(frozen=True, slots=True)
class OutletModeReport:
    """One outlet's configured mode as the device reports it (``modeType``, ``tempAdd``, ``humiAdd``).

    ``mode`` is its name, which also depends on the S-Station's ``devType``.
    """

    number: int
    mode_type: Any
    temp_add: Any
    humi_add: Any
    mode: str | None = None


@dataclass(frozen=True, slots=True)
class OutletModesReported:
    """An outlet config block was decoded for strip ``mac``.

    Replaces ``maybe_adopt_env_outlet`` and ``set_outlet_mode_from_device``. Emitted before the
    :class:`StateChanged` events of the same block so the HA layer can adopt/release virtual
    environment outlets first and then apply its overrides (original v3.19.312).
    """

    mac: str
    device_type: DeviceType | None
    outlets: tuple[OutletModeReport, ...]


@dataclass(frozen=True, slots=True)
class CommandRejected:
    """The device answered one of our requests with a non-success ``code`` (new; original ignored it)."""

    mac: str
    method: str
    key_path: tuple[str, ...] | None
    code: Any
    message: str


HubEvent = (
    StateChanged | AvailabilityChanged | DeviceRegistered | DeviceRetyped | BlocksSeen | OutletSeen
    | SoilProbeFirmware | SoilProbeSeen | EvidenceSettled | AlarmEntries | OpLogEntries
    | PlanConfigured | PlanProgressed | SoilConfigReported | AirCalibrationReported
    | AlarmSettingsReported | OutletModesReported | CommandRejected
)


class HubListener(Protocol):
    """Receiver of hub events. Called synchronously on the event loop, in emission order.

    A listener must not block and must not raise; the hub logs and drops exceptions so a fault in
    the HA layer never breaks the relay.
    """

    def handle(self, event: HubEvent) -> None: ...


# ── Requests: HA -> core ─────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Command:
    """One entity command, the original code topic ``ggs/ha/{mac}/{field}[/{subfield}]/set``.

    ``field`` keeps the topic spelling (``light_1``, ``outlet_3_mode``, ``env_temp_day`` …);
    ``value`` is the payload string the entity sent (``ON``, ``42``, ``08:30``, JSON for lights and
    ``apply_bundle``).
    """

    mac: str
    field: str
    subfield: str | None
    value: str

    @property
    def topic(self) -> str:
        sub = f"/{self.subfield}" if self.subfield else ""
        return f"ggs/ha/{self.mac}/{self.field}{sub}/set"

    @classmethod
    def from_topic(cls, topic: str, value: str | bytes) -> Command | None:
        """Parse a original command topic; None when it is not one."""
        if isinstance(value, bytes):
            value = value.decode("utf-8", errors="replace")
        parts = topic.split("/")
        if len(parts) < 5 or parts[0] != "ggs" or parts[1] != "ha" or parts[-1] != "set":
            return None
        sub = ("/".join(parts[4:-1]) or None) if len(parts) >= 6 else None
        return cls(mac=canonical_mac(parts[2]), field=parts[3], subfield=sub, value=str(value))


class OutletPeriodIn(TypedDict, total=False):
    """Card outlet Time Slot period: ``{days: [0-6], start: "HH:MM", end: "HH:MM"}``."""

    days: list[int]
    start: str
    end: str


class SePeriodIn(TypedDict, total=False):
    """Card SE-light period: ``{enabled, days, start, end, brightness, fade (minutes)}``."""

    enabled: int | bool
    days: list[int]
    start: str
    end: str
    brightness: int
    fade: int


@dataclass(frozen=True, slots=True)
class WriteOutletSchedule:
    """``set_outlet_schedule`` service: up to 12 weekday-aware slots."""

    mac: str
    outlet: int
    periods: Sequence[OutletPeriodIn]


@dataclass(frozen=True, slots=True)
class WriteOutletConfig:
    """``set_outlet_config`` service: mode plus its config fields in one write."""

    mac: str
    outlet: int
    mode: str
    config: Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class WriteSeSchedule:
    """``set_se_schedule`` service: the SE light's full period list."""

    mac: str
    periods: Sequence[SePeriodIn]


@dataclass(frozen=True, slots=True)
class WriteAlarmSettings:
    """``set_alarm_settings`` service: ``{climate: [...], substrate: [...], other: [...]}``."""

    mac: str
    settings: Mapping[str, Any]


@dataclass(frozen=True, slots=True)
class WritePlan:
    """``set_plan`` service: card stage list merged over the stored plan."""

    mac: str
    stages: Sequence[Mapping[str, Any]]
    enabled: bool


@dataclass(frozen=True, slots=True)
class SetSensorHeating:
    """``set_sensor_heating`` service: start/stop the air-sensor self-clean."""

    mac: str
    on: bool


@dataclass(frozen=True, slots=True)
class RebootDevice:
    """``reboot_device`` service: ``setDevRestart`` only (invariant 35)."""

    mac: str


@dataclass(frozen=True, slots=True)
class SyncTimeZone:
    """Send ``setDevTimezone`` with HA's zone now (the hub also does it at connect)."""

    mac: str


Request = (
    Command | WriteOutletSchedule | WriteOutletConfig | WriteSeSchedule | WriteAlarmSettings
    | WritePlan | SetSensorHeating | RebootDevice | SyncTimeZone
)


class ResultStatus(StrEnum):
    SENT = "sent"              # handed to the device connection's outbound queue
    REFUSED = "refused"        # nothing was sent; see ``reason``
    NO_SESSION = "no_session"  # no live connection for that MAC


class RefusalReason(StrEnum):
    """Why a request was not sent. The HA layer maps these to translated errors."""

    NOT_LOADED = "not_loaded"            # the block to modify could not be read before the timeout
    UNKNOWN_COMMAND = "unknown_command"  # field/subfield is not a device command
    INVALID_VALUE = "invalid_value"      # value could not be parsed for this field
    NOT_SETTABLE = "not_settable"        # e.g. SE light "Linked" (invariant 10)
    UNKNOWN_PROBE = "unknown_probe"      # soil probe id not in the device's senConfig
    AMBIGUOUS_ROUTE = "ambiguous_route"  # several panels/strips could host this outlet
    UNSUPPORTED = "unsupported"          # not modelled on the wire (original: "stored in HA only")
    WRONG_DEVICE = "wrong_device"        # e.g. outlet command for a device without outlets
    NO_TIMEZONE = "no_timezone"          # HA time zone could not be resolved
    SEND_FAILED = "send_failed"          # connection closed while sending


@dataclass(frozen=True, slots=True)
class CommandResult:
    """Outcome of :meth:`HubControl.execute`."""

    status: ResultStatus
    reason: RefusalReason | None = None
    detail: str = ""
    messages: tuple[Mapping[str, Any], ...] = field(default=())

    @property
    def ok(self) -> bool:
        return self.status is ResultStatus.SENT

    @classmethod
    def refused(cls, reason: RefusalReason, detail: str = "") -> CommandResult:
        return cls(ResultStatus.REFUSED, reason, detail)

    @classmethod
    def no_session(cls, mac: str) -> CommandResult:
        return cls(ResultStatus.NO_SESSION, None, f"no live connection for {mac}")


@dataclass(frozen=True, slots=True)
class HubSettings:
    """Runtime switches the HA options change without a reload.

    ``allow_control`` here only gates the time-zone sync the hub sends on its own at connect; every user command is gated once in the HA layer. Changing ``block_cloud`` closes
    all sessions so devices reconnect in the new mode.
    """

    allow_control: bool = False
    block_cloud: bool = False
    offline_timeout: float = 30.0
    temp_unit: TempUnit = TempUnit.FAHRENHEIT


@dataclass(frozen=True, slots=True)
class TimeZoneSpec:
    """HA's time zone for ``setDevTimezone``: IANA name and POSIX rule (None if unknown)."""

    name: str
    posix: str | None


class HubControl(Protocol):
    """What the HA layer may call on the hub (original ``MITMProxy`` methods used by HA)."""

    async def execute(self, request: Request) -> CommandResult: ...

    def has_session(self, mac: str) -> bool: ...

    def host_panel_for_strip(self, strip_mac: str) -> str | None: ...

    def close_session(self, mac: str) -> bool: ...

    def close_all_sessions(self) -> None: ...

    def update_settings(self, settings: HubSettings) -> None: ...
