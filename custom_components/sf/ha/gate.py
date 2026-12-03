"""The one command gate for entities, services and the control loops.

The original code checked "Allow device control" in ``bus.async_command`` and two service handlers, while
five services wrote to the device directly, and every failure below the gate
was swallowed. Here every write passes :meth:`CommandGate.execute`, which
checks the bridge, the control switch and the result of the hub, and raises a translated
:class:`HomeAssistantError` (original translation keys ``proxy_not_running``, ``control_disabled*``,
``device_offline_reboot``; new keys for the hub's refusal reasons).
"""
from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from homeassistant.exceptions import HomeAssistantError

from ..const import DOMAIN
from ..core.api import CommandResult, RefusalReason, Request, ResultStatus

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)


def gate_error(key: str, **placeholders: str) -> HomeAssistantError:
    return HomeAssistantError(translation_domain=DOMAIN, translation_key=key,
                              translation_placeholders=placeholders or None)


class CommandGate:
    def __init__(self, rt: SfRuntime) -> None:
        self.rt = rt

    def check(self, disabled_key: str = "control_disabled") -> None:
        if self.rt.hub is None:
            raise gate_error("proxy_not_running")
        if not self.rt.allow_control:
            raise gate_error(disabled_key)

    async def execute(self, request: Request, *, disabled_key: str = "control_disabled",
                      offline_key: str = "device_offline") -> CommandResult:
        self.check(disabled_key)
        assert self.rt.hub is not None
        result = await self.rt.hub.execute(request)
        if result.ok:
            return result
        if result.status is ResultStatus.NO_SESSION:
            raise gate_error(offline_key, device=request.mac)
        detail = result.detail or (result.reason.value if result.reason else "")
        if result.reason is RefusalReason.NOT_LOADED:
            raise gate_error("block_not_loaded", detail=detail)
        raise gate_error("command_refused", reason=str(result.reason or ""), detail=detail)

    async def background(self, request: Request, *, warn: bool = True) -> bool:
        """For the control loops: never raise, log instead (a repeat at debug). True when sent."""
        try:
            await self.execute(request)
        except HomeAssistantError as err:
            _LOGGER.log(logging.WARNING if warn else logging.DEBUG,
                        "[%s] control loop command not sent: %s", request.mac,
                        err.translation_key or err)
            return False
        return True
