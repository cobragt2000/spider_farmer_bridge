"""Frame-aligned outbound queue: one per connection and direction.

The original code pumped raw 4096-byte chunks from the cloud to the device and let ``inject`` write
whole frames to the same writer at any moment, so an injected command could land inside a relayed
frame. Here relayed and injected frames both go through one queue of whole
frames with a single writer task, so they can never interleave.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Protocol

_LOGGER = logging.getLogger(__name__)

DEFAULT_QUEUE_LIMIT = 1000   # frames; a peer that does not read is disconnected, not buffered


class FrameWriter(Protocol):
    """The part of ``asyncio.StreamWriter`` the queue uses."""

    def write(self, data: bytes) -> None: ...

    async def drain(self) -> None: ...


class OutboundQueue:
    """Whole frames in, written in order by :meth:`run`."""

    def __init__(self, writer: FrameWriter, name: str, limit: int = DEFAULT_QUEUE_LIMIT) -> None:
        self._writer = writer
        self._name = name
        self._queue: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=limit)
        self._closed = False
        self.sent_frames = 0

    @property
    def closed(self) -> bool:
        return self._closed

    def put(self, frame: bytes) -> bool:
        """Queue one complete frame. False if the queue is closed or full (then it closes)."""
        if self._closed:
            return False
        try:
            self._queue.put_nowait(frame)
        except asyncio.QueueFull:
            _LOGGER.warning("%s: outbound queue full, closing", self._name)
            self.close()
            return False
        return True

    def close(self) -> None:
        """Stop accepting frames; :meth:`run` ends after the frames already queued."""
        if self._closed:
            return
        self._closed = True
        try:
            self._queue.put_nowait(None)
        except asyncio.QueueFull:
            # Make room for the sentinel; the dropped frame would never be written anyway.
            self._queue.get_nowait()
            self._queue.put_nowait(None)

    async def run(self) -> None:
        """Write frames until closed or the writer fails."""
        try:
            while True:
                frame = await self._queue.get()
                if frame is None:
                    return
                self._writer.write(frame)
                await self._writer.drain()
                self.sent_frames += 1
        except (ConnectionError, OSError, RuntimeError) as err:
            _LOGGER.debug("%s: writer ended: %r", self._name, err)
        finally:
            self._closed = True
