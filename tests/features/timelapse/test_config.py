"""Instance settings and the configure merge."""
from __future__ import annotations

import os

from custom_components.sf.const import (
    TL_CAMERA,
    TL_CAPTURE_WINDOW,
    TL_DIR,
    TL_INTERVAL,
    TL_LABEL,
    TL_NAME,
    TL_OVERLAY_FIELDS,
    TL_OVERLAY_FONT,
    TL_OVERLAY_POS,
    slug_timelapse_id,
)
from custom_components.sf.features.timelapse.config import (
    InstanceConfig,
    capture_allowed,
    merge_configure,
)

from ._support import instance


def test_defaults_and_clamps():
    c = InstanceConfig("tent_a", {TL_CAMERA: "camera.a"})
    assert c.root == os.path.join("/media/sf_timelapse", "tent_a")
    assert (c.interval, c.retention_days, c.enabled, c.align, c.daily_at) == (300, 7, False,
                                                                             True, "00:00")
    assert c.overlay_fields == ["temp", "humidity", "vpd", "timestamp"]
    assert c.overlay_grouped and c.overlay_labels and c.overlay_orient == "v"
    assert c.overlay_font == 12.0 and c.overlay_color == "#ffffff"
    assert InstanceConfig("x", {TL_INTERVAL: 1}).interval == 5
    assert InstanceConfig("x", {TL_INTERVAL: "bad"}).interval == 300
    assert InstanceConfig("x", {TL_OVERLAY_FONT: 200}).overlay_font == 96.0
    assert InstanceConfig("x", {TL_OVERLAY_FONT: 1}).overlay_font == 5.0
    assert InstanceConfig("x", {TL_OVERLAY_POS: "bad"}).overlay_pos == {}
    assert InstanceConfig("x", None).name == "x"


def test_default_overlay_fields_are_a_copy():
    c = InstanceConfig("x", {})
    c.overlay_fields.append("co2")
    assert InstanceConfig("x", {}).overlay_fields == ["temp", "humidity", "vpd", "timestamp"]


def test_daily_at_offset_and_align(tmp_path):
    c = InstanceConfig("grow", instance(tmp_path, interval=86400, daily_at="14:30"))
    assert c.align_offset(86400) == 14 * 3600 + 30 * 60
    assert c.align_offset(300) == 0


def test_label_display_name(tmp_path):
    c = InstanceConfig("grow", instance(tmp_path))
    assert c.label == "" and c.name == "grow"
    c2 = InstanceConfig("grow", instance(tmp_path, name="grow", label="Veg Tent"))
    assert c2.label == "Veg Tent" and c2.name == "grow"


def test_slug_timelapse_id():
    assert slug_timelapse_id("camera.veg_tent_cam") == "veg_tent_cam"
    assert slug_timelapse_id("Tent A") == "tent_a"
    assert slug_timelapse_id("  Clone/Dome!! ") == "clone_dome"
    assert slug_timelapse_id("") == "timelapse"


def test_capture_window_default_and_normalize():
    assert InstanceConfig("x", {}).capture_window == "all"
    assert InstanceConfig("x", {TL_CAPTURE_WINDOW: "DAY"}).capture_window == "day"
    assert InstanceConfig("x", {TL_CAPTURE_WINDOW: "Night"}).capture_window == "night"
    assert InstanceConfig("x", {TL_CAPTURE_WINDOW: "weird"}).capture_window == "all"


def test_capture_allowed_fails_open():
    # all: always capture, whatever the day/night state.
    assert all(capture_allowed("all", s) for s in (True, False, None))
    # day: only in the light; night: only in the dark; unknown state always captures (fail-open).
    assert capture_allowed("day", True) and not capture_allowed("day", False)
    assert capture_allowed("night", False) and not capture_allowed("night", True)
    assert capture_allowed("day", None) and capture_allowed("night", None)


def test_merge_configure_fields():
    out = merge_configure({}, "tent", {"camera": "camera.t", "interval": "60", "enabled": 1,
                                       "overlay_fields": ("temp",), "overlay_pos": None,
                                       "label": None, "overlay_font": "14",
                                       "capture_window": "night"}, "/media/x")
    assert out[TL_NAME] == "tent" and out[TL_CAMERA] == "camera.t" and out[TL_DIR] == "/media/x"
    assert out[TL_INTERVAL] == 60 and out["enabled"] is True
    assert out[TL_OVERLAY_FIELDS] == ["temp"] and out[TL_OVERLAY_POS] == {}
    assert out[TL_LABEL] == "" and out[TL_OVERLAY_FONT] == 14.0
    assert out[TL_CAPTURE_WINDOW] == "night"


def test_merge_configure_keeps_unmentioned_keys():
    base = {TL_NAME: "Tent", TL_DIR: "/media/a", TL_INTERVAL: 300, "label": "x"}
    out = merge_configure(base, "tent", {"retention": 3}, None)
    assert out == {**base, "retention": 3}
    assert merge_configure(base, "tent", {"name": ""}, None)[TL_NAME] == "Tent"
