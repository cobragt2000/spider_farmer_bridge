"""Capture scheduling: wall-clock alignment, retry back-off, DST transitions."""
from __future__ import annotations

import itertools
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from custom_components.sf.features.timelapse.schedule import (
    daily_at_seconds,
    next_aligned,
    next_capture,
    retry_delay,
)

BERLIN = ZoneInfo("Europe/Berlin")


def test_next_aligned_boundaries():
    """Baseline tests/test_timelapse.py:526 (naive wall-clock input)."""
    d = datetime
    assert next_aligned(d(2026, 1, 1, 13, 52, 10), 300) == d(2026, 1, 1, 13, 55, 0)
    assert next_aligned(d(2026, 1, 1, 14, 12, 0), 900) == d(2026, 1, 1, 14, 15, 0)
    assert next_aligned(d(2026, 1, 1, 14, 15, 0), 900) == d(2026, 1, 1, 14, 30, 0)
    assert next_aligned(d(2026, 1, 1, 14, 1, 0), 3600) == d(2026, 1, 1, 15, 0, 0)
    assert next_aligned(d(2026, 1, 1, 14, 0, 0), 86400) == d(2026, 1, 2, 0, 0, 0)
    off = 14 * 3600
    assert next_aligned(d(2026, 1, 1, 10, 0, 0), 86400, off) == d(2026, 1, 1, 14, 0, 0)
    assert next_aligned(d(2026, 1, 1, 15, 0, 0), 86400, off) == d(2026, 1, 2, 14, 0, 0)


def test_aware_without_dst_change_is_the_wall_clock_grid():
    now = datetime(2026, 7, 1, 13, 52, 10, tzinfo=BERLIN)
    assert next_aligned(now, 300) == datetime(2026, 7, 1, 13, 55, tzinfo=BERLIN)
    assert next_aligned(now, 86400, 14 * 3600) == datetime(2026, 7, 1, 14, 0, tzinfo=BERLIN)


def test_daily_at_seconds():
    assert daily_at_seconds("14:30") == 14 * 3600 + 30 * 60
    assert daily_at_seconds("bogus") == 0
    assert daily_at_seconds("25:00") == 3600


def _walk(start_utc: datetime, interval: int, offset: int = 0, until_h: float = 5.0):
    t, out = start_utc, []
    while t < start_utc + timedelta(hours=until_h):
        n = next_aligned(t.astimezone(BERLIN), interval, offset)
        assert n.astimezone(UTC) > t, "a next capture in the past makes the timer loop"
        out.append(n.astimezone(UTC))
        t = n.astimezone(UTC)
    return out


def test_start_inside_the_fall_back_hour_is_not_in_the_past():
    """Reproduced baseline bug: 02:10 CET (second pass) gave 02:15 CEST, an hour ago.

    The wall times of the second pass were used by the first pass (frame names are wall-clock,
    AUDIT-H6), so the next capture is the first boundary after the repeated hour.
    """
    now = datetime(2026, 10, 25, 1, 10, tzinfo=UTC).astimezone(BERLIN)
    assert now.fold == 1
    nxt = next_aligned(now, 300)
    assert nxt.astimezone(UTC) == datetime(2026, 10, 25, 2, 0, tzinfo=UTC)     # 03:00 CET


@pytest.mark.parametrize("interval", [300, 900, 3600])
def test_fall_back_captures_the_repeated_hour_once(interval):
    times = _walk(datetime(2026, 10, 24, 23, 0, tzinfo=UTC), interval)
    steps = [(b - a).total_seconds() for a, b in itertools.pairwise(times)]
    assert sorted(set(steps)) == [float(interval), float(interval + 3600)]
    assert steps.count(float(interval + 3600)) == 1          # the one skipped second pass
    names = [t.astimezone(BERLIN).strftime("%Y%m%d-%H%M%S") for t in times]
    assert len(names) == len(set(names))


def test_daily_fires_once_on_fall_back_day():
    times = _walk(datetime(2026, 10, 24, 12, 0, tzinfo=UTC), 86400, 2 * 3600 + 1800, 72)
    days = [t.astimezone(BERLIN).date() for t in times]
    assert len(days) == len(set(days))
    assert all(t.astimezone(BERLIN).strftime("%H:%M") == "02:30" for t in times)


def test_spring_forward_skips_missing_hour():
    times = _walk(datetime(2026, 3, 29, 0, 40, tzinfo=UTC), 600, until_h=1)
    local = [t.astimezone(BERLIN).strftime("%H:%M") for t in times]
    assert local[:3] == ["01:50", "03:00", "03:10"]


def test_retry_backoff():
    assert [retry_delay(n, 86400) for n in (1, 2, 3, 4, 5, 6, 7, 9)] == [
        30, 60, 120, 240, 480, 960, 960, 960]
    assert retry_delay(3, 60) == 60
    assert retry_delay(1, 5) == 15


def test_relative_delays_are_added_in_utc():
    """Retry and align-off add real seconds (baseline added wall-clock time across DST)."""
    now = datetime(2026, 10, 25, 1, 10, tzinfo=UTC)          # 02:10 CET, second pass
    nxt = next_capture(now, BERLIN, 300, align=False)
    assert nxt.astimezone(UTC) - now == timedelta(seconds=300)
    nxt = next_capture(now, BERLIN, 86400, align=True, retry=True, fail_count=1)
    assert nxt.astimezone(UTC) - now == timedelta(seconds=30)
