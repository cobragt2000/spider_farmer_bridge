"""The controllers' Bluetooth channel: message format, broadcast and the link the hub uses."""
from __future__ import annotations

import asyncio
import json

import pytest

from custom_components.sf.core import api
from custom_components.sf.core.bluetooth import advert, codec
from custom_components.sf.core.bluetooth.link import BluetoothLink
from custom_components.sf.core.devices.detection import DETECT_MIN_FRAMES

from .hubkit import FakeLink, device_frame, make_hub

MAC = "0A1B2C3D4E01"
# A getDevSta request in the unencrypted form of firmware before 3.12.
PLAIN_FRAME = bytes.fromhex(
    "aaaa00030042" "0001" "1bad" "00000034" "00000000" "0034"
    "7b226d6574686f64223a22676574446576537461222c226d73674964223a2231222c22706964223a22222c22756964"
    "223a22227d" "1e02")
STATUS = {"method": "getSysSta", "pid": MAC, "pcode": 1004, "uid": "u1", "code": 200, "msg": "ok",
          "data": {"sys": {"ver": "3.23"}}}


def _bytes(message: dict) -> bytes:
    return json.dumps(message, separators=(",", ":")).encode()


def test_crc_check_value() -> None:
    assert codec.crc16(b"123456789") == 0x4B37


@pytest.mark.parametrize("product", [1002, 1003, 1004, 1005, 1007, 1008])
@pytest.mark.parametrize("size", [1, 15, 16, 149, 150, 4000])
def test_round_trip_in_any_pieces(product: int, size: int) -> None:
    payload = b"{" + b"x" * size + b"}"
    frames = codec.encode(product, payload)
    assert all(len(f) <= codec.PART_SIZE + 22 for f in frames)
    stream = b"".join(frames)
    for step in (1, 7, 244, len(stream)):
        reader = codec.Decoder(product)
        got = [m for i in range(0, len(stream), step) for m in reader.feed(stream[i:i + step])]
        assert got == [payload]


def test_unencrypted_and_bare_answers_of_old_firmware() -> None:
    reader = codec.Decoder(1004)
    want = {"method": "getDevSta", "msgId": "1", "pid": "", "uid": ""}
    assert [json.loads(m) for m in reader.feed(PLAIN_FRAME)] == [want]
    bare = _bytes({"msg": "gr\u00fcn", **want})
    assert reader.feed(bare[:20]) == []
    assert reader.feed(bare[20:] + PLAIN_FRAME) == [bare, reader.feed(PLAIN_FRAME)[0]]


def test_damaged_frames_are_skipped_not_fatal() -> None:
    good = codec.encode(1004, _bytes(STATUS))
    first = bytearray(good[0])
    first[40] ^= 0xFF
    reader = codec.Decoder(1004)
    assert reader.feed(bytes(first) + b"\xaa\xaa\x00\x03\xff\xff{noise") == []
    assert reader.feed(b"".join(good)) == [_bytes(STATUS)]
    # A frame of another product: complete and intact, but not for this key.
    assert codec.Decoder(1007).feed(b"".join(good)) == []


def test_lost_parts_do_not_pile_up() -> None:
    reader = codec.Decoder(1004)
    for n in range(20):
        reader.feed(codec.encode(1004, b"{" + b"%03d" % n * 100 + b"}")[0])
    assert len(reader._open) <= 4


@pytest.mark.parametrize(("name", "data", "want"), [
    ("SF-GGS-CB", "ec030b0a1b2c3d4e0100000000010000", (1004, True, True)),
    ("SF-GGS-CB", "ec030a0a1b2c3d4e0100000000010000", (1004, False, True)),
    ("SF-GGS-CB", "ec03010a1b2c3d4e0100000000010000", (1004, True, False)),
    ("SF-GGS-PS1", "ef030b0a1b2c3d4e01010000000100", (1007, True, True)),
    ("SF-GGS-LC", "ed030b0a1b2c3d4e0102520300010000", (1005, True, True)),
])
def test_broadcast(name: str, data: str, want: tuple[int, bool, bool]) -> None:
    seen = advert.parse(name, {0xFFFF: bytes.fromhex(data)})
    assert seen == advert.Advert(want[0], "0a1b2c3d4e01", want[1], want[2])


