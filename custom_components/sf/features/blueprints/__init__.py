"""The bundled Grow Alerts automation blueprint and its installer.

The blueprint itself is ``custom_components/sf/blueprints/grow_alerts.yaml``, byte-identical to the original code (c85ef64). Entry point for the HA layer, called once per entry setup in an executor::

    notes = await hass.async_add_executor_job(install_bundled_blueprints, integration_dir,
                                              hass.config.config_dir)

Opt-out: put a file named ``grow_alerts.yaml.disabled`` next to the installed blueprint
(``config/blueprints/automation/spider_farmer/``), e.g. by renaming the blueprint.
"""
from __future__ import annotations

from .install import OPT_OUT_SUFFIX, RECORD_NAME, install_bundled_blueprints
from .shipped import SHIPPED, SHIPPED_SHA256

__all__ = ["OPT_OUT_SUFFIX", "RECORD_NAME", "SHIPPED", "SHIPPED_SHA256",
           "install_bundled_blueprints"]
