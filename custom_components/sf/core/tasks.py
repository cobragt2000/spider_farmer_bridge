"""Background tasks owned by an object with an awaitable ``stop``.

The original code created fire-and-forget tasks that could be garbage
collected and survived an unload. Every core task is created through a
:class:`TaskOwner`, which keeps a strong reference until the task ends and cancels the rest on
``stop``.
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Coroutine
from typing import Any

_LOGGER = logging.getLogger(__name__)


class TaskOwner:
    """A set of tasks with one owner."""

    def __init__(self, name: str) -> None:
        self._name = name
        self._tasks: set[asyncio.Task[Any]] = set()
        self._stopped = False

    def __len__(self) -> int:
        return len(self._tasks)

    @property
    def stopped(self) -> bool:
        return self._stopped

    def spawn(self, coro: Coroutine[Any, Any, Any], name: str) -> asyncio.Task[Any] | None:
        """Start ``coro`` as a task owned by this object; None (and the coroutine closed) after stop."""
        if self._stopped:
            coro.close()
            return None
        task = asyncio.get_running_loop().create_task(coro, name=f"{self._name}:{name}")
        self._tasks.add(task)
        task.add_done_callback(self._done)
        return task

    def adopt(self, task: asyncio.Task[Any]) -> None:
        """Own a task someone else created (e.g. ``asyncio.start_server``'s client handler)."""
        if self._stopped:
            task.cancel()
            return
        self._tasks.add(task)
        task.add_done_callback(self._done)

    def _done(self, task: asyncio.Task[Any]) -> None:
        self._tasks.discard(task)
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            _LOGGER.error("task %s failed: %r", task.get_name(), exc, exc_info=exc)

    def cancel(self) -> None:
        """Cancel every task without waiting (for synchronous teardown paths)."""
        for task in list(self._tasks):
            task.cancel()

    async def stop(self) -> None:
        """Cancel every task and wait until all have ended."""
        self._stopped = True
        current = asyncio.current_task()
        tasks = [t for t in self._tasks if t is not current]
        for task in tasks:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
