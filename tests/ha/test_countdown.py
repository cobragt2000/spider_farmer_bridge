"""The countdown shown while a Spider Farmer login code is still good."""
from __future__ import annotations

import base64
import re
from unittest.mock import patch
from xml.etree import ElementTree

import pytest
from homeassistant.core import HomeAssistant

from custom_components.sf import config_flow
from custom_components.sf.ha import countdown
from custom_components.sf.sfcloud.exceptions import ApiError, AuthError, CannotConnect, SpiderFarmerError
from custom_components.sf.sfcloud.models import LoginResult

from .kit import setup_entry, unload
from .test_account_flow import _FakeApi


def svg(markdown: str) -> str:
    m = re.fullmatch(r"!\[\d+ s\]\(data:image/svg\+xml;base64,([A-Za-z0-9+/=]+)\)", markdown)
    assert m
    return base64.b64decode(m.group(1)).decode()


@pytest.mark.parametrize("left", [60, 25, 1, 0])
def test_the_image_counts_from_what_is_left_to_zero(left: int) -> None:
    root = ElementTree.fromstring(svg(countdown.countdown_image(left)))  # noqa: S314 - our own
    numbers = [t.text for t in root.iter("{http://www.w3.org/2000/svg}text")]
    assert numbers == [str(n) for n in range(left, -1, -1)]
    style = root.find("{http://www.w3.org/2000/svg}style").text
    assert (f"{left}s steps({left})" in style) is (left > 0)


def test_seconds_left_never_leaves_its_range() -> None:
    with patch.object(countdown.time, "monotonic", return_value=1000.0):
        assert [countdown.seconds_left(t) for t in (None, 1000.0, 980.0, 900.0, 1100.0)] == [
            0, 60, 40, 0, 60]


async def test_a_wrong_code_does_not_restart_the_countdown(hass: HomeAssistant) -> None:
    entry = await setup_entry(hass, allow_control=False)
    options = hass.config_entries.options
    with patch.object(config_flow, "SpiderFarmerApi", _FakeApi):
        flow = await options.async_init(entry.entry_id)
        await options.async_configure(flow["flow_id"], {"next_step_id": "account"})
        await options.async_configure(flow["flow_id"], {"next_step_id": "account_signin"})
        form = await options.async_configure(flow["flow_id"], {"email": "me@example.com"})
        assert form["step_id"] == "account_code"
        assert form["description_placeholders"]["timer"].startswith("![60 s](")
        with patch.object(config_flow, "seconds_left", return_value=35):
            again = await options.async_configure(flow["flow_id"], {"code": " "})
        assert again["errors"] == {"base": "account_code_required"}
        assert again["description_placeholders"]["timer"].startswith("![35 s](")
    options.async_abort(flow["flow_id"])
    await unload(hass, entry)


@pytest.mark.parametrize(("error", "shown"), [
    (AuthError("102", "expired", "/login"), "account_invalid_auth"),
    (ApiError("500", "code error", "/login"), "account_invalid_auth"),
    (CannotConnect("timeout"), "account_cannot_connect"),
])
async def test_a_refused_code_is_told_from_no_connection(
        hass: HomeAssistant, error: SpiderFarmerError, shown: str) -> None:
    class Refusing(_FakeApi):
        async def login(self, email: str, code: str) -> LoginResult:
            raise error

    entry = await setup_entry(hass, allow_control=False)
    options = hass.config_entries.options
    with patch.object(config_flow, "SpiderFarmerApi", Refusing):
        flow = await options.async_init(entry.entry_id)
        await options.async_configure(flow["flow_id"], {"next_step_id": "account"})
        await options.async_configure(flow["flow_id"], {"next_step_id": "account_signin"})
        await options.async_configure(flow["flow_id"], {"email": "me@example.com"})
        again = await options.async_configure(flow["flow_id"], {"code": "111111"})
    assert again["errors"] == {"base": shown}
    options.async_abort(flow["flow_id"])
    await unload(hass, entry)
