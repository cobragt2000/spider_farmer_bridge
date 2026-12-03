"""When the next frame is due. Pure (no Home Assistant import).

Kept from original: captures align to the wall clock counted from local
midnight (5 min -> //…, hourly on the hour, daily at midnight or at ``daily_at``), a moment
exactly on a boundary moves to the next one, and a failed capture retries after 30 s, 60 s, …
capped at the interval (minimum 15 s).

Fixed: the original code did this arithmetic on aware datetimes, which Python treats
as wall-clock arithmetic. Inside the DST fall-back hour a start produced a "next" capture one
hour in the past (Low, reproduced), so the timer fired at once, again and again. Here
the wall-clock boundaries are mapped to real instants, the result is always strictly in the
future, and relative delays are added in UTC. Every wall-clock boundary is used at most once:
frames are named by local wall time (a contract), so the second pass of a repeated fall-back hour
is skipped (the first pass wins), and non-existent spring-forward times are skipped.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

RETRY_BASE_S = 30
RETRY_MIN_S = 15


def daily_at_seconds(daily_at: str) -> int:
    """``"HH:MM"`` -> seconds after midnight; 0 when unparsable."""
    try:
        hh, mm = str(daily_at).split(":")[:2]
        return (int(hh) * 3600 + int(mm) * 60) % 86400
    except ValueError:
        return 0


def _real(wall: datetime, tz: object, fold: int) -> datetime | None:
    """``wall`` (naive) in ``tz`` as an aware datetime; None for a non-existent time."""
    aware = wall.replace(tzinfo=tz, fold=fold)  # type: ignore[arg-type]
    back = aware.astimezone(UTC).astimezone(tz)  # type: ignore[arg-type]
    if back.replace(tzinfo=None) != wall:
        return None                                    # inside a spring-forward gap
    return aware


def next_aligned(now: datetime, interval: int, offset: int = 0) -> datetime:
    """The next boundary strictly after ``now`` (multiples of ``interval`` s from midnight + offset).

    A naive ``now`` is plain wall-clock arithmetic, exactly the original code. An aware ``now`` returns
    an aware datetime in the same zone that is always later than ``now`` as an instant; a wall
    time of the repeated fall-back hour maps to its first pass only, so no boundary (and no frame
    name) occurs twice.
    """
    interval = max(1, int(interval))
    tz = now.tzinfo
    wall = now.replace(tzinfo=None)
    midnight = wall.replace(hour=0, minute=0, second=0, microsecond=0)
    elapsed = (wall - midnight).total_seconds() - offset
    k = int(elapsed // interval) + 1
    if tz is None:
        return midnight + timedelta(seconds=offset + k * interval)
    now_utc = now.astimezone(UTC)
    # First-pass instants are increasing in j, so the first one after ``now`` is the answer. It is
    # k outside a DST change; inside the second pass of a repeated hour the boundaries up to the
    # end of that hour were already used by the first pass and are skipped.
    for j in range(k, k + max(2, (2 * 86400) // interval + 2)):
        cand = _real(midnight + timedelta(seconds=offset + j * interval), tz, 0)
        if cand is not None and cand.astimezone(UTC) > now_utc:
            return cand
    return (now_utc + timedelta(seconds=interval)).astimezone(tz)   # unreachable in practice


def retry_delay(fail_count: int, interval: int) -> float:
    """Back-off after a failed capture: 30, 60, 120 … s, at most the interval, at least 15 s."""
    delay = min(interval, RETRY_BASE_S * (2 ** min(max(fail_count - 1, 0), 5)))
    return float(max(RETRY_MIN_S, delay))


def next_capture(now_utc: datetime, local_tz: object, interval: int, *, align: bool,
                 offset: int = 0, retry: bool = False, fail_count: int = 0) -> datetime:
    """The next capture as an aware datetime in ``local_tz``.

    Relative delays (retry, align off) are added in UTC, so they never jump over or back across
    a DST change.
    """
    if retry:
        return (now_utc + timedelta(seconds=retry_delay(fail_count, interval))).astimezone(
            local_tz)  # type: ignore[arg-type]
    if align:
        return next_aligned(now_utc.astimezone(local_tz), interval, offset)  # type: ignore[arg-type]
    return (now_utc + timedelta(seconds=interval)).astimezone(local_tz)  # type: ignore[arg-type]
