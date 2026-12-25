"""Settings notice (a Repairs issue) for a Spider Farmer sign-in that no longer works.

The account is optional and local control goes on without it, so nothing else would tell the user
that firmware checks and the account's planting templates have stopped.
"""
from __future__ import annotations

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir

from ..const import DOMAIN

ISSUE_ID = "cloud_signin"
# Home Assistant's own link form: the notice's button opens the integration's page.
OPTIONS_PAGE = f"homeassistant://config/integrations/integration/{DOMAIN}"


@callback
def show(hass: HomeAssistant) -> None:
    ir.async_create_issue(
        hass, DOMAIN, ISSUE_ID, is_fixable=False, severity=ir.IssueSeverity.WARNING,
        learn_more_url=OPTIONS_PAGE, translation_key=ISSUE_ID)


@callback
def clear(hass: HomeAssistant) -> None:
    ir.async_delete_issue(hass, DOMAIN, ISSUE_ID)
