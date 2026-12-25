"""What a controller broadcasts over Bluetooth.

Name ``SF-GGS-..`` and manufacturer data under company id 0xFFFF: product code (2, little endian), a
flag byte, the Wi-Fi MAC (6), then bytes that differ per product. Bit 0 of the flag byte is set while
the device is linked to a Spider Farmer account: seen to go off when the app removed a display and
back on when it added it again. Bits 1 and 3 were set on every device that was online and clear on a
display that had lost its Wi-Fi.
"""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from . import codec

COMPANY = 0xFFFF
NAME_PREFIX = "SF-GGS-"
_LINKED = 0x01
_ONLINE = 0x0A


@dataclass(frozen=True, slots=True)
class Advert:
    product: int
    mac: str              # canonical: lower case, no colons
    linked: bool
    online: bool = False


def parse(name: str | None, manufacturer_data: Mapping[int, bytes]) -> Advert | None:
    """None for anything that is not a controller we can talk to."""
    data = manufacturer_data.get(COMPANY)
    if not (name or "").startswith(NAME_PREFIX) or data is None or len(data) < 9:
        return None
    product = int.from_bytes(data[:2], "little")
    if not codec.supported(product):
        return None
    return Advert(product, data[3:9].hex(), bool(data[2] & _LINKED),
                  bool(data[2] & _ONLINE))
