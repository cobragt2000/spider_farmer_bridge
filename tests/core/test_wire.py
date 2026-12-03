"""Tests for core/wire/mqtt.py."""
from __future__ import annotations

import pytest

from custom_components.sf.core.wire import mqtt


def _connect(client_id: str, username: str | None = None, will: bool = False,
             password: bool = False, keepalive: int = 60) -> bytes:
    flags = 0x02 | (0x80 if username else 0) | (0x40 if password else 0) | (0x04 if will else 0)
    body = b"\x00\x04MQTT\x04" + bytes([flags]) + keepalive.to_bytes(2, "big")
    body += len(client_id).to_bytes(2, "big") + client_id.encode()
    if will:
        body += b"\x00\x01w" + b"\x00\x02hi"
    if username:
        body += len(username).to_bytes(2, "big") + username.encode()
    if password:
        body += b"\x00\x03pwd"
    return bytes([0x10]) + mqtt.encode_remaining_length(len(body)) + body


def test_publish_roundtrip_all_qos():
    for qos, pid in ((0, None), (1, 7), (2, 65535)):
        raw = mqtt.encode_publish("SF/GGS/CB/API/UP/AABB", b'{"a":1}', qos=qos, packet_id=pid)
        (frame,) = mqtt.FrameReader().feed(raw)
        assert frame.raw == raw
        pub = mqtt.decode_publish(frame)
        assert (pub.topic, pub.payload, pub.qos, pub.packet_id) == (
            "SF/GGS/CB/API/UP/AABB", b'{"a":1}', qos, pid)


def test_reader_handles_byte_by_byte_and_batched_input():
    raws = [mqtt.encode_publish(f"t/{i}", bytes(300 * i)) for i in range(1, 6)]
    stream = b"".join(raws)
    reader = mqtt.FrameReader()
    out = []
    for byte in stream:
        out += reader.feed(bytes([byte]))
    assert [f.raw for f in out] == raws
    assert reader.pending == 0
    assert [f.raw for f in mqtt.FrameReader().feed(stream)] == raws


def test_remaining_length_boundaries():
    for size in (0, 127, 128, 16_383, 16_384, 200_000):
        raw = mqtt.encode_publish("x", b"\x00" * size)
        (frame,) = mqtt.FrameReader(max_frame=10_000_000).feed(raw)
        assert len(mqtt.decode_publish(frame).payload) == size


def test_frame_limit_is_enforced_from_the_header():
    raw = mqtt.encode_publish("x", b"\x00" * 5000)
    reader = mqtt.FrameReader(max_frame=1000)
    with pytest.raises(mqtt.FrameTooLarge):
        reader.feed(raw[:5])          # only the header has arrived


def test_malformed_length_is_a_protocol_error():
    with pytest.raises(mqtt.ProtocolError):
        mqtt.FrameReader().feed(bytes([0x30, 0xFF, 0xFF, 0xFF, 0xFF, 0x01]))


def test_truncated_publish_body_is_a_protocol_error():
    frame = mqtt.Frame(type=3, flags=0, body=b"\x00\x09abc", raw=b"")
    with pytest.raises(mqtt.ProtocolError):
        mqtt.decode_publish(frame)


def test_connect_variants():
    for kwargs in ({}, {"username": "dev"}, {"username": "dev", "password": True},
                   {"will": True, "username": "u"}):
        (frame,) = mqtt.FrameReader().feed(_connect("0a:1b:2c:3d:4e:99", **kwargs))
        conn = mqtt.decode_connect(frame)
        assert conn.client_id == "0a:1b:2c:3d:4e:99"
        assert conn.protocol_name == "MQTT" and conn.protocol_level == 4
        assert conn.username == kwargs.get("username")
        assert conn.has_password == bool(kwargs.get("password"))


def test_subscribe_and_suback():
    body = (12).to_bytes(2, "big") + b"\x00\x0bSF/GGS/CB/#\x01" + b"\x00\x01a\x00"
    raw = bytes([0x82]) + mqtt.encode_remaining_length(len(body)) + body
    (frame,) = mqtt.FrameReader().feed(raw)
    sub = mqtt.decode_subscribe(frame)
    assert sub.packet_id == 12 and sub.filters == (("SF/GGS/CB/#", 1), ("a", 0))
    assert mqtt.encode_suback(12, [1, 0]) == bytes([0x90, 0x04, 0x00, 0x0C, 0x01, 0x00])


def test_broker_answers():
    assert mqtt.encode_connack() == b"\x20\x02\x00\x00"
    assert mqtt.encode_puback(5) == b"\x40\x02\x00\x05"
    assert mqtt.encode_pubrec(5) == b"\x50\x02\x00\x05"
    assert mqtt.encode_pubcomp(5) == b"\x70\x02\x00\x05"
    assert mqtt.encode_pingresp() == b"\xd0\x00"
