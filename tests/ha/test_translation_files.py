"""Every backend language file has the same keys and placeholders as en.json (2026-11-21: es, fr, it, pl added)."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

DIR = Path(__file__).resolve().parents[2] / "custom_components" / "sf" / "translations"
PLACEHOLDER = re.compile(r"\{([a-zA-Z0-9_]+)\}")


def _flat(node, prefix=""):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from _flat(value, f"{prefix}.{key}" if prefix else key)
    else:
        yield prefix, node


EN = dict(_flat(json.loads((DIR / "en.json").read_text(encoding="utf-8"))))
LANGS = sorted(p.stem for p in DIR.glob("*.json") if p.stem != "en")


def test_expected_languages_present():
    assert {"de", "es", "fr", "it", "pl"} <= set(LANGS)


@pytest.mark.parametrize("lang", LANGS)
def test_same_keys_and_placeholders_as_english(lang):
    other = dict(_flat(json.loads((DIR / f"{lang}.json").read_text(encoding="utf-8"))))
    assert sorted(set(EN) - set(other)) == [], f"{lang}: missing keys"
    assert sorted(set(other) - set(EN)) == [], f"{lang}: keys that en.json does not have"
    wrong = [k for k, v in EN.items() if isinstance(v, str)
             and sorted(PLACEHOLDER.findall(v)) != sorted(PLACEHOLDER.findall(str(other[k])))]
    assert wrong == [], f"{lang}: placeholders differ in {wrong[:10]}"
    empty = [k for k, v in other.items() if isinstance(v, str) and not v.strip() and str(EN[k]).strip()]
    assert empty == [], f"{lang}: empty translations {empty[:10]}"
