"""Shared setup for the feature tests (time-lapse, adaptive climate, blueprints).

Pure tests need nothing from here. Tests that use the ``hass`` fixture get a temporary config
directory on HA 2026.11+ (official plugin); the older community plugin has no such override, so
tests that write files point ``hass.config.config_dir`` at ``tmp_path`` themselves.
"""
from __future__ import annotations

import pytest


@pytest.fixture
def hass_config_dir(hass_tmp_config_dir: str) -> str:
    """Official plugin only: a fresh /config per test instead of the shared testing_config."""
    return hass_tmp_config_dir
