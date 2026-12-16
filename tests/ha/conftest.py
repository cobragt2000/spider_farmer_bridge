"""HA-level tests of this build (pytest-homeassistant)."""
from __future__ import annotations

from unittest.mock import MagicMock

import pytest

from custom_components.sf import config_flow as _config_flow
from custom_components.sf.ha import cloud as _cloud
from custom_components.sf.ha import services as _services


@pytest.fixture
def hass_config_dir(hass_tmp_config_dir):
    """The integration writes under /config/sf; one temporary config dir per test."""
    return hass_tmp_config_dir


@pytest.fixture(autouse=True)
def _stub_clientsession(monkeypatch):
    """Our cloud code builds a SpiderFarmerApi from async_get_clientsession(hass).
    In tests that API is always faked, but creating a real aiohttp session spins up an
    aiodns/pycares resolver whose daemon thread older-core test cleanup rejects. Stub the
    session factory in our modules so no real resolver is ever created."""
    stub = MagicMock()
    for mod in (_config_flow, _cloud, _services):
        if hasattr(mod, "async_get_clientsession"):
            monkeypatch.setattr(mod, "async_get_clientsession", lambda *a, **k: stub)
    return


@pytest.fixture(autouse=True)
def _enable(enable_custom_integrations, socket_enabled):
    """Load custom_components.sf; the integration binds a real TCP listener."""
    return
