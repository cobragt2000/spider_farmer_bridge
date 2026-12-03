"""The time-lapse overlay: which text goes where, and burning it into a JPEG with Pillow.

Pure (no Home Assistant import); kept byte-for-byte equivalent to original so
burned frames and the card's live overlay keep matching (differential test against the original code).
The original ``_overlay_lines`` and ``_burn_overlay`` were used by tests only (Low) and
are not ported.
"""
from __future__ import annotations

import os
from collections.abc import Mapping, Sequence
from datetime import datetime
from io import BytesIO
from typing import Any

from PIL import Image, ImageDraw, ImageFont

# Labels burned into frames; the card's live overlay uses the same words.
_OVERLAY_LABELS = {"temp": "Temp", "humidity": "RH", "vpd": "VPD",
                   "co2": "CO2", "ppfd": "PPFD", "day": "Day {n}"}
_OVERLAY_LABELS_I18N = {"de": {"humidity": "rF", "day": "Tag {n}"}}

# Unit glyphs a bare bitmap font may lack, with ASCII stand-ins.
_GLYPH_FALLBACK = {"µ": "u", "μ": "u", "°": "", "²": "2", "³": "3"}
_SYSTEM_FONTS = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/TTF/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
)
# The bundled subset of DejaVu Sans renders µ/°/² the same on every host.
BUNDLED_FONT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
                            "fonts", "sf-overlay.ttf")

# Readings the overlay can show: (reading key, hub field).
READING_FIELDS: tuple[tuple[str, str], ...] = (
    ("temp", "temperature"), ("humidity", "humidity"), ("vpd", "vpd"), ("co2", "co2"),
    ("ppfd", "ppfd"))


def format_reading(state: str, unit: str) -> str:
    """``state`` + ``unit`` without PPFD's "/m²/s" (it burns as a stray glyph, original)."""
    return f"{state}{unit}".replace("/m²/s", "").replace("/m2/s", "")


def overlay_label(field: str, lang: str = "en") -> str:
    lang = (lang or "en").lower()
    table = _OVERLAY_LABELS_I18N.get(lang) or _OVERLAY_LABELS_I18N.get(lang.split("-")[0]) or {}
    return table.get(field) or _OVERLAY_LABELS.get(field, field)


def fmt_stamp(stamp: str) -> str:
    """``YYYYMMDD-HHMMSS`` -> ``YYYY-MM-DD HH:MM:SS``."""
    m = stamp or ""
    if len(m) == 15 and m[8] == "-":
        return f"{m[0:4]}-{m[4:6]}-{m[6:8]} {m[9:11]}:{m[11:13]}:{m[13:15]}"
    return m


def day_number(session: str | None, stamp: str) -> int | None:
    """1-based calendar day of a frame within its session."""
    try:
        s = datetime.strptime(str(session)[:15], "%Y%m%d-%H%M%S")
        t = datetime.strptime(str(stamp)[:15], "%Y%m%d-%H%M%S")
    except ValueError:
        return None
    return (t.date() - s.date()).days + 1


def render_field(field: str, readings: Mapping[str, Any], stamp: str, labels: bool = True,
                 lang: str = "en") -> str | None:
    """On-screen text of one overlay field, or None without a value."""
    if field == "timestamp":
        return fmt_stamp(stamp)
    if field == "day":
        d = readings.get("day")
        return overlay_label("day", lang).format(n=d) if d else None
    r = readings.get(field)
    if not r:
        return None
    return f"{overlay_label(field, lang)} {r}" if labels else f"{r}"


def _is_xy(p: Any) -> bool:
    return isinstance(p, list | tuple) and len(p) == 2


def overlay_items(readings: Mapping[str, Any], stamp: str, fields: Sequence[str] | None,
                  grouped: bool, pos: Any, *, orient: str = "v", labels: bool = True,
                  lang: str = "en") -> list[dict[str, Any]]:
    """Positioned overlay items; mirrors the card's ``_overlayItems``."""
    pos = pos if isinstance(pos, dict) else {}
    rendered: list[tuple[str, str]] = []
    for f in fields or []:
        t = render_field(f, readings, stamp, labels, lang)
        if t:
            rendered.append((f, t))
    if not rendered:
        return []
    if grouped:
        gp = pos.get("group")
        gx, gy = (float(gp[0]), float(gp[1])) if _is_xy(gp) else (2.0, 70.0)
        sep = "   " if str(orient).lower().startswith("h") else "\n"
        return [{"text": sep.join(t for _, t in rendered), "x": gx, "y": gy}]
    items = []
    for i, (f, t) in enumerate(rendered):
        p = pos.get(f)
        x, y = (float(p[0]), float(p[1])) if _is_xy(p) else (2.0, min(4.0 + i * 12.0, 88.0))
        items.append({"text": t, "x": x, "y": y})
    return items


