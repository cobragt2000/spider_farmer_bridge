"""AUDIT (HA layer): setup failure after the listener is bound; diagnostic-log sweep."""
from __future__ import annotations

import os
import socket
import time
from pathlib import Path
from typing import Any

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant

from custom_components.sf.ha.diag import _sweep, per_boot_path
from tests.ha.conftest import _enable, hass_config_dir  # noqa: F401 - fixtures
from tests.ha.kit import isolate, make_entry


def _port_free(port: int) -> bool:
    with socket.socket() as s:
        try:
            s.bind(("0.0.0.0", port))
        except OSError:
            return False
    return True


async def test_failed_setup_releases_the_listener(hass: HomeAssistant, monkeypatch: Any) -> None:
    """AUDIT-H7: an exception after the bind stops the runtime and releases the port."""
    isolate(hass)
    entry = make_entry()
    entry.add_to_hass(hass)
    port = entry.data["listen_port"]

    async def boom(*_a: Any, **_k: Any) -> None:
        raise RuntimeError("platform import failed")

    monkeypatch.setattr(hass.config_entries, "async_forward_entry_setups", boom)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    try:
        assert _port_free(port), "the device port is still bound by the failed setup"
    finally:                                       # do not leak the listener into other tests
        rt = getattr(entry, "runtime_data", None)
        if rt is not None and not rt.stopped:
            await rt.async_stop()


def test_diag_sweep_only_deletes_diagnostic_logs(tmp_path: Path) -> None:
    """AUDIT-H8 (inherited): only files of the log's own naming scheme are swept."""
    old = time.time() - 40 * 86400
    keep = ["configuration.yaml", "configuration.log", "configuration-notes.txt",
            "configuration-3.20.0-20260101-000000.log.bak"]
    gone = ["configuration-3.20.0-20260101-000000.log",
            "configuration-3.20.0-20260101-000000.log.2026-01-02"]
    for name in keep + gone:
        (tmp_path / name).write_text("x")
        os.utime(tmp_path / name, (old, old))
    # Options flow "Diagnostic log path" set to a file in /config (any name works the same way).
    _sweep(per_boot_path(str(tmp_path / "configuration.log"), "3.21.0"), 7)
    assert sorted(p.name for p in tmp_path.iterdir()) == sorted(keep), (
        "the sweep deleted a file that is not one of its rotated logs (or kept an old log)")
