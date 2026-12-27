"""SHA-256 of every Grow Alerts blueprint the original code ever wrote to the user's config.

Generated from the git history of the original code repository (upstream cobragt2000/spider_farmer_bridge,
working copy ``../spider_farmer_bridge``): every blob of ``custom_components/sf/blueprints/grow_alerts.yaml``
and of the 3.20.49 manual-copy path ``blueprints/automation/spider_farmer/grow_alerts.yaml`` on any
ref, up to and including c85ef64 (v3.20.53, the vendored ``original/``). Commands::

    git log --all --format=%h -- '*grow_alerts.yaml'
    git show <commit>:<path> | shasum -a 256

The original code hard-coded only the first two, so a copy from
3.20.52 or later counted as "edited" forever once ``.installed.json`` was lost (Low).
Releases are named; the two unreleased commits on ``main`` between 3.20.51 and 3.20.52 are listed
too because HACS users tracking ``main`` received them.
"""
from __future__ import annotations

from collections.abc import Mapping
from types import MappingProxyType
from typing import Final

SHIPPED: Final[Mapping[str, str]] = MappingProxyType({
    "f67823f22c116edbc98b7cc066e13034b3d891f32c1f3d0b488cb9cb96ad262e": "3.20.49 / 3.20.50",
    "800487a765b6a8f2f5c71d1a8ba3517013d5d55140f8f2a6fdc7979fcd45ee85": "3.20.51",
    "620579675b115771f1f0aa8a1616b96747cee3c91e1621a17256c56763bb6184": "main 4c92340 (unreleased)",
    "82565fd13cc4cf422a6410475cc739b27884d8b73ed4e381c1e2a6f02b6234fb": "main 4541115 (unreleased)",
    "bc8e4023f582a954796c95656d07d631739ffbc3b4d7ffce3f1d7e156c180012": "3.20.52",
    "470c53c8542957adaa6df7020f623be10bfdfd6a810686e1b1c46078cba023b7": "3.20.53 (c85ef64)",
    "d95c90ccd3490306a6cd5febd78cd18d9954655d219b8dbc6fc1239f1704f100": "4.0.3 (source_url removed)",
})

SHIPPED_SHA256: Final[frozenset[str]] = frozenset(SHIPPED)


# Smart Irrigation blueprint (``smart_irrigation.yaml``): every version the integration shipped.
# Kept apart from the Grow Alerts list so one blueprint's old hash can never make the
# installer overwrite the other file.
SHIPPED_IRRIGATION: Final[Mapping[str, str]] = MappingProxyType({
    "bf106f68da850b8e19f874e9e19aa926b2a90ab88dc55cfdb0891b92166cd767": "4.0.0",
    "bc6d0e7c3be01c127f21bd63c6bca88554b0efe52ea7f5cbc39faf4c49074ef6": "4.0.1 / 4.0.2",
    "d3567420e8581cd780f3d0c5274619c01e011bb3a5f2dd24f283f9b1b46a896f": "4.0.3 (source_url removed)",
    "05641150839560212b468046514c7e73bb86a135ae01040d468989894f6df03e": "4.6.1",
})

SHIPPED_IRRIGATION_SHA256: Final[frozenset[str]] = frozenset(SHIPPED_IRRIGATION)


# What each shipped version says (``fingerprint.py``), to recognise a copy that Home Assistant rewrote.
# A version that only changed comments or the source_url shares its fingerprint.
FINGERPRINTS: Final[Mapping[str, frozenset[str]]] = MappingProxyType({
    "grow_alerts.yaml": frozenset({
        "2049ce6bbfa4a1cf21b1905dd98e5f6b2ee61f90b9b32a1a51826e9849613e30",  # 3.20.49 / 3.20.50
        "e22a11f16cbe20f5797bd9492d793535b2179e48ec24662e4269badf07ed65d6",  # 3.20.51
        "c2eedbc3c240666a5e54073850cfc6b200fd9d8f68f439b923f24780da7f2509",  # main 4c92340
        "66482471bf1b7a6af72ac9ea642f73e98ba6a60bab32627931aaedc99087575f",  # main 4541115
        "8c65d778e6e953fab767d94930d7e61d1b49cba7685da2f6151ebc8db9b184e5",  # 3.20.52
        "156863437ee7b33cff154cc1b71123732ea6e72a7fded62389542cb374932e2f",  # 3.20.53, 4.0.3
    }),
    "smart_irrigation.yaml": frozenset({
        "6d822059740e7034c747ef785b0bf67d4b72d53995f720f87dd048a00bb6d1de",  # 4.0.0
        "8673a4ca88dd2d80f1cb6176eb0569be6d31800d6ce5903aed9c62b18ecfb1cf",  # 4.0.1 / 4.0.2, 4.0.3
        "f7a2527971384d3fb76a6458fbed8597f1922fd4fa0e8fb05b8fc3002ca67cd5",  # 4.6.1
    }),
})
