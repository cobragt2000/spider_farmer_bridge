"""A controller reached over Bluetooth, as the hub sees it.

The hub speaks MQTT frames to a :class:`~..transport.link.DeviceLink`. This link has the same surface:
it takes the JSON out of each PUBLISH and sends that, and gives every message of the device to the
handler as the PUBLISH it would have been. So the hub needs to know nothing about Bluetooth.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from ..api import canonical_mac
from ..protocol.envelope import DEFAULT_PREFIX
from ..wire import mqtt
from . import codec

_LOGGER = logging.getLogger(__name__)

QUEUE_LIMIT = 200          # requests waiting to be written
SILENCE = 60.0             # the device reports every 6-10 s; silent this long, the link is dead

Write = Callable[[bytes], Awaitable[Any]]


class BluetoothLink:
    """Same surface as ``DeviceLink``; :meth:`run` lives as long as the connection."""

    kind = "bluetooth"
    peer_ip = "bluetooth"

    def __init__(self, mac: str, product: int, handler: Any, write: Write, *,
                 clock: Callable[[], float] = time.monotonic, silence: float = SILENCE) -> None:
        self.client_id = mac.upper().replace(":", "")
        self.mac = canonical_mac(mac)
        self._product = product
        self._handler = handler
        self._write = write
        self._clock = clock
        self._silence = silence
        self._decoder = codec.Decoder(product)
        self._out: asyncio.Queue[bytes] = asyncio.Queue(QUEUE_LIMIT)
        self._closing = asyncio.Event()
        self._topic = f"SF/GGS/{DEFAULT_PREFIX}/API/UP/{self.client_id}"
        self.last_rx = clock()
        self.heard = False         # the device has said something

    @property
    def closed(self) -> bool:
        return self._closing.is_set()

    def close(self) -> None:
        self._closing.set()

    def send_to_device(self, frame: bytes) -> bool:
        """Queue the JSON of one MQTT PUBLISH. False when the link is closing or full."""
        if self.closed:
            return False
        for f in mqtt.FrameReader().feed(frame):
            if f.type != mqtt.PacketType.PUBLISH:
                continue
            try:
                self._out.put_nowait(mqtt.decode_publish(f).payload)
            except asyncio.QueueFull:
                _LOGGER.warning("[%s] Bluetooth queue full, closing", self.mac)
                self.close()
                return False
        return True

    def received(self, data: bytes) -> None:
        """One notification of the device."""
        if self.closed:
            return
        for message in self._decoder.feed(data):
            self.last_rx = self._clock()
            self.heard = True
            with contextlib.suppress(ValueError):
                if isinstance(json.loads(message), dict):
                    self._handler.device_publish(self, mqtt.Publish(
                        self._topic, message, qos=0, retain=False, dup=False, packet_id=None))

    async def run(self) -> None:
        """Announce the link, write what is queued; ends with the link closed and announced."""
        writer = asyncio.create_task(self._write_loop(), name=f"sf-bluetooth-{self.mac}")
        try:
            self._handler.link_opened(self)
            while not self.closed:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._closing.wait(), min(5.0, self._silence))
                if self._clock() - self.last_rx > self._silence:
                    _LOGGER.debug("[%s] Bluetooth link silent, closing", self.mac)
                    self.close()
        finally:
            self.close()
            writer.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await writer
            self._handler.link_closed(self)

    async def _write_loop(self) -> None:
        try:
            while True:
                for frame in codec.encode(self._product, await self._out.get()):
                    await self._write(frame)
        except asyncio.CancelledError:
            raise
        except Exception as err:      # noqa: BLE001 - bleak raises many kinds; each ends the link
            _LOGGER.debug("[%s] Bluetooth write failed: %r", self.mac, err)
            self.close()
