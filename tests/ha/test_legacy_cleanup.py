"""The one-time removal of pre-4.x monolith files left behind by an in-place HACS update."""
from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import custom_components.sf as sf


def test_removes_legacy_files_and_proxy_package(tmp_path: Path) -> None:
    for name in ("bus.py", "ai_learn.py", "entity_defs.py", "timelapse_http.py"):
        (tmp_path / name).write_text("# legacy\n", encoding="utf-8")
    cache = tmp_path / "__pycache__"
    cache.mkdir()
    (cache / "bus.cpython-314.pyc").write_bytes(b"x")
    proxy = tmp_path / "proxy"
    proxy.mkdir()
    (proxy / "__init__.py").write_text("", encoding="utf-8")
    (proxy / "mqtt_parser.py").write_text("", encoding="utf-8")
    # current files that MUST survive
    (tmp_path / "const.py").write_text("# keep\n", encoding="utf-8")
    (tmp_path / "sensor.py").write_text("# keep\n", encoding="utf-8")

    with patch.object(sf, "_DIR", str(tmp_path)):
        removed = sf._remove_legacy_files()

    assert {"bus.py", "ai_learn.py", "entity_defs.py", "timelapse_http.py", "proxy/"} <= set(removed)
    assert not (tmp_path / "bus.py").exists()
    assert not (tmp_path / "proxy").exists()
    assert not (cache / "bus.cpython-314.pyc").exists()
    assert (tmp_path / "const.py").exists()          # current code untouched
    assert (tmp_path / "sensor.py").exists()


def test_is_a_noop_on_a_fresh_install(tmp_path: Path) -> None:
    (tmp_path / "const.py").write_text("# keep\n", encoding="utf-8")
    with patch.object(sf, "_DIR", str(tmp_path)):
        assert sf._remove_legacy_files() == []
    assert (tmp_path / "const.py").exists()
