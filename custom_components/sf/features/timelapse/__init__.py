"""Camera time-lapse (the original code, timelapse_http.py).

Entry point for the HA layer (``features.async_load_feature(hass, rt, "timelapse")``):

    await async_setup_feature(hass, rt) -> Timelapse # implements features.TimelapseFeature

The HA layer owns the contract surface and delegates here:

- the seven ``sf.timelapse_*`` services (ha/services.py) -> ``Timelapse.async_start`` …
  ``async_remove``; ``timelapse_configure``/``_clear``/``_remove`` stay admin-only there;
- ``sf/timelapse/{list,sessions,frames,export_url}`` and the view
  ``/api/sf_timelapse/{entry_id}/{tl_id}/{session}/{name}`` (ha/timelapse_api.py) ->
  ``ws_list``, ``async_ws_sessions``, ``async_ws_frames``, ``async_ws_export_url``,
  ``async_frame_file`` (frame/video URLs are signed for 10 minutes);
- the sensor platform -> ``setup_sensors(async_add_entities)``;
- HA started -> ``async_start_all`` (resume); options listener -> ``options_changed``;
  unload -> ``async_unload``.

Modules: ``files`` (folders, retention, path guards), ``overlay`` (text layout, Pillow burn),
``schedule`` (DST-safe wall-clock alignment), ``config`` (instance options), ``export``
(ffmpeg), ``controller`` (one instance), ``feature`` (all instances + API), ``sensor``.
"""
from __future__ import annotations

from collections.abc import Coroutine
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant

from ...const import CONF_DEVICE_SLOTS, CONF_TIMELAPSE_INSTANCES
from ...core.api import TempUnit
from .controller import ClimateReader, DayReader
from .feature import Timelapse

if TYPE_CHECKING:
    from ...runtime import SfRuntime

__all__ = ["ClimateReader", "DayReader", "Timelapse", "async_setup_feature", "climate_reader",
           "day_reader"]

# Device fields that report the lights-on (daytime) state, best source first.
_DAY_FIELDS = ("is_day_env_target", "is_day_sensor")

# Units the panel sensors show; temperature follows HA.
_UNITS = {"humidity": "%", "vpd": "kPa", "co2": "ppm", "ppfd": "µmol/m²/s"}


def sensor_state(raw: str | None, fld: str, unit: TempUnit) -> tuple[str, str] | None:
    """(state, unit) as the panel's HA sensor shows the hub value ``raw``, or None (unknown).

    Air temperature is native °C; HA shows it in its own unit. The original code overlay printed HA's
    converted float as is (``59.540000000000006°F``); it is rounded to the sensor's display
    precision of 2 decimals here, which equals the original code whenever that was not a float
    artefact.
    """
    payload = (raw or "").strip()
    try:
        value = float(payload)
    except ValueError:
        return None                       # HA shows a non-numeric payload as "unknown"
    if fld == "temperature":
        if unit is TempUnit.FAHRENHEIT:
            return str(round(value * 1.8 + 32.0, 2)), unit.value
        return payload, unit.value
    return payload, _UNITS.get(fld, "")


def climate_reader(rt: SfRuntime) -> ClimateReader:
    """Overlay readings from the hub state (no ``sensor.sf_<panel>_*`` lookups)."""

    def read(slot: str, fld: str) -> tuple[str, str] | None:
        slots = {**(rt.options.current().get(CONF_DEVICE_SLOTS) or {}), **rt.slots.cache}
        mac = next((m for m, s in slots.items() if s == slot), None)
        if mac is None:
            return None
        adapter = rt.adapter
        if not (adapter.available and adapter.device_online(mac)):
            return None                   # the sensor would be "unavailable"
        return sensor_state(adapter.cached(mac, fld), fld, rt.unit)

    return read


def day_reader(rt: SfRuntime) -> DayReader:
    """The panel's daytime (lights-on) state from the hub, for the capture window.

    True = day/lights on, False = night/lights off, None = can't tell (no panel,
    offline, or the device reports no daytime flag) — the controller then fails open.
    """

    def read(slot: str) -> bool | None:
        if not slot:
            return None
        slots = {**(rt.options.current().get(CONF_DEVICE_SLOTS) or {}), **rt.slots.cache}
        mac = next((m for m, s in slots.items() if s == slot), None)
        if mac is None:
            return None
        adapter = rt.adapter
        if not (adapter.available and adapter.device_online(mac)):
            return None
        for fld in _DAY_FIELDS:
            flag = (adapter.cached(mac, fld) or "").upper()
            if flag in ("ON", "OFF"):
                return flag == "ON"
        return None

    return read


async def async_setup_feature(hass: HomeAssistant, rt: SfRuntime) -> Timelapse:
    entry = rt.entry

    def options() -> dict[str, Any]:
        return {**entry.data, **rt.options.current()}

    def write_instances(insts: dict[str, Any]) -> None:
        rt.options.update({CONF_TIMELAPSE_INSTANCES: insts}, runtime=False, now=True)

    def spawn(coro: Coroutine[Any, Any, Any], name: str) -> Any:
        return entry.async_create_background_task(hass, coro, name)

    feature = Timelapse(hass, entry.entry_id, options=options, write_instances=write_instances,
                        climate=climate_reader(rt), spawn=spawn, day=day_reader(rt))
    feature.sync()
    return feature
