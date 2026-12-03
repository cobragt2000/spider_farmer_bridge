"""Audit (core tests): checks that existing tests can actually fail.

Regression test for AUDIT-C13 (audit/1-core.md): the invariant-04 behaviour test
(``tests/core/test_transport.py::test_local_mode_stops_on_a_socket_that_died_with_etimedout``)
used ``contextlib.suppress(OSError)`` around ``asyncio.wait_for``, which also swallowed the
deadline's ``TimeoutError`` (an OSError), so a local loop that never ends passed. It now uses
``ends_within``; this test shows that harness fails for such a loop and passes for one that ends.
"""
from __future__ import annotations

import asyncio

import pytest

from tests.core.test_transport import ends_within


async def test_invariant_04_harness_detects_a_local_loop_that_never_ends() -> None:
    async def spins_forever() -> None:        # what the invariant forbids
        while True:  # noqa: ASYNC110 - deliberately never ends
            await asyncio.sleep(0)

    async def dies_with_etimedout() -> None:  # what the invariant requires
        raise TimeoutError(60, "Operation timed out")

    assert issubclass(TimeoutError, OSError)
    with pytest.raises(AssertionError, match="still running"):
        await ends_within(spins_forever(), 0.2)
    await ends_within(dies_with_etimedout(), 0.2)
