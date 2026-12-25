"""Give a controller its Wi-Fi over Bluetooth, the way the vendor's app does.

``setDevTimezone``, then ``setWifi``, then ``getSysSta`` until the device says it has joined. The
Wi-Fi name and password go to the device only: they are never logged or kept.
"""
from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from ..protocol import envelope
from . import codec

ANSWER_TIMEOUT = 12.0
POLL_EVERY = 3.0
JOIN_TIMEOUT = 60.0

SSID_MAX = 32              # bytes (802.11)
PASSWORD_MIN, PASSWORD_MAX = 8, 63


class SetupError(Exception):
    """``reason``: no_answer, rejected or not_joined."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def valid_ssid(ssid: str) -> bool:
    return 0 < len(ssid.encode()) <= SSID_MAX


def valid_password(password: str) -> bool:
    """Empty is an open network."""
    return not password or PASSWORD_MIN <= len(password.encode()) <= PASSWORD_MAX


class Conversation:
    """Questions and answers with one device, without the hub."""

    def __init__(self, mac: str, product: int, write: Callable[[bytes], Awaitable[Any]]) -> None:
        self._pid = mac.upper()
        self._product = product
        self._write = write
        self._decoder = codec.Decoder(product)
        self._waiting: dict[str, asyncio.Future[dict[str, Any]]] = {}
        self._uid = ""
        self._last_id = 0

    def received(self, data: bytes) -> None:
        for raw in self._decoder.feed(data):
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(message, dict):
                continue
            self._uid = str(message.get("uid") or self._uid)
            waiting = self._waiting.get(str(message.get("method")))
            if waiting is not None and not waiting.done():
                waiting.set_result(message)

    async def ask(self, method: str, params: Mapping[str, Any] | None = None,
                  timeout: float = ANSWER_TIMEOUT) -> dict[str, Any]:  # noqa: ASYNC109
        """The answer to one request. TimeoutError without one."""
        self._last_id = max(self._last_id + 1, int(time.time() * 1000))
        request = envelope.build_request(method, self._pid, self._uid, str(self._last_id), params)
        answer: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
        self._waiting[method] = answer
        try:
            async with asyncio.timeout(timeout):
                payload = json.dumps(request, separators=(",", ":"), ensure_ascii=False).encode()
                for frame in codec.encode(self._product, payload):
                    await self._write(frame)
                return await answer
        finally:
            self._waiting.pop(method, None)


def _wifi(answer: Mapping[str, Any]) -> tuple[bool, float | None]:
    """(on Wi-Fi, seconds since its server connection was made) of a ``getSysSta`` answer."""
    data = answer.get("data")
    data = data if isinstance(data, dict) else {}
    # 1.x and 3.x nest the blocks under "sys" (seen on 3.23) or put them next to it.
    inner = data.get("sys")
    blocks = {**data, **(inner if isinstance(inner, dict) else {})}
    wifi, mqtt = blocks.get("wifi"), blocks.get("mqtt")
    joined = isinstance(wifi, dict) and bool(wifi.get("isConnect"))
    since = mqtt.get("connectTime") if isinstance(mqtt, dict) and mqtt.get("isConnect") else None
    return joined, float(since) if isinstance(since, (int, float)) else None


async def join_wifi(talk: Conversation, ssid: str, password: str,
                    timezone: Mapping[str, Any]) -> None:
    """Returns once the device says it is on the new Wi-Fi."""
    try:
        was_joined, before = _wifi(await talk.ask("getSysSta"))
        await talk.ask("setDevTimezone", timezone)
    except TimeoutError as err:
        raise SetupError("no_answer") from err
    try:
        answer = await talk.ask("setWifi", {"ssid": ssid, "pass": password})
    except TimeoutError:
        answer = {}                    # busy changing networks: its state tells
    if answer.get("code", 200) != 200:
        raise SetupError("rejected")
    left_old = not was_joined
    try:
        async with asyncio.timeout(JOIN_TIMEOUT):
            while True:
                await asyncio.sleep(POLL_EVERY)
                try:
                    joined, since = _wifi(await talk.ask("getSysSta"))
                except TimeoutError:
                    continue
                # A device that was on another network reports that one until it lets go of it.
                left_old = left_old or not joined or (
                    since is not None and before is not None and since < before)
                if joined and left_old:
                    return
    except TimeoutError as err:
        raise SetupError("not_joined") from err