def hex_rgb(c: str) -> tuple[int, int, int]:
    s = str(c or "#ffffff").lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except ValueError:
        return (255, 255, 255)


def overlay_font(size: int) -> tuple[Any, bool]:
    """(font, unicode_ok): bundled font, then a system TTF, then Pillow's default."""
    for path in (BUNDLED_FONT, *_SYSTEM_FONTS):
        try:
            return ImageFont.truetype(path, size), True
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size), False   # Pillow 10+
    except TypeError:                                      # older Pillow
        return ImageFont.load_default(), False


def font_safe(text: str, unicode_ok: bool) -> str:
    """ASCII stand-ins for unit glyphs when only the bitmap font is available."""
    if unicode_ok:
        return text
    return "".join(_GLYPH_FALLBACK.get(ch, ch) for ch in text)


def _measure(draw: Any, items: Sequence[Mapping[str, Any]], *, font: Any, uni_ok: bool,
             fs: int, w: int, h: int) -> list[dict[str, Any]]:
    """First pass of original: box size and anchor of every item."""
    pad = max(6, int(fs * 0.4))
    line_h = fs + max(2, int(fs * 0.3))
    placed = []
    for it in items:
        lines = [font_safe(ln, uni_ok) for ln in str(it.get("text", "")).split("\n")]
        if not any(lines):
            continue
        lws = []
        text_w = 0
        for ln in lines:
            try:
                bb = draw.textbbox((0, 0), ln, font=font)
                lw = bb[2] - bb[0]
            except Exception:  # a font without bbox support
                lw = len(ln) * fs // 2
            lws.append(lw)
            text_w = max(text_w, lw)
        box_w = text_w + pad * 2
        box_h = line_h * len(lines) + pad * 2
        xpct = float(it.get("x", 2.0))
        # An item on the right half anchors its RIGHT edge at x% (match the card).
        right_side = xpct > 50.0
        x0 = int(xpct / 100.0 * w) - box_w if right_side else int(xpct / 100.0 * w)
        y0 = int(float(it.get("y", 70.0)) / 100.0 * h)
        x0 = max(0, min(x0, w - box_w))
        placed.append({"lines": lines, "lws": lws, "x0": x0, "y0": y0,
                       "w": box_w, "h": box_h, "right": right_side})
    return placed


def _deoverlap(placed: list[dict[str, Any]], h: int) -> None:
    """Stack boxes of one column flush and keep the column on the frame."""
    columns: list[list[dict[str, Any]]] = []
    for bx in sorted(placed, key=lambda p: p["y0"]):
        col = next((c for c in columns
                    if any(bx["x0"] < m["x0"] + m["w"] and bx["x0"] + bx["w"] > m["x0"]
                           for m in c)), None)
        if col is None:
            columns.append([bx])
        else:
            col.append(bx)
    for col in columns:
        col.sort(key=lambda p: p["y0"])
        for i in range(1, len(col)):
            floor = col[i - 1]["y0"] + col[i - 1]["h"]
            col[i]["y0"] = max(col[i]["y0"], floor)
        overflow = (col[-1]["y0"] + col[-1]["h"]) - h
        if overflow > 0:
            for bx in col:
                bx["y0"] = max(0, bx["y0"] - overflow)


def burn_items(content: bytes, items: Sequence[Mapping[str, Any]], color: str = "#ffffff",
               font_px: float = 12.0) -> bytes:
    """Draw the items (translucent box + text) onto a JPEG; the input on any failure."""
    try:
        img = Image.open(BytesIO(content)).convert("RGB")
        w, h = img.size
        draw = ImageDraw.Draw(img, "RGBA")
        # font_px is the size on the card (~270 px tall image), scaled to this frame.
        try:
            fpx = max(5.0, min(96.0, float(font_px)))
        except (TypeError, ValueError):
            fpx = 12.0
        fs = max(10, round(fpx * h / 270.0))
        font, uni_ok = overlay_font(fs)
        r, g, b = hex_rgb(color)
        pad = max(6, int(fs * 0.4))
        line_h = fs + max(2, int(fs * 0.3))
        placed = _measure(draw, items, font=font, uni_ok=uni_ok, fs=fs, w=w, h=h)
        _deoverlap(placed, h)
        for bx in placed:
            x0, y0, box_w = bx["x0"], bx["y0"], bx["w"]
            draw.rectangle([x0, y0, x0 + box_w, y0 + bx["h"]], fill=(0, 0, 0, 140))
            y = y0 + pad
            for ln, lw in zip(bx["lines"], bx["lws"], strict=False):
                lx = (x0 + box_w - pad - lw) if bx["right"] else (x0 + pad)
                draw.text((lx, y), ln, font=font, fill=(r, g, b, 255))
                y += line_h
        out = BytesIO()
        img.save(out, format="JPEG", quality=88)
        return out.getvalue()
    except Exception:  # never fail a capture over the overlay
        return content
