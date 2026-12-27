"""Recognise a blueprint that Home Assistant itself rewrote.

Importing a blueprint by hand (or saving it over the websocket) does not keep our file: Home Assistant parses it
and writes it out again, with other quotes and line breaks, without comments, with a ``source_url`` and, depending
on its version, with the defaults of each selector filled in. The file's hash is then unknown although nobody
edited it. The fingerprint is the hash of what the blueprint says, without those differences.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

import yaml


class _Loader(yaml.SafeLoader):
    """SafeLoader that also reads ``!input``."""


_Loader.add_constructor("!input", lambda loader, node: {"!input": loader.construct_scalar(node)})


def _plain(value: Any) -> Any:
    """A selector without the values Home Assistant fills in."""
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            item = _plain(item)
            if item in (None, False, [], {}) or (key == "enable_second" and item is True):
                continue
            if key in ("domain", "device_class", "integration") and isinstance(item, str):
                item = [item]
            if key == "filter" and isinstance(item, dict):
                item = [item]
            out[str(key)] = item
        return out
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if isinstance(value, int) and not isinstance(value, bool):
        return float(value)
    return value


def _inputs(inputs: Any) -> None:
    for item in inputs.values() if isinstance(inputs, dict) else ():
        if not isinstance(item, dict):
            continue
        if "selector" in item:
            item["selector"] = {k: _plain(v) or {} for k, v in (item["selector"] or {}).items()}
        _inputs(item.get("input"))                      # a section


def fingerprint(text: str) -> str | None:
    """None when the file cannot be read as a blueprint, or has comments (Home Assistant writes none)."""
    if any(line.lstrip().startswith("#") for line in text.splitlines()):
        return None
    return _fingerprint(text)


def _fingerprint(text: str) -> str | None:
    try:
        data = yaml.load(text, Loader=_Loader)  # noqa: S506 - a SafeLoader
        meta = data["blueprint"]
        meta.pop("source_url", None)
        _inputs(meta.get("input"))
        plain = json.dumps(data, sort_keys=True, default=str)
    except (yaml.YAMLError, AttributeError, KeyError, TypeError, ValueError, RecursionError):
        return None
    return hashlib.sha256(plain.encode()).hexdigest()
