"""The hotspot add-on's status page: who is connected and who has dropped off."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

NOW = 1_800_000_000
A, B, C = "0a:1b:2c:3d:4e:01", "0a:1b:2c:3d:4e:02", "0a:1b:2c:3d:4e:03"
PHONE = "0a:1b:2c:3d:4e:99"
NAMES = {"0a1b2c3d4e01": "SF Panel 1", "0a1b2c3d4e02": "SF <Panel> 2", "0a1b2c3d4e03": "SF Panel 3"}


@pytest.fixture
def server(tmp_path: Path) -> ModuleType:
    path = Path(__file__).parent.parent / "spider_farmer_hotspot" / "status_server.py"
    spec = importlib.util.spec_from_file_location("sf_hotspot_status", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.SEEN = mod.Seen(str(tmp_path / "last_seen.json"))
    return mod


def _lease(mac: str, ip: str, name: str = "*", left: int = 3600) -> tuple[str, str, str, str]:
    return (mac, ip, name, str(NOW + left))


def _page(server: ModuleType, monkeypatch: pytest.MonkeyPatch, sta: dict[str, Any],
          rows: list[Any], now: float = NOW, names: dict[str, str] | None = None) -> str:
    monkeypatch.setattr(server, "stations", lambda: sta)
    monkeypatch.setattr(server, "leases", lambda: rows)
    monkeypatch.setattr(server, "device_names", lambda: NAMES if names is None else names)
    monkeypatch.setattr(server, "redirect_hits", lambda: None)
    monkeypatch.setattr(server, "proxy_listening", lambda _port: True)
    monkeypatch.setattr(server.time, "time", lambda: now)
    return str(server.page())


def test_dropped_devices_are_listed_apart(server: ModuleType,
                                          monkeypatch: pytest.MonkeyPatch) -> None:
    both = [_lease(A, "10.0.0.1"), _lease(B, "10.0.0.2")]
    page = _page(server, monkeypatch, {A: {"signal": -50}, B: {"signal": -80}}, both)
    assert "Connected clients (2)" in page
    assert "Offline devices (0)" in page and "Not seen on this hotspot yet" in page   # C

    page = _page(server, monkeypatch, {A: {"signal": -50}}, both, NOW + 7200)
    assert "Connected clients (1)" in page and "Offline devices (1)" in page
    lost = page[page.index("Offline devices"):]
    assert "SF &lt;Panel&gt; 2" in lost and "2 h ago" in lost and "Poor (-80 dBm)" in lost
    assert "10.0.0.2" in lost and "SF Panel 1" not in lost

    # Its lease ran out and the add-on restarted: still known.
    server.SEEN = server.Seen(server.SEEN.path)
    page = _page(server, monkeypatch, {A: {}}, both[:1], NOW + 3 * 86400)
    assert "Offline devices (1)" in page and "3 days ago" in page

    # Back again.
    page = _page(server, monkeypatch, {A: {}, B: {}, C: {}}, both, NOW + 4 * 86400)
    assert "Connected clients (3)" in page and "Offline devices" not in page


def test_most_recently_lost_first(server: ModuleType, monkeypatch: pytest.MonkeyPatch) -> None:
    _page(server, monkeypatch, {A: {}, B: {}, C: {}}, [])
    _page(server, monkeypatch, {B: {}, C: {}}, [], NOW + 100)
    _page(server, monkeypatch, {B: {}}, [], NOW + 200)
    lost = _page(server, monkeypatch, {}, [], NOW + 300)
    lost = lost[lost.index("Offline devices (3)"):]
    assert lost.index("SF &lt;Panel&gt; 2") < lost.index("SF Panel 3") < lost.index("SF Panel 1")


def test_phones_are_forgotten_with_their_lease(server: ModuleType,
                                               monkeypatch: pytest.MonkeyPatch) -> None:
    lease = [_lease(PHONE, "10.0.0.9", "my-phone")]
    assert "my-phone" in _page(server, monkeypatch, {PHONE: {}}, lease)
    page = _page(server, monkeypatch, {}, lease, NOW + 60)
    assert "Offline devices (1)" in page and "my-phone" in page
    # The integration's list can not be read for a moment: nothing is thrown away.
    _page(server, monkeypatch, {}, [], NOW + 90, names={})
    assert server.SEEN.get("0a1b2c3d4e99")
    assert PHONE not in _page(server, monkeypatch, {}, [], NOW + 120)
    assert not server.SEEN.get("0a1b2c3d4e99")


def test_the_card_is_written_seldom(server: ModuleType) -> None:
    path = Path(server.SEEN.path)

    def saved() -> int:
        return int(json.loads(path.read_text())["0a1b2c3d4e01"]["at"])

    for sec, want in ((0, 0), (30, 0), (599, 0), (600, 600), (630, 600)):
        server.SEEN.update({A: {}}, [], NAMES, NOW + sec)
        assert saved() == NOW + want
    server.SEEN.update({}, [], NAMES, NOW + 660)              # it dropped off: written at once
    assert saved() == NOW + 630


@pytest.mark.parametrize("content", ["", "[]", '{"0a1b2c3d4e01": 5, "x": {"at": "y"}}'])
def test_damaged_file(server: ModuleType, tmp_path: Path, content: str) -> None:
    path = tmp_path / "bad.json"
    path.write_text(content)
    assert server.Seen(str(path)).data == {}
