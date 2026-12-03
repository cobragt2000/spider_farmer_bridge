"""Alarm log and operation log: merged lists, op-log derived states, ``sf_alarm`` / ``sf_oplog``.

Port of. Both events fire only for entries that are new after the first batch per
device, so a restart never replays old alarms into automations. Payload:
``{"mac": mac, **entry}`` with the decoded entry keys (core/api.py ``AlarmEntry``/``OpLogEntry``).
"""
from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant

from ..const import EVENT_ALARM, EVENT_OPLOG
from ..core.devices.logs import climate_activity
from . import descriptions as desc

if TYPE_CHECKING:
    from ..runtime import SfRuntime

_LOGGER = logging.getLogger(__name__)
MAX_ENTRIES = 50


def _merge(store: dict[Any, Mapping[str, Any]], entries: list[Any], seeded: bool
           ) -> list[Mapping[str, Any]]:
    """Merge entries by id; return the ones new since the first batch."""
    fresh = []
    for e in entries:
        if not isinstance(e, Mapping) or e.get("id") is None:
            continue
        if e["id"] not in store and seeded:
            fresh.append(e)
        store[e["id"]] = e
    return fresh


def _newest_first(store: dict[Any, Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    return sorted(store.values(), key=lambda x: (x.get("epoch") or 0, x.get("id") or 0),
                  reverse=True)[:MAX_ENTRIES]


def alarm_payload(mac: str, e: Mapping[str, Any]) -> dict[str, Any]:
    """``sf_alarm`` data: ``{"mac": mac, **entry}``; the blueprint reads it."""
    return {"mac": mac, "id": e.get("id"), "epoch": e.get("epoch"), "time": e.get("time"),
            "devType": e.get("devType"), "device": e.get("device"),
            "alarmType": e.get("alarmType"), "alarm": e.get("alarm")}


def oplog_payload(mac: str, e: Mapping[str, Any]) -> dict[str, Any]:
    """``sf_oplog`` data."""
    return {"mac": mac, "id": e.get("id"), "epoch": e.get("epoch"), "time": e.get("time"),
            "opType": e.get("opType"), "modeType": e.get("modeType"),
            "devType": e.get("devType"), "subidx": e.get("subidx"), "env": e.get("env")}


class LogEvents:
    def __init__(self, hass: HomeAssistant, rt: SfRuntime) -> None:
        self.hass = hass
        self.rt = rt
        self._alarms: dict[str, dict[Any, Mapping[str, Any]]] = {}
        self._alarm_seeded: set[str] = set()
        self._oplog: dict[str, dict[Any, Mapping[str, Any]]] = {}
        self._oplog_seeded: set[str] = set()


    def apply_alarms(self, mac: str, entries: list[Any]) -> None:
        """ ``apply_alarms``."""
        if not entries:
            return
        store = self._alarms.setdefault(mac, {})
        fresh = _merge(store, entries, mac in self._alarm_seeded)
        self._alarm_seeded.add(mac)
        ents = self.rt.entities
        if f"ggs_{mac}_alarms" not in ents.registered and mac in ents.display:
            ents.add([desc.alarms_entity(self.rt.discovery.ref_for_mac(mac))])
        self.rt.adapter.publish(mac, "alarms", json.dumps(_newest_first(store)))
        for e in fresh:
            self.hass.bus.async_fire(EVENT_ALARM, alarm_payload(mac, e))

    def apply_oplog(self, mac: str, entries: list[Any]) -> None:
        """ ``apply_oplog``: on/off and offline of climate accessories."""
        if not entries:
            return
        store = self._oplog.setdefault(mac, {})
        fresh = _merge(store, entries, mac in self._oplog_seeded)
        self._oplog_seeded.add(mac)
        merged = _newest_first(store)
        adapter = self.rt.adapter
        adapter.publish(mac, "oplog", json.dumps(merged))
        gears = {g: adapter.cached(mac, f"{g}_gear") for g in ("heater", "humidifier")}
        for fld, value in climate_activity(merged, gears).items():
            adapter.publish(mac, fld, value)
        for e in fresh:
            self.hass.bus.async_fire(EVENT_OPLOG, oplog_payload(mac, e))
