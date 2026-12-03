"""One time-lapse instance's settings, read from ``options["timelapse_instances"][tl_id]``.

Pure. The accessors and their defaults and clamps are original; the merge of
``sf.timelapse_configure`` fields is original (path checks excluded: they
need Home Assistant and run in the feature).
"""
from __future__ import annotations

import os
from collections.abc import Mapping
from typing import Any

from ...const import (
    DEFAULT_TIMELAPSE_CAPTURE_WINDOW,
    DEFAULT_TIMELAPSE_DIR,
    DEFAULT_TIMELAPSE_INTERVAL,
    DEFAULT_TIMELAPSE_OVERLAY_COLOR,
    DEFAULT_TIMELAPSE_OVERLAY_FIELDS,
    DEFAULT_TIMELAPSE_RETENTION,
    TIMELAPSE_CAPTURE_WINDOWS,
    TL_ALIGN,
    TL_CAMERA,
    TL_CAPTURE_WINDOW,
    TL_DAILY_AT,
    TL_DIR,
    TL_ENABLED,
    TL_INTERVAL,
    TL_LABEL,
    TL_NAME,
    TL_OVERLAY,
    TL_OVERLAY_BURN,
    TL_OVERLAY_COLOR,
    TL_OVERLAY_FIELDS,
    TL_OVERLAY_FONT,
    TL_OVERLAY_GROUPED,
    TL_OVERLAY_LABELS,
    TL_OVERLAY_ORIENT,
    TL_OVERLAY_PANEL,
    TL_OVERLAY_POS,
    TL_RETENTION,
)
from .schedule import daily_at_seconds

MIN_INTERVAL_S = 5


class InstanceConfig:
    """Typed view of one instance dict; every value has the original default."""

    def __init__(self, tl_id: str, raw: Mapping[str, Any] | None) -> None:
        self.tl_id = tl_id
        self.raw: Mapping[str, Any] = raw if isinstance(raw, Mapping) else {}

    def _opt(self, key: str, default: Any) -> Any:
        v = self.raw.get(key)
        return default if v is None else v

    @property
    def name(self) -> str:
        return str(self._opt(TL_NAME, "") or self.tl_id)

    @property
    def label(self) -> str:
        return str(self._opt(TL_LABEL, "") or "")

    @property
    def camera(self) -> str:
        return str(self._opt(TL_CAMERA, "") or "")

    @property
    def root(self) -> str:
        d = self._opt(TL_DIR, "")
        # Per-instance default so two cameras never share a folder.
        return str(d) if d else os.path.join(DEFAULT_TIMELAPSE_DIR, self.tl_id)

    @property
    def interval(self) -> int:
        try:
            return max(MIN_INTERVAL_S, int(self._opt(TL_INTERVAL, DEFAULT_TIMELAPSE_INTERVAL)))
        except (TypeError, ValueError):
            return DEFAULT_TIMELAPSE_INTERVAL

    @property
    def retention_days(self) -> int:
        try:
            return max(1, int(self._opt(TL_RETENTION, DEFAULT_TIMELAPSE_RETENTION)))
        except (TypeError, ValueError):
            return DEFAULT_TIMELAPSE_RETENTION

    @property
    def enabled(self) -> bool:
        return bool(self._opt(TL_ENABLED, False))

    @property
    def overlay(self) -> bool:
        return bool(self._opt(TL_OVERLAY, False))

    @property
    def overlay_burn(self) -> bool:
        return bool(self._opt(TL_OVERLAY_BURN, False))

    @property
    def overlay_panel(self) -> str:
        return str(self._opt(TL_OVERLAY_PANEL, "") or "")

    @property
    def overlay_fields(self) -> list[str]:
        v = self._opt(TL_OVERLAY_FIELDS, DEFAULT_TIMELAPSE_OVERLAY_FIELDS)
        # The original code handed out the shared module-level default list; always a copy here.
        return list(v) if isinstance(v, list | tuple) else list(DEFAULT_TIMELAPSE_OVERLAY_FIELDS)

    @property
    def overlay_color(self) -> str:
        return str(self._opt(TL_OVERLAY_COLOR, DEFAULT_TIMELAPSE_OVERLAY_COLOR)
                   or DEFAULT_TIMELAPSE_OVERLAY_COLOR)

    @property
    def overlay_grouped(self) -> bool:
        return bool(self._opt(TL_OVERLAY_GROUPED, True))

    @property
    def overlay_pos(self) -> dict[str, Any]:
        v = self._opt(TL_OVERLAY_POS, {})
        return dict(v) if isinstance(v, dict) else {}

    @property
    def overlay_orient(self) -> str:
        return "h" if str(self._opt(TL_OVERLAY_ORIENT, "v")).lower().startswith("h") else "v"

    @property
    def overlay_labels(self) -> bool:
        return bool(self._opt(TL_OVERLAY_LABELS, True))

    @property
    def overlay_font(self) -> float:
        try:
            return max(5.0, min(96.0, float(self._opt(TL_OVERLAY_FONT, 12.0))))
        except (TypeError, ValueError):
            return 12.0

    @property
    def align(self) -> bool:
        return bool(self._opt(TL_ALIGN, True))

    @property
    def daily_at(self) -> str:
        return str(self._opt(TL_DAILY_AT, "00:00") or "00:00")

    @property
    def capture_window(self) -> str:
        """``all`` (around the clock), ``day`` (lights on) or ``night`` (lights off)."""
        v = str(self._opt(TL_CAPTURE_WINDOW, DEFAULT_TIMELAPSE_CAPTURE_WINDOW)).lower()
        return v if v in TIMELAPSE_CAPTURE_WINDOWS else DEFAULT_TIMELAPSE_CAPTURE_WINDOW

    def align_offset(self, interval: int) -> int:
        """A day-or-longer interval anchors to ``daily_at``; shorter ones to midnight."""
        return daily_at_seconds(self.daily_at) if interval >= 86400 else 0


