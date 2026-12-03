"""The time-lapse frontend API: websocket ``sf/timelapse/*`` and the frame view.

Contract of original timelapse_http.py (paths, names, parameters, authentication). The work is
done by the time-lapse feature (``features.TimelapseFeature``); without it the commands answer
empty results and the view answers 404.
"""
# HA 2026.11 types websocket schemas as probatio markers; the voluptuous ones work the same.
# mypy: disable-error-code="dict-item"
from __future__ import annotations

from typing import Any

import voluptuous as vol
from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant, callback

from ..const import DOMAIN
from ..variant import (
    TIMELAPSE_VIEW_NAME,
    TIMELAPSE_VIEW_URL,
    WS_TIMELAPSE_EXPORT_URL,
    WS_TIMELAPSE_FRAMES,
    WS_TIMELAPSE_LIST,
    WS_TIMELAPSE_SESSIONS,
)
from .services import loaded_runtime

_FLAG = f"{DOMAIN}_timelapse_api_registered"


def _feature(hass: HomeAssistant) -> Any:
    rt = loaded_runtime(hass)
    return rt.features.timelapse if rt is not None else None


class SfTimelapseFrameView(HomeAssistantView):
    """One captured frame; authenticated (session or signed URL)."""

    url = TIMELAPSE_VIEW_URL
    name = TIMELAPSE_VIEW_NAME
    requires_auth = True

    async def get(self, request: web.Request, entry_id: str, tl_id: str, session: str,
                  name: str) -> web.StreamResponse:
        hass: HomeAssistant = request.app["hass"]
        feature = _feature(hass)
        path = await feature.async_frame_file(entry_id, tl_id, session, name) if feature else None
        if not path:
            return web.Response(status=404)
        # original: frames and exports are immutable, let the browser cache them
        return web.FileResponse(path, headers={"Cache-Control": "max-age=3600"})


@websocket_api.websocket_command({vol.Required("type"): WS_TIMELAPSE_LIST})
@callback
def ws_list(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    feature = _feature(hass)
    connection.send_result(msg["id"], feature.ws_list() if feature else {"instances": []})


@websocket_api.websocket_command({vol.Required("type"): WS_TIMELAPSE_SESSIONS,
                                  vol.Optional("tl_id"): str})
@websocket_api.async_response
async def ws_sessions(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    feature = _feature(hass)
    result = await feature.async_ws_sessions(msg.get("tl_id")) if feature else {"sessions": []}
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): WS_TIMELAPSE_FRAMES,
                                  vol.Optional("tl_id"): str, vol.Optional("session"): str})
@websocket_api.async_response
async def ws_frames(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    feature = _feature(hass)
    result = (await feature.async_ws_frames(msg.get("tl_id"), msg.get("session"))
              if feature else {"frames": []})
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): WS_TIMELAPSE_EXPORT_URL,
                                  vol.Optional("tl_id"): str, vol.Optional("session"): str,
                                  vol.Optional("name"): str})
@websocket_api.async_response
async def ws_export_url(hass: HomeAssistant, connection: Any, msg: dict[str, Any]) -> None:
    feature = _feature(hass)
    result = (await feature.async_ws_export_url(msg.get("tl_id"), msg.get("session"),
                                                msg.get("name")) if feature else {"url": None})
    connection.send_result(msg["id"], result)


@callback
def async_register(hass: HomeAssistant) -> None:
    """Once per HA process."""
    if hass.data.get(_FLAG) or getattr(hass, "http", None) is None:
        return
    hass.data[_FLAG] = True
    hass.http.register_view(SfTimelapseFrameView())
    for cmd in (ws_list, ws_sessions, ws_frames, ws_export_url):
        websocket_api.async_register_command(hass, cmd)
