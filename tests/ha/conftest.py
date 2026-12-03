"""HA-level tests of the rewrite (pytest-homeassistant)."""
from __future__ import annotations

import pytest


@pytest.fixture
def hass_config_dir(hass_tmp_config_dir):
    """The integration writes under /config/sf; one temporary config dir per test."""
    return hass_tmp_config_dir


@pytest.fixture(autouse=True)
def _enable(enable_custom_integrations, socket_enabled):
    """Load custom_components.sf; the integration binds a real TCP listener."""
    return