@pytest.mark.parametrize(("name", "data"), [
    ("Lamp", {0xFFFF: bytes(16)}), (None, {}), ("SF-GGS-CB", {}), ("SF-GGS-CB", {0xFFFF: b"\xec\x03"}),
    ("SF-GGS-XX", {0xFFFF: b"\x01" * 16})])
def test_broadcast_of_others(name: str | None, data: dict[int, bytes]) -> None:
    assert advert.parse(name, data) is None


class Device:
    """The far end: decodes what is written and can answer."""

    def __init__(self, product: int = 1004) -> None:
        self.product = product
        self.reader = codec.Decoder(product)
        self.got: list[dict] = []
        self.fail = False

    async def write(self, frame: bytes) -> None:
        if self.fail:
            raise OSError("gone")
        self.got += [json.loads(m) for m in self.reader.feed(frame)]

    def say(self, link: BluetoothLink, message: dict) -> None:
        for f in codec.encode(self.product, _bytes(message)):
            link.received(f)


async def _until(check) -> None:
    async with asyncio.timeout(2):
        while not check():  # noqa: ASYNC110 - any condition
            await asyncio.sleep(0.005)


async def test_hub_works_over_bluetooth() -> None:
    hub, listener = make_hub(allow_control=True)
    dev = Device()
    link = BluetoothLink(MAC, 1004, hub, dev.write)
    task = asyncio.create_task(link.run())
    await _until(lambda: link.mac in hub.sessions)
    for _ in range(DETECT_MIN_FRAMES):         # what a display reports; its type shows after a few
        dev.say(link, {**STATUS, "method": "getDevSta",
                       "data": {"sensor": {"temp": 20.7, "humi": 32.5, "vpd": 1.65,
                                           "isDayEnvTarget": 1, "isDaySensor": 0}}})
    assert float(listener.states()["temperature"]) == pytest.approx(20.7)
    await _until(lambda: any(r["method"] == "getConfigField" for r in dev.got))   # it was polled
    assert {r["uid"] for r in dev.got if r["method"] == "getConfigField"} == {"u1"}
    link.close()
    await task
    assert link.mac not in hub.sessions
    assert listener.of(api.AvailabilityChanged)[-1].online is False
    assert link.send_to_device(b"") is False


async def test_wifi_takes_over_without_a_gap() -> None:
    hub, listener = make_hub(quiet=True)
    dev = Device()
    link = BluetoothLink(MAC, 1004, hub, dev.write)
    task = asyncio.create_task(link.run())
    await _until(lambda: link.mac in hub.sessions)
    wifi = FakeLink(MAC)
    hub.link_opened(wifi)
    link.close()
    await task
    assert hub.sessions[link.mac].link is wifi
    assert all(e.online for e in listener.of(api.AvailabilityChanged))
    device_frame(hub, wifi, {"method": "getDevSta", "data": {"sensor": {"temp": 21.0}}})
    assert float(listener.states()["temperature"]) == pytest.approx(21.0)


async def test_link_ends_on_a_failed_write_and_on_silence() -> None:
    hub, _ = make_hub(quiet=True)
    dev = Device()
    dev.fail = True
    link = BluetoothLink(MAC, 1004, hub, dev.write)
    task = asyncio.create_task(link.run())
    await _until(lambda: link.mac in hub.sessions)
    s = hub.sessions[link.mac]
    s.send(s.request("getSysSta"))
    await asyncio.wait_for(task, 2)
    silent = BluetoothLink(MAC, 1004, hub, Device().write, silence=0.05)
    await asyncio.wait_for(silent.run(), 2)
    assert silent.closed and not hub.sessions
