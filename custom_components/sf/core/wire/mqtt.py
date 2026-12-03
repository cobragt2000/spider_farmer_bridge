"""MQTT 3.1.1 wire codec for the controller link.

Only the packets the bridge meets are decoded: CONNECT, PUBLISH, SUBSCRIBE, PUBREL, PINGREQ and
DISCONNECT from the device, CONNACK/SUBACK/PUBACK/PUBREC/PUBCOMP/PINGRESP when the bridge acts as
the broker itself (cloud unreachable). Every decoded frame keeps its exact raw bytes, so the relay
can forward frames unchanged and frame-aligned (original forwarded raw 4096-byte chunks, so an
injected command could land inside a frame).

Differences to the original codec (original/custom_components/sf/proxy/mqtt_parser.py):
- A frame larger than ``max_frame`` raises :class:`FrameTooLarge` instead of growing the buffer
  without limit.
- A malformed length raises :class:`ProtocolError`; the original code dropped a byte and tried to
  resync, which cannot be done safely on a byte stream. The caller closes the connection.
- QoS 2 is supported in the local broker (PUBREC/PUBCOMP) instead of being ignored.

Byte layouts follow the OASIS MQTT 3.1.1 standard; section numbers are given per function.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from enum import IntEnum

DEFAULT_MAX_FRAME = 1024 * 1024   # largest getConfigFile seen in tests is far below this


class PacketType(IntEnum):
    """Control packet types (MQTT 3.1.1 §2.2.1)."""

    CONNECT = 1
    CONNACK = 2
    PUBLISH = 3
    PUBACK = 4
    PUBREC = 5
    PUBREL = 6
    PUBCOMP = 7
    SUBSCRIBE = 8
    SUBACK = 9
    UNSUBSCRIBE = 10
    UNSUBACK = 11
    PINGREQ = 12
    PINGRESP = 13
    DISCONNECT = 14


class ProtocolError(Exception):
    """The byte stream is not valid MQTT; the connection must be closed."""


class FrameTooLarge(ProtocolError):
    """A frame announces a length above the configured limit."""


@dataclass(frozen=True, slots=True)
class Frame:
    """One control packet with its exact bytes on the wire."""

    type: int
    flags: int
    body: bytes
    raw: bytes


@dataclass(frozen=True, slots=True)
class Connect:
    """CONNECT (§3.1). The client id is the device MAC for Spider Farmer controllers."""

    client_id: str
    protocol_name: str
    protocol_level: int
    clean_session: bool
    keepalive: int
    username: str | None
    has_password: bool


@dataclass(frozen=True, slots=True)
class Publish:
    """PUBLISH (§3.3)."""

    topic: str
    payload: bytes
    qos: int
    retain: bool
    dup: bool
    packet_id: int | None


@dataclass(frozen=True, slots=True)
class Subscribe:
    """SUBSCRIBE (§3.8): packet id and (topic filter, requested QoS) pairs."""

    packet_id: int
    filters: tuple[tuple[str, int], ...]


class _Cursor:
    """Sequential reader; every read past the end raises ProtocolError."""

    __slots__ = ("_b", "_i")

    def __init__(self, buf: bytes) -> None:
        self._b = buf
        self._i = 0

    def remaining(self) -> int:
        return len(self._b) - self._i

    def u8(self) -> int:
        if self._i >= len(self._b):
            raise ProtocolError("truncated packet")
        v = self._b[self._i]
        self._i += 1
        return v

    def u16(self) -> int:
        return (self.u8() << 8) | self.u8()

    def take(self, n: int) -> bytes:
        if self._i + n > len(self._b):
            raise ProtocolError("truncated packet")
        chunk = self._b[self._i:self._i + n]
        self._i += n
        return chunk

    def rest(self) -> bytes:
        chunk = self._b[self._i:]
        self._i = len(self._b)
        return chunk

    def string(self) -> str:
        """UTF-8 string with a 2-byte length prefix (§1.5.3)."""
        return self.take(self.u16()).decode("utf-8", errors="replace")


def encode_remaining_length(value: int) -> bytes:
    """Variable byte integer (§2.2.3), 1 to 4 bytes."""
    if not 0 <= value <= 268_435_455:
        raise ValueError(f"remaining length out of range: {value}")
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            byte |= 0x80
        out.append(byte)
        if not value:
            return bytes(out)


@dataclass
class FrameReader:
    """Incremental frame splitter for one direction of one connection.

    ``feed`` takes whatever the socket returned and yields every complete frame; an incomplete
    tail is kept for the next call. The buffer never holds more than one partial frame, and a
    frame above ``max_frame`` bytes is rejected as soon as its header announces it.
    """

    max_frame: int = DEFAULT_MAX_FRAME
    _buf: bytearray = field(default_factory=bytearray)

    @property
    def pending(self) -> int:
        """Bytes of an incomplete frame waiting for more data."""
        return len(self._buf)

    def feed(self, data: bytes) -> list[Frame]:
        self._buf += data
        frames: list[Frame] = []
        while True:
            frame = self._next()
            if frame is None:
                return frames
            frames.append(frame)

    def _next(self) -> Frame | None:
        buf = self._buf
        if len(buf) < 2:
            return None
        length = 0
        shift = 0
        pos = 1
        while True:
            if pos >= len(buf):
                return None
            byte = buf[pos]
            pos += 1
            length |= (byte & 0x7F) << shift
            if not byte & 0x80:
                break
            shift += 7
            if shift > 21:
                raise ProtocolError("remaining length longer than 4 bytes")
        total = pos + length
        if total > self.max_frame:
            raise FrameTooLarge(f"frame of {total} bytes exceeds limit {self.max_frame}")
        if len(buf) < total:
            return None
        raw = bytes(buf[:total])
        del buf[:total]
        return Frame(type=raw[0] >> 4, flags=raw[0] & 0x0F, body=raw[pos:], raw=raw)


def decode_connect(frame: Frame) -> Connect:
    """CONNECT (§3.1.2, §3.1.3)."""
    if frame.type != PacketType.CONNECT:
        raise ProtocolError("not a CONNECT packet")
    cur = _Cursor(frame.body)
    name = cur.string()
    level = cur.u8()
    flags = cur.u8()
    keepalive = cur.u16()
    client_id = cur.string()
    if flags & 0x04:              # will flag: will topic + will message
        cur.string()
        cur.take(cur.u16())
    username = cur.string() if flags & 0x80 else None
    return Connect(client_id=client_id, protocol_name=name, protocol_level=level,
                   clean_session=bool(flags & 0x02), keepalive=keepalive,
                   username=username, has_password=bool(flags & 0x40))


def decode_publish(frame: Frame) -> Publish:
    """PUBLISH (§3.3.1, §3.3.2)."""
    if frame.type != PacketType.PUBLISH:
        raise ProtocolError("not a PUBLISH packet")
    qos = (frame.flags >> 1) & 0x03
    if qos == 3:
        raise ProtocolError("PUBLISH with QoS 3")
    cur = _Cursor(frame.body)
    topic = cur.string()
    packet_id = cur.u16() if qos else None
    return Publish(topic=topic, payload=cur.rest(), qos=qos, retain=bool(frame.flags & 0x01),
                   dup=bool(frame.flags & 0x08), packet_id=packet_id)


def decode_subscribe(frame: Frame) -> Subscribe:
    """SUBSCRIBE (§3.8.2, §3.8.3)."""
    if frame.type != PacketType.SUBSCRIBE:
        raise ProtocolError("not a SUBSCRIBE packet")
    cur = _Cursor(frame.body)
    packet_id = cur.u16()
    filters: list[tuple[str, int]] = []
    while cur.remaining():
        topic = cur.string()
        filters.append((topic, cur.u8() & 0x03))
    if not filters:
        raise ProtocolError("SUBSCRIBE without topic filters")
    return Subscribe(packet_id=packet_id, filters=tuple(filters))


def decode_packet_id(frame: Frame) -> int:
    """Packet id of PUBACK/PUBREC/PUBREL/PUBCOMP/UNSUBSCRIBE (first two body bytes)."""
    return _Cursor(frame.body).u16()


def encode_publish(topic: str, payload: bytes, qos: int = 0, retain: bool = False,
                   packet_id: int | None = None) -> bytes:
    """PUBLISH (§3.3). The bridge injects commands as QoS 0."""
    if qos not in (0, 1, 2):
        raise ValueError("qos must be 0, 1 or 2")
    if qos and packet_id is None:
        raise ValueError("qos > 0 needs a packet id")
    topic_b = topic.encode("utf-8")
    variable = len(topic_b).to_bytes(2, "big") + topic_b
    if qos:
        variable += int(packet_id or 0).to_bytes(2, "big")
    variable += payload
    header = (PacketType.PUBLISH << 4) | (qos << 1) | (1 if retain else 0)
    return bytes([header]) + encode_remaining_length(len(variable)) + variable


def encode_connack(return_code: int = 0, session_present: bool = False) -> bytes:
    """CONNACK (§3.2)."""
    return bytes([PacketType.CONNACK << 4, 0x02, 1 if session_present else 0, return_code & 0xFF])


def encode_suback(packet_id: int, granted: list[int]) -> bytes:
    """SUBACK (§3.9): grant each requested QoS (capped at 2)."""
    variable = int(packet_id).to_bytes(2, "big") + bytes(min(max(q, 0), 2) for q in granted)
    return bytes([PacketType.SUBACK << 4]) + encode_remaining_length(len(variable)) + variable


def _ack(ptype: PacketType, packet_id: int, flags: int = 0) -> bytes:
    return bytes([(ptype << 4) | flags, 0x02]) + int(packet_id).to_bytes(2, "big")


def encode_puback(packet_id: int) -> bytes:
    """PUBACK (§3.4) for a QoS 1 PUBLISH."""
    return _ack(PacketType.PUBACK, packet_id)


def encode_pubrec(packet_id: int) -> bytes:
    """PUBREC (§3.5), first answer to a QoS 2 PUBLISH."""
    return _ack(PacketType.PUBREC, packet_id)


def encode_pubcomp(packet_id: int) -> bytes:
    """PUBCOMP (§3.7), answer to PUBREL."""
    return _ack(PacketType.PUBCOMP, packet_id)


def encode_unsuback(packet_id: int) -> bytes:
    """UNSUBACK (§3.11)."""
    return _ack(PacketType.UNSUBACK, packet_id)


def encode_pingresp() -> bytes:
    """PINGRESP (§3.13)."""
    return bytes([PacketType.PINGRESP << 4, 0x00])


def encode_disconnect() -> bytes:
    """DISCONNECT (§3.14)."""
    return bytes([PacketType.DISCONNECT << 4, 0x00])
