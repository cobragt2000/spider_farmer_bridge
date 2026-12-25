"""Outlets: evidence-based creation, ghost pruning and the per-mode entity swap.

Port of (``prune_outlet``, ``outlet_seen``, outlet modes). The mode of each
outlet decides which config entities exist; changing the mode removes the previous mode's
entities and adds the new mode's (original behaviour, kept).
"""
from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from ..const import DOMAIN
from ..core.api import DeviceInfo as HubDevice
from . import descriptions as desc
from .descriptions import DeviceRef, Evidence

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)


class OutletManager:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self.modes: dict[tuple[str, int], str] = {}   # (mac, n) -> mode name
        self._led_pruned: set[str] = set()

    def mode(self, mac: str, n: int) -> str:
        return self.modes.get((mac, n), "Manual")

    def prune_outlet(self, mac: str, n: int) -> None:
        """A ghost outlet the type could have but the device never reported."""
        uid = f"ggs_{mac}_outlet_{n}"
        self.rt.entities.pruned.add(uid)
        reg = er.async_get(self.hass)
        eid = reg.async_get_entity_id("switch", DOMAIN, uid)
        if eid:
            reg.async_remove(eid)
            _LOGGER.info("Pruned ghost outlet entity %s", eid)
        self.rt.entities.registered.discard(uid)

    def outlet_seen(self, device: HubDevice, n: int) -> None:
        """The device reported outlet ``n``."""
        rt = self.rt
        mac, dtype = device.mac, device.type.value
        ents = rt.entities
        ents.pruned.discard(f"ggs_{mac}_outlet_{n}")
        ref = rt.discovery.ref(mac, dtype)
        full = {d.unique_id: d for d in desc.build_device_entities(
            ref, Evidence(), rt.unit)}
        uid = f"ggs_{mac}_outlet_{n}"
        if uid not in ents.registered and uid in full:
            ents.add([full[uid]])
        led = f"ggs_{mac}_indicator_light"
        if led in full:
            ents.add_fresh([full[led]])
        elif mac not in self._led_pruned:
            # No status LED (S-Station): remove a phantom from older versions, once per MAC.
            self._led_pruned.add(mac)
            ents.prune_uids({led})
        # Device-level entities a pure-outlet strip never gets through blocks_seen
        # (reboot, firmware/hardware version, operating mode).
        for key in ("reboot", "fw_version", "hw_version", "outlet_mode"):
            u = f"ggs_{mac}_{key}"
            if u in full:
                ents.add_fresh([full[u]])
        if f"ggs_{mac}_outlet_{n}_mode" not in ents.registered:
            ents.add([desc.outlet_mode_select(ref, n)])
            self._sync(mac, n, self.mode(mac, n), dtype)

    def set_mode_from_device(self, mac: str, n: int, mode_type: object,
                             dtype: str | None, mode: str | None = None) -> None:
        """The device reported an outlet's modeType (and, with ``devType``, its mode name)."""
        if mode is None:
            try:
                mode = desc.OUTLET_TYPE_TO_MODE.get(mode_type)  # type: ignore[call-overload]
            except TypeError:
                mode = None
        if mode not in desc.outlet_modes(dtype) or self.modes.get((mac, n)) == mode:
            return
        self._sync(mac, n, mode, dtype)

    def set_mode_from_ha(self, mac: str, n: int, mode: str) -> None:
        """The mode select changed: swap entities now, the device confirms later."""
        self._sync(mac, n, mode, self.rt.discovery.type_for_mac(mac))

    def restore_mode(self, mac: str, n: int, mode: str) -> None:
        """Seed the mode from a restored select without touching entities."""
        self.modes.setdefault((mac, n), mode)

    def _sync(self, mac: str, n: int, mode: str, dtype: str | None) -> None:
        """Exactly the entities of ``mode`` exist for this outlet."""
        prev = self.modes.get((mac, n))
        self.modes[(mac, n)] = mode
        ref = DeviceRef.of(mac, dtype, self.rt.slots.get_slot(mac, dtype))
        options = self.rt.slots.soil_options()
        if prev and prev != mode:
            for d in desc.outlet_mode_config(ref, n, prev, options, self.rt.unit):
                self.rt.entities.remove(d.platform, d.unique_id)
        new = desc.outlet_mode_config(ref, n, mode, options, self.rt.unit)
        if new:
            self.rt.entities.add(new)
        self.rt.diag.bus_event(f"outlet_mode {mac}_{n} -> {mode}")
