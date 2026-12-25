"""Serving and registering the bundled Lovelace cards (original frontend.py).

``/sf_bridge_frontend`` serves ``custom_components/sf/cards/`` (the card bundle and three.js). The
bundle is registered as a Lovelace module resource and as an extra JS URL, both with
``?v=<manifest version>``; a stale ``ppfd-3d-card.js`` from old installs is purged. The static route
is registered once per HA process from ``async_setup``. The cards of a page that is still open look
for the extra JS URL of the new version before they reload it (card-src/src/stay-current.ts).
"""
from __future__ import annotations

import logging
import os
from typing import Any

from homeassistant.components import frontend
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant

from ..const import DOMAIN
from ..variant import FRONTEND_URL

_LOGGER = logging.getLogger(__name__)

URL_BASE = FRONTEND_URL                 # /sf_bridge_frontend (a variant has its own)
BUNDLE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "cards")
CARD_FILES = ("spider-farmer-card.js",)
LEGACY_CARD_FILES = ("ppfd-3d-card.js",)
_STATIC_FLAG = f"{DOMAIN}_card_static_registered"
_EXTRA_MODULE_KEY = "frontend_extra_module_url"


def card_url(filename: str, version: str) -> str:
    return f"{URL_BASE}/{filename}?v={version}"


async def async_register_static(hass: HomeAssistant, bundle_dir: str = BUNDLE_DIR) -> bool:
    """Serve the cards directory once per HA process; a failure is not cached."""
    if hass.data.get(_STATIC_FLAG):
        return True
    http = getattr(hass, "http", None)
    if http is None:
        return False
    try:
        await http.async_register_static_paths([StaticPathConfig(URL_BASE, bundle_dir, False)])
    except RuntimeError as exc:
        if "already registered" not in str(exc).lower():
            _LOGGER.warning("Serving Spider Farmer cards failed: %s", exc)
            return False
    except Exception as exc:
        _LOGGER.warning("Serving Spider Farmer cards failed: %s", exc)
        return False
    hass.data[_STATIC_FLAG] = True
    return True


def _resources(hass: HomeAssistant) -> Any:
    data = hass.data.get("lovelace")
    if data is None:
        return None
    res = getattr(data, "resources", None)
    if res is None and isinstance(data, dict):
        res = data.get("resources")
    return res


async def _sync_resources(hass: HomeAssistant, urls: list[str], purge: set[str]) -> None:
    """Add/refresh the module resources, remove legacy ones (storage-mode dashboards)."""
    res = _resources(hass)
    if res is None:
        return
    try:
        if hasattr(res, "loaded") and not res.loaded:
            await res.async_load()
            res.loaded = True
        items = list(res.async_items())
    except Exception as exc:
        _LOGGER.debug("Lovelace resources unavailable (YAML mode?): %s", exc)
        return
    for item in items:
        if str(item.get("url", "")).split("?")[0] in purge:
            try:
                await res.async_delete_item(item["id"])
            except Exception as exc:
                _LOGGER.debug("Lovelace resource remove skipped: %s", exc)
    for url in urls:
        base = url.split("?")[0]
        found = next((i for i in items if str(i.get("url", "")).split("?")[0] == base), None)
        try:
            if found is None:
                await res.async_create_item({"res_type": "module", "url": url})
            elif found.get("url") != url:
                await res.async_update_item(found["id"], {"url": url})
        except Exception as exc:
            _LOGGER.debug("Lovelace resource add skipped for %s: %s", url, exc)


async def async_register_card(hass: HomeAssistant, version: str,
                              bundle_dir: str = BUNDLE_DIR) -> None:
    """Register the bundle; idempotent and best effort."""
    files = await hass.async_add_executor_job(
        lambda: [f for f in CARD_FILES if os.path.isfile(os.path.join(bundle_dir, f))])
    if not files:
        _LOGGER.warning("No Spider Farmer card bundle found in %s", bundle_dir)
        return
    if getattr(hass, "http", None) is None:
        _LOGGER.debug("http is not set up; the cards are not served")
        return
    if not await async_register_static(hass, bundle_dir):
        _LOGGER.error("Spider Farmer cards not installed: %s could not be served", URL_BASE)
        return
    urls = [card_url(f, version) for f in files]
    legacy = {f"{URL_BASE}/{f}" for f in LEGACY_CARD_FILES}
    await _sync_resources(hass, urls, legacy)
    bases = {f"{URL_BASE}/{f}" for f in files}
    mgr = hass.data.get(_EXTRA_MODULE_KEY)
    if mgr is not None:
        for existing in list(getattr(mgr, "urls", ()) or ()):
            base = existing.split("?")[0]
            if base in legacy or (base in bases and existing not in urls):
                try:
                    mgr.remove(existing)
                except Exception as exc:  # pragma: no cover
                    _LOGGER.debug("Stale card url purge skipped for %s: %s", existing, exc)
    try:
        for url in urls:
            frontend.add_extra_js_url(hass, url)
    except KeyError:
        _LOGGER.debug("Frontend extra-module registry not ready")
