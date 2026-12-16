"""Outlet-name protocol facts for the Spider Farmer cloud API.

The ``getSocketCustomizeName`` call needs a numeric ``deviceType`` for a non-null
result. Only **SF-GGS-PS5 -> 5** is confirmed from an app capture; that value is the
model's outlet count, i.e. the trailing number of the product type. We therefore
derive the type from that trailing number (PS5->5, PS10->10, PS1->1), which is
consistent with the one verified datapoint and treats every strip the same way as
the AC5. This is never a blind guess in effect: names are only applied when the
cloud returns them, so a model whose real number differs simply yields no names
rather than wrong ones.
"""
from __future__ import annotations

import re
from typing import Any

_TRAILING_NUMBER = re.compile(r"(\d+)$")
_CHAP = re.compile(r"^chap(\d+)$")


def outlet_device_type(product_type: str) -> int | None:
    """``deviceType`` for ``getSocketCustomizeName`` from the product type.

    The model's outlet count (its trailing number): "SF-GGS-PS5" -> 5,
    "SF-GGS-PS10" -> 10, "SF-GGS-PS1" -> 1. ``None`` when there is no trailing
    number (e.g. a non-strip product), which skips the outlet-name pull.
    """
    match = _TRAILING_NUMBER.search(product_type or "")
    return int(match.group(1)) if match else None


def parse_outlet_names(data: Any, count: int | None = None) -> dict[str, str]:
    """Named outlets from a ``getSocketCustomizeName`` response.

    Keeps every non-blank ``chapN`` as ``ON`` (so a 10-outlet AC10 yields O1..O10),
    ignoring cloud metadata and unused null ``chap`` fields. ``count``, if given,
    caps the highest outlet number considered.
    """
    if not isinstance(data, dict):
        return {}
    names: dict[str, str] = {}
    for key, value in data.items():
        match = _CHAP.match(str(key))
        if match is None:
            continue
        number = int(match.group(1))
        if count is not None and number > count:
            continue
        if isinstance(value, str) and value.strip():
            names[f"O{number}"] = value.strip()
    return names