# configure field -> (option key, converter), in the original order.
_FIELDS: tuple[tuple[str, str, Any], ...] = (
    ("interval", TL_INTERVAL, int), ("retention", TL_RETENTION, int),
    ("enabled", TL_ENABLED, bool), ("overlay", TL_OVERLAY, bool),
    ("overlay_burn", TL_OVERLAY_BURN, bool), ("overlay_panel", TL_OVERLAY_PANEL, str),
    ("overlay_fields", TL_OVERLAY_FIELDS, list), ("overlay_color", TL_OVERLAY_COLOR, str),
    ("overlay_grouped", TL_OVERLAY_GROUPED, bool),
    ("overlay_pos", TL_OVERLAY_POS, lambda v: dict(v or {})),
    ("overlay_orient", TL_OVERLAY_ORIENT, str), ("overlay_labels", TL_OVERLAY_LABELS, bool),
    ("overlay_font", TL_OVERLAY_FONT, float), ("align", TL_ALIGN, bool),
    ("daily_at", TL_DAILY_AT, str), ("capture_window", TL_CAPTURE_WINDOW, str),
)


def capture_allowed(window: str, is_day: bool | None) -> bool:
    """Whether a frame is due now given the day/night capture window.

    ``all`` always captures. ``day`` / ``night`` capture only when the panel's
    daytime flag matches. An unknown flag (no panel set, the device offline, or no
    schedule) captures (fail-open), so a mis-configured window never silently stops a lapse.
    """
    if window == "day":
        return is_day is not False
    if window == "night":
        return is_day is not True
    return True


def merge_configure(inst: Mapping[str, Any], tl_id: str, data: Mapping[str, Any],
                    storage_dir: str | None) -> dict[str, Any]:
    """The instance dict after a ``timelapse_configure`` call (``storage_dir`` already checked)."""
    out = dict(inst)
    if data.get("name"):
        out[TL_NAME] = str(data["name"])
    out.setdefault(TL_NAME, tl_id)
    if "label" in data:                 # present but empty clears it (card falls back)
        out[TL_LABEL] = str(data["label"] or "")
    if "camera" in data:
        out[TL_CAMERA] = data["camera"]
    if storage_dir is not None:
        out[TL_DIR] = storage_dir
    for field, key, conv in _FIELDS:
        if field in data:
            out[key] = conv(data[field])
    return out
