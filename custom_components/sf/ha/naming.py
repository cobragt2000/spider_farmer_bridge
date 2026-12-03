"""Unique ids, entity ids, slots and translation keys: the one place they are computed.

The original code computed entity ids three ways: ``SfDef.expected_object_id``
at creation, ``_expected_obj`` from the registry's translated
``original_name`` during slot reconcile and a soil-only variant in the retype repair. The reconcile therefore renamed entities by their German names. Here
creation and reconcile both call :func:`object_id` with the English reference name of the field
(see ``ha/slots.py`` for the field index), never a translated one.
"""
from __future__ import annotations

import re
from collections.abc import Mapping

from homeassistant.util import slugify

from ..const import OBJECT_PREFIX

# unique_id stems: ggs_{mac}_{field}; soil: ggs_{mac}_soil_{serial}_{suffix}.
UID_PREFIX = "ggs_"
SOIL_READINGS = ("temperature", "moisture", "ec")
SOIL_CAL_SUFFIXES = ("cal_temp", "cal_moisture", "cal_ec", "substrate")
# Longest / most specific first so "cal_ec" wins over "ec".
SOIL_SUFFIXES = (*SOIL_CAL_SUFFIXES, *SOIL_READINGS)

# Entity-id slot prefix per wire type.
SLOT_PREFIX: Mapping[str, str] = {"cb": "dp", "ps5": "ac5", "ps10": "ac10", "st": "st"}

_NAME_NUMBER_RE = re.compile(r"(?<![\w.])(\d+)(?![\w.])")
_SOIL_FIELD_RE = re.compile(r"^soil_(?!avg_)([A-Za-z0-9]+)_(temperature|moisture|ec)$")


def unique_id(mac: str, key: str) -> str:
    return f"{UID_PREFIX}{mac}_{key}"


def split_unique_id(uid: str) -> tuple[str, str] | None:
    """``ggs_{mac}_{field}`` -> (mac, field); None for anything else (e.g. time-lapse ids)."""
    if not uid.startswith(UID_PREFIX):
        return None
    mac, _, fld = uid[len(UID_PREFIX):].partition("_")
    if not mac or not fld:
        return None
    return mac, fld


def object_id(slot: str | None, key: str, name: str, pinned: str | None,
              device_name: str) -> str:
    """Object id an entity is created with."""
    if pinned:
        return slugify(pinned)
    if slot:
        return slugify(f"{OBJECT_PREFIX}{slot}_{name}")
    return slugify(f"{device_name} {name}")


def soil_safe(sensor_id: str) -> str:
    """Probe serial as used in unique ids."""
    return re.sub(r"[^a-zA-Z0-9_]", "_", str(sensor_id))


def soil_key(sensor_id: str) -> str:
    """Key of a probe in ``soil_slots`` / ``soil_types``: lower case."""
    return soil_safe(sensor_id).lower()


def soil_slot_tail(soil_slot: str) -> str:
    """soil1 -> '1'; a custom slot like veg_left -> 'veg_left'."""
    return soil_slot[4:] if soil_slot.startswith("soil") and soil_slot[4:] else soil_slot


def soil_display_label(soil_slot: str) -> str:
    return f"Soil {soil_slot_tail(soil_slot)}"


def soil_object_id(slot: str | None, soil_slot: str | None, suffix: str) -> str | None:
    """sf_{dp}_{soilN}_{suffix}, sf_{soilN}_{suffix} without a device slot."""
    if soil_slot and slot:
        return f"{OBJECT_PREFIX}{slot}_{soil_slot}_{suffix}"
    if soil_slot:
        return f"{OBJECT_PREFIX}{soil_slot}_{suffix}"
    return None


def split_soil_field(fld: str) -> tuple[str, str] | None:
    """``soil_{serial}_{suffix}`` -> (serial, suffix); averages and other fields -> None."""
    if not fld.startswith("soil_") or fld.startswith("soil_avg_"):
        return None
    body = fld[len("soil_"):]
    for sfx in SOIL_SUFFIXES:
        if body.endswith(f"_{sfx}"):
            serial = body[: len(body) - len(sfx) - 1]
            return (serial, sfx) if serial else None
    return None


def soil_probe_of(fld: str) -> tuple[str, str] | None:
    """Probe reading field (not averages, not calibration) -> (serial, reading)."""
    m = _SOIL_FIELD_RE.match(fld)
    return (m.group(1), m.group(2)) if m else None


def slot_name(dtype: str, n: int) -> str:
    """dp1, ac5, ac5_2, lc1, se1, st1, dev1."""
    t = (dtype or "dev").lower()
    prefix = SLOT_PREFIX.get(t, t)
    if t in ("ps5", "ps10"):
        return prefix if n == 1 else f"{prefix}_{n}"
    return f"{prefix}{n}"


def slot_fits_type(slot: str, dtype: str) -> bool:
    """A strip must sit on an ac5/ac10 slot."""
    expected = SLOT_PREFIX.get((dtype or "").lower())
    if not expected:
        return True
    return slot == expected or slot.startswith(f"{expected}_") or slot.startswith(expected)


def remap_legacy_slot(slot: str) -> str:
    """cb#->dp#, ps5->ac5, ps10->ac10 with the strip suffix kept."""
    if m := re.match(r"^cb(\d+)$", slot):
        return f"dp{m.group(1)}"
    if m := re.match(r"^ps5(_\d+)?$", slot):
        return "ac5" + (m.group(1) or "")
    if m := re.match(r"^ps10(_\d+)?$", slot):
        return "ac10" + (m.group(1) or "")
    return slot


def name_translation(name: str) -> tuple[str, dict[str, str] | None]:
    """("Outlet 3 Mode") -> ("outlet_n_mode", {"n": "3"})."""
    placeholders: dict[str, str] = {}

    def _sub(m: re.Match[str]) -> str:
        k = "n" if not placeholders else f"n{len(placeholders) + 1}"
        placeholders[k] = m.group(1)
        return "{" + k + "}"

    template = _NAME_NUMBER_RE.sub(_sub, name)
    key = re.sub(r"[^a-z0-9]+", "_", template.lower().replace("{", "").replace("}", ""))
    return key.strip("_"), (placeholders or None)
