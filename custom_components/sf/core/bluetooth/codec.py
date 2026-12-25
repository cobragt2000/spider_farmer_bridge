"""Message format of the controllers' Bluetooth channel.

The channel carries the JSON envelopes of the MQTT API (core/protocol/envelope.py) in binary frames.
All integers are big endian::

    0  magic AAAA    2  type 0003     4  length of the frame - 8
    6  version       1 = JSON, 2 = AES-128-CBC of the JSON (PKCS#7)
    8  CRC of the whole message (as sent, so of the ciphertext)
    10 length of the message (4)      14 offset of this part (4)     18 length of this part
    20 the part, then the CRC of everything before it

CRC-16/Modbus. A long message is sent in parts with the same CRC and length. Notifications are a byte
stream: a frame may span several, and one may hold several frames. Older firmware also answers in
version 1 or with bare JSON; everything from 3.12 (strips, displays) and 1.9 (S-Station) on speaks
only version 2.

Checked against real devices: displays, AC5 and AC10 on 3.23, S-Station 1.13, SE4500 light 1.7. First
described by the matthias1232, cr0ssn0tice and smurfy projects. Key and IV are fixed per product code
and ship in the vendor's app: like the REST cipher (sfcloud/crypto.py) they hide, they do not protect.
"""
from __future__ import annotations

import json
import struct
from dataclasses import dataclass

from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

SERVICE_UUID = "000000ff-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID = "0000ff01-0000-1000-8000-00805f9b34fb"
WRITE_UUID = "0000ff02-0000-1000-8000-00805f9b34fb"

PLAIN, AES = 1, 2
PART_SIZE = 150            # the app's size; a write above 497 bytes is acknowledged but ignored
MAX_MESSAGE = 256 * 1024   # the largest answer (getConfigFile) has a few kB
_MAGIC = b"\xaa\xaa\x00\x03"
_HEAD = struct.Struct(">4sHHHIIH")

# product code -> key, IV
_KEYS: dict[int, tuple[bytes, bytes]] = {
    1002: (b"mKli62mtym9j6Odi", b"h411AfTnVVusvsjE"),
    1003: (b"lVIlATSlxaS1btfd", b"84Rf7SUkinfvxNlc"),
    1004: (b"iVi6D24KxbrvXUuO", b"RnWokNEvKW6LcWJg"),
    1005: (b"BkJu61kLt3afuogT", b"2AKVNUbU4mvU3Elt"),
    1007: (b"FIUz0N1xrmaaso61", b"75YdgtITdMfiyS5x"),
    1008: (b"v04Y436txRWeHd6w", b"2pci13UbdjPR1blE"),
}


def supported(product: int) -> bool:
    return product in _KEYS


def crc16(data: bytes) -> int:
    """CRC-16/Modbus."""
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def encrypt(product: int, data: bytes) -> bytes:
    key, iv = _KEYS[product]
    pad = padding.PKCS7(128).padder()
    enc = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
    return enc.update(pad.update(data) + pad.finalize()) + enc.finalize()


def decrypt(product: int, data: bytes) -> bytes:
    """Raises ValueError when ``data`` was not encrypted for this product."""
    key, iv = _KEYS[product]
    dec = Cipher(algorithms.AES(key), modes.CBC(iv)).decryptor()
    pad = padding.PKCS7(128).unpadder()
    return pad.update(dec.update(data) + dec.finalize()) + pad.finalize()


def encode(product: int, payload: bytes, *, part_size: int = PART_SIZE) -> list[bytes]:
    """The frames for one JSON message; each goes out in a write of its own."""
    data = encrypt(product, payload)
    whole = crc16(data)
    frames = []
    for at in range(0, len(data), part_size):
        part = data[at:at + part_size]
        head = _HEAD.pack(_MAGIC, len(part) + _HEAD.size + 2 - 8, AES, whole, len(data), at,
                          len(part))
        frames.append(head + part + struct.pack(">H", crc16(head + part)))
    return frames


@dataclass(slots=True)
class _Message:
    size: int
    parts: dict[int, bytes]


class Decoder:
    """Notifications in, complete JSON messages out. Damaged frames are skipped."""

    def __init__(self, product: int) -> None:
        self._product = product
        self._buffer = bytearray()
        self._open: dict[tuple[int, int, int], _Message] = {}

    def feed(self, data: bytes) -> list[bytes]:
        self._buffer += data
        out: list[bytes] = []
        while (message := self._next()) is not None:
            if message:
                out.append(message)
        return out

    def _next(self) -> bytes | None:
        """The next message, b"" when a piece without one was consumed, None when more is needed."""
        buf = self._buffer
        start = buf.find(_MAGIC)
        brace = buf.find(b"{")
        if brace >= 0 and (start < 0 or brace < start):
            return self._bare_json(brace, start)
        if start < 0:
            del buf[:max(0, len(buf) - len(_MAGIC) + 1)]      # the magic may be cut in two
            return None
        del buf[:start]
        if len(buf) < _HEAD.size:
            return None
        _, length, version, whole, size, at, part_size = _HEAD.unpack_from(buf)
        end = length + 8
        if end != _HEAD.size + part_size + 2 or not 0 < size <= MAX_MESSAGE or at + part_size > size:
            del buf[:1]                                       # not a frame: look further on
            return b""
        if len(buf) < end:
            return None
        frame = bytes(buf[:end])
        if crc16(frame[:-2]) != int.from_bytes(frame[-2:]):
            del buf[:1]
            return b""
        del buf[:end]
        return self._part(version, whole, size, at, frame[_HEAD.size:-2])

    def _part(self, version: int, whole: int, size: int, at: int, part: bytes) -> bytes:
        key = (version, whole, size)
        if key not in self._open and len(self._open) >= 4:
            del self._open[next(iter(self._open))]            # its rest was lost
        message = self._open.setdefault(key, _Message(size, {}))
        message.parts[at] = part
        if sum(map(len, message.parts.values())) < size:
            return b""
        del self._open[key]
        data = b"".join(message.parts[k] for k in sorted(message.parts))
        if crc16(data) != whole:
            return b""
        if version != AES:
            return data
        try:
            return decrypt(self._product, data)
        except ValueError:
            return b""

    def _bare_json(self, brace: int, start: int) -> bytes | None:
        """Old firmware sends some answers as JSON without a frame."""
        buf = self._buffer
        try:
            text = bytes(buf[brace:]).decode("utf-8", "surrogateescape")
            _, end = json.JSONDecoder().raw_decode(text)
        except ValueError:
            if start >= 0:
                del buf[:start]                               # cut off by a frame: lost
                return b""
            if len(buf) > MAX_MESSAGE:
                buf.clear()
            return None
        used = len(text[:end].encode("utf-8", "surrogateescape"))
        message = bytes(buf[brace:brace + used])
        del buf[:brace + used]
        return message
