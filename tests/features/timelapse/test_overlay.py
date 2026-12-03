"""Overlay text layout and the Pillow burn (original tests/test_timelapse.py, Phase 3)."""
from __future__ import annotations

import os
from io import BytesIO

from PIL import Image, ImageDraw

from custom_components.sf.features.timelapse import overlay as ov

from ._support import jpeg

STAMP = "20260101-121314"


def test_overlay_items_grouped_vs_independent():
    readings = {"temp": "72°F", "humidity": "55%", "vpd": "1.2kPa"}
    fields = ["temp", "vpd", "timestamp"]
    grp = ov.overlay_items(readings, STAMP, fields, True, {"group": [10, 20]})
    assert len(grp) == 1 and grp[0]["x"] == 10 and grp[0]["y"] == 20
    lines = grp[0]["text"].split("\n")
    assert lines[0].startswith("Temp 72") and lines[1].startswith("VPD 1.2")
    assert lines[2] == "2026-01-01 12:13:14"
    horiz = ov.overlay_items(readings, STAMP, fields, True, {}, orient="h")
    assert len(horiz) == 1 and "\n" not in horiz[0]["text"]
    assert "Temp 72" in horiz[0]["text"] and "VPD 1.2" in horiz[0]["text"]
    ind = ov.overlay_items(readings, STAMP, fields, False, {"temp": [5, 5], "vpd": [50, 80]})
    assert len(ind) == 3
    bykey = {i["text"].split()[0]: (i["x"], i["y"]) for i in ind}
    assert bykey["Temp"] == (5, 5) and bykey["VPD"] == (50, 80)


def test_overlay_items_default_stack_on_image():
    readings = {"temp": "72°F", "humidity": "55%", "vpd": "1.2kPa", "co2": "600ppm",
                "ppfd": "500µmol", "day": "2"}
    fields = ["temp", "humidity", "vpd", "co2", "ppfd", "timestamp", "day"]
    items = ov.overlay_items(readings, "20260101-120000", fields, False, {})
    assert [it["y"] for it in items] == [4, 16, 28, 40, 52, 64, 76]
    assert all(0 <= it["y"] <= 88 and it["x"] == 2 for it in items)


def test_overlay_items_empty_without_values():
    assert ov.overlay_items({}, STAMP, ["temp"], True, {}) == []
    assert ov.overlay_items({"temp": ""}, STAMP, None, True, {}) == []


def test_day_number_and_overlay():
    assert ov.day_number("20260101-100000", "20260101-120000") == 1
    assert ov.day_number("20260101-100000", "20260105-090000") == 5
    assert ov.day_number("bad", "worse") is None
    assert ov.day_number(None, "20260105-090000") is None
    assert ov.overlay_items({"day": "5"}, "20260105-090000", ["day"], True, {})[0]["text"] == "Day 5"


def test_overlay_items_labels_off():
    readings = {"temp": "72°F", "vpd": "1.2kPa"}
    on = ov.overlay_items(readings, "20260101-120000", ["temp", "vpd"], True, {}, labels=True)
    assert "Temp 72°F" in on[0]["text"] and "VPD 1.2kPa" in on[0]["text"]
    off = ov.overlay_items(readings, "20260101-120000", ["temp", "vpd"], True, {}, labels=False)
    assert "72°F" in off[0]["text"] and "Temp" not in off[0]["text"]


def test_overlay_labels_follow_language():
    items = ov.overlay_items({"humidity": "55%", "day": "3"}, STAMP, ["humidity", "day"], True,
                             {}, lang="de-DE")
    assert items[0]["text"] == "rF 55%\nTag 3"
    assert ov.overlay_label("temp", "de") == "Temp"


def test_format_reading_drops_ppfd_area():
    assert ov.format_reading("586", "µmol/m²/s") == "586µmol"
    assert ov.format_reading("586", "µmol/m2/s") == "586µmol"
    assert ov.format_reading("72.5", "°F") == "72.5°F"


def test_hex_rgb_parsing():
    assert ov.hex_rgb("#ff0000") == (255, 0, 0)
    assert ov.hex_rgb("00ff00") == (0, 255, 0)
    assert ov.hex_rgb("#09f") == (0, 153, 255)
    assert ov.hex_rgb("bogus") == (255, 255, 255)


def test_font_safe_sanitizes_only_without_unicode_font():
    assert ov.font_safe("586µmol 80.6°F m²", True) == "586µmol 80.6°F m²"
    assert ov.font_safe("586µmol", False) == "586umol"
    assert ov.font_safe("80.6°F", False) == "80.6F"
    assert ov.font_safe("m²", False) == "m2"
    assert ov.font_safe("585μmol", False) == "585umol"


def test_bundled_font_present_and_used():
    assert os.path.isfile(ov.BUNDLED_FONT)
    font, uni_ok = ov.overlay_font(24)
    assert uni_ok is True
    assert font.getmask("µ").getbbox() is not None


def test_burn_items_colored_positions():
    src = jpeg()
    items = [{"text": "Temp 72°F", "x": 5, "y": 5},
             {"text": "RH 55%\n2026-01-01 00:00:00", "x": 60, "y": 80}]
    out = ov.burn_items(src, items, "#ff8800")
    assert out != src
    Image.open(BytesIO(out)).verify()


def test_burn_items_font_px_keeps_size():
    src = jpeg(640, 360, (0, 0, 0))
    for px in (12.0, 24.0, "bad"):
        out = ov.burn_items(src, [{"text": "Temp 72F", "x": 2.0, "y": 50.0}], "#ffffff", px)
        assert Image.open(BytesIO(out)).size == (640, 360)


def test_burn_items_invalid_input_returns_original():
    assert ov.burn_items(b"not-an-image", [{"text": "x"}]) == b"not-an-image"


def test_burn_items_stacked_labels_do_not_overlap(monkeypatch):
    src = jpeg(1280, 720, (30, 60, 30))
    rects = []
    orig = ImageDraw.ImageDraw.rectangle

    def spy(self, xy, *a, **k):
        rects.append(tuple(xy))
        return orig(self, xy, *a, **k)

    monkeypatch.setattr(ImageDraw.ImageDraw, "rectangle", spy)
    items = [{"text": "Temp 78.6F", "x": 0, "y": 76}, {"text": "RH 68%", "x": 0, "y": 84},
             {"text": "VPD 1.07kPa", "x": 0, "y": 92}, {"text": "CO2 579ppm", "x": 100, "y": 84},
             {"text": "PPFD 610umol", "x": 100, "y": 92}]
    out = ov.burn_items(src, items, "#ffffff", font_px=11.0)
    assert out != src and len(rects) == 5
    for i, a in enumerate(rects):
        for b in rects[i + 1:]:
            assert not (min(a[2], b[2]) - max(a[0], b[0]) > 0
                        and min(a[3], b[3]) - max(a[1], b[1]) > 0), (a, b)
    assert all(r[1] >= 0 and r[3] <= 720 and r[0] >= 0 and r[2] <= 1280 for r in rects)
