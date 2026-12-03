"""The time-lapse frame view keeps the baseline's response headers (timelapse_http.py:75)."""
from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import patch

from custom_components.sf.ha import timelapse_api


class _Feature:
    def __init__(self, path):
        self.path = path

    async def async_frame_file(self, entry_id, tl_id, session, name):
        return self.path


async def test_frame_response_is_cacheable(tmp_path):
    frame = tmp_path / "20260101-120000.jpg"
    frame.write_bytes(b"\xff\xd8\xff")
    request = SimpleNamespace(app={"hass": object()})
    with patch.object(timelapse_api, "_feature", return_value=_Feature(str(frame))):
        resp = await timelapse_api.SfTimelapseFrameView().get(
            request, "entry1", "grow", "20260101-120000", frame.name)
    assert resp.headers["Cache-Control"] == "max-age=3600"


async def test_unknown_frame_is_404():
    request = SimpleNamespace(app={"hass": object()})
    with patch.object(timelapse_api, "_feature", return_value=_Feature(None)):
        resp = await timelapse_api.SfTimelapseFrameView().get(request, "e", "t", "s", "x.jpg")
    assert resp.status == 404
