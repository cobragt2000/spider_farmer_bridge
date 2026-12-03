"""AUDIT (time-lapse): retention and DST naming. Pure filesystem / schedule tests."""
from __future__ import annotations

import os
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from custom_components.sf.features.timelapse import files
from custom_components.sf.features.timelapse.schedule import next_capture

SESSION = "20260301-080000"          # a finished grow, frames long gone


def _touch(path: Path, data: bytes = b"x", age_days: float = 0) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    if age_days:
        t = time.time() - age_days * 86400
        os.utime(path, (t, t))


def test_retention_keeps_exported_videos(tmp_path: Path) -> None:
    """AUDIT-H5: retention ('Keep frames for (days)') never deletes exported videos."""
    # What a baseline install looks like after a few months: the frames were swept, the export
    # the user made to keep the grow (and the sidecar) kept the session folder alive.
    _touch(tmp_path / SESSION / "grow_1.mp4", age_days=60)
    _touch(tmp_path / SESSION / files.ENV_FILE, b'{"stamp": "20260301-080000"}\n', age_days=60)
    _touch(tmp_path / "20261115-080000" / "20261121-080000.jpg")       # the running lapse
    files.sweep_retention(str(tmp_path), 7, time.time())                  # first tick after update
    assert (tmp_path / SESSION / "grow_1.mp4").exists()


def test_fall_back_hour_frames_get_distinct_names() -> None:
    """AUDIT-H6: frames are named by local wall time, so the repeated hour is captured once."""
    tz = ZoneInfo("Europe/Berlin")
    now = datetime(2026, 10, 24, 23, 55, tzinfo=UTC)        # 01:55 CEST, before the change
    stamps: list[str] = []
    for _ in range(18):                                     # 10-minute lapse over ~3 h
        when = next_capture(now, tz, 600, align=True)
        stamps.append(when.astimezone(tz).strftime(files.SESSION_FMT))   # controller: dt_util.now()
        now = when.astimezone(UTC) + timedelta(seconds=1)
    dupes = sorted({s for s in stamps if stamps.count(s) > 1})
    assert not dupes, f"frame names reused: {dupes}"
