"""Blueprint tests write into /config/blueprints: give every test its own config folder.

The official plugin (HA 2026.11+) already uses a temporary folder (tests/features/conftest.py);
the community plugin on older cores shares one testing_config folder between tests.
"""
from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _own_config_dir(request, tmp_path):
    if "hass" in request.fixturenames:
        hass = request.getfixturevalue("hass")
        hass.config.config_dir = str(tmp_path / "config")
    yield
