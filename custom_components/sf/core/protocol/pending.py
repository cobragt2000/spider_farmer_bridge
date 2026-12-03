"""Pending-request table and response ``code`` evaluation.

The original code matched nothing and never looked at ``code``. The device echoes
``msgId`` (capture 2026-11-20), so this table correlates by ``msgId``; an answer that carries an
unknown one belongs to someone else (the app via the cloud) and matches nothing (audit C9). Only an
answer without any ``msgId`` falls back to first-in-first-out per method and keyPath tail. Requests
that never get an answer expire silently: no answer is not an error (the device does not answer
every read).
"""
from __future__ import annotations

from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from .envelope import Message, response_key

SUCCESS_CODES = frozenset({200, "200", 0, "0"})   # 200 "ok" seen in every captured report
DEFAULT_EXPIRY_SEC = 30.0


def is_failure(code: Any) -> bool:
    """True for a present, non-success ``code``. A missing code is not a failure."""
    if code is None:
        return False
    try:
        return code not in SUCCESS_CODES
    except TypeError:
        return True


@dataclass(frozen=True, slots=True)
class PendingRequest:
    msg_id: str
    method: str
    key: str
    key_path: tuple[str, ...] | None
    sent_at: float
    gen: int = 0          # the device store's write generation when the request was sent


class PendingTable:
    """Requests we sent and may get a response for."""

    def __init__(self, clock: Callable[[], float], expiry: float = DEFAULT_EXPIRY_SEC) -> None:
        self._clock = clock
        self._expiry = expiry
        self._by_id: dict[str, PendingRequest] = {}
        self._fifo: dict[str, deque[PendingRequest]] = {}

    def __len__(self) -> int:
        self._expire()
        return len(self._by_id)

    def add(self, request: dict[str, Any], gen: int = 0) -> PendingRequest:
        params = request.get("params") if isinstance(request.get("params"), dict) else {}
        kp = params.get("keyPath") if params else None
        entry = PendingRequest(
            msg_id=str(request["msgId"]), method=str(request["method"]),
            key=response_key(str(request["method"]), params or {}),
            key_path=tuple(str(x) for x in kp) if isinstance(kp, list | tuple) else None,
            sent_at=self._clock(), gen=gen)
        self._by_id[entry.msg_id] = entry
        self._fifo.setdefault(entry.key, deque()).append(entry)
        return entry

    def match(self, message: Message) -> PendingRequest | None:
        """Remove and return the request ``message`` answers, if any."""
        self._expire()
        if message.msg_id:
            entry = self._by_id.pop(message.msg_id, None)
            if entry is None:
                return None              # someone else's request (or one of ours that expired)
            queue = self._fifo.get(entry.key)
            if queue and entry in queue:
                queue.remove(entry)
            return entry
        if message.method is None:
            return None
        for key in self._candidate_keys(message):
            queue = self._fifo.get(key)
            if queue:
                entry = queue.popleft()
                self._by_id.pop(entry.msg_id, None)
                return entry
        return None

    @staticmethod
    def _candidate_keys(message: Message) -> list[str]:
        if message.key_path:
            return [f"{message.method}:{message.key_path[-1]}"]
        data = message.data if isinstance(message.data, dict) else {}
        keys = [f"{message.method}:{k}" for k in data]
        keys.append(f"{message.method}:")
        return keys

    def _expire(self) -> None:
        cutoff = self._clock() - self._expiry
        for key, queue in list(self._fifo.items()):
            while queue and queue[0].sent_at < cutoff:
                old = queue.popleft()
                self._by_id.pop(old.msg_id, None)
            if not queue:
                del self._fifo[key]
