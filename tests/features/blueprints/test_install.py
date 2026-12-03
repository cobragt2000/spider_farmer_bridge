"""The bundled-blueprint installer (port of baseline tests/test_blueprints_install.py + fixes).

Behaviour kept: an edited copy is never overwritten, writes are atomic, the installer never raises.
New: every shipped version is recognised when ``.installed.json`` is lost, and a
``grow_alerts.yaml.disabled`` file next to the blueprint opts out of the installation.
"""
from __future__ import annotations

import hashlib
import logging
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from custom_components.sf.features.blueprints import install as bi
from custom_components.sf.features.blueprints.shipped import SHIPPED, SHIPPED_SHA256

ROOT = Path(__file__).resolve().parents[3]
DST = ("blueprints", "automation", "spider_farmer", "grow_alerts.yaml")
NOTE = os.path.join(*DST)
BUNDLED = ROOT / "custom_components" / "sf" / "blueprints" / "grow_alerts.yaml"
UPSTREAM_GIT = ROOT.parent / "spider_farmer_bridge"
GIT_PATHS = ("custom_components/sf/blueprints/grow_alerts.yaml",
             "blueprints/automation/spider_farmer/grow_alerts.yaml")


def _version(n: str) -> str:
    return ("blueprint:\n  name: Spider Farmer - Grow Alerts\n"
            "  source_url: https://github.com/cobragt2000/spider_farmer_bridge/blob/main/"
            f"custom_components/sf/blueprints/grow_alerts.yaml\n# version {n}\n")


@pytest.fixture
def dirs(tmp_path):
    integration = tmp_path / "custom_components" / "sf"
    (integration / "blueprints").mkdir(parents=True)
    config = tmp_path / "config"
    config.mkdir()

    def ship(text: str, known: frozenset[str] = SHIPPED_SHA256) -> list[str]:
        """Ship ``text`` as the bundled blueprint and run the installer."""
        (integration / "blueprints" / "grow_alerts.yaml").write_text(text, encoding="utf-8")
        return bi.install_bundled_blueprints(str(integration), str(config), known)

    return ship, config / os.path.join(*DST)


def _leftovers(dst: Path) -> list[str]:
    return [n for n in os.listdir(dst.parent) if n.endswith(".tmp")]


# ── baseline behaviour ───────────────────────────────────────────────────────


def test_edited_copy_is_never_overwritten(dirs, caplog):
    ship, dst = dirs
    caplog.set_level(logging.INFO, logger=bi.__name__)
    assert ship(_version("1")) == [f"installed {NOTE}"]
    assert ship(_version("1")) == []                          # restart, nothing changed
    assert ship(_version("2")) == [f"updated {NOTE}"]         # untouched copy follows the release
    dst.write_text(_version("2") + "# my edit\n", encoding="utf-8")
    assert ship(_version("2")) == []                          # restart: the edit survives
    assert not [r for r in caplog.records if "left as is" in r.getMessage()]
    assert ship(_version("3")) == []                          # new release: still kept, and said so
    assert dst.read_text(encoding="utf-8").endswith("# my edit\n")
    kept = [r for r in caplog.records if "left as is" in r.getMessage()]
    assert len(kept) == 1 and kept[0].levelno == logging.INFO
    ship(_version("3"))                                       # told once per release (record)
    ship(_version("3"))
    assert len([r for r in caplog.records if "left as is" in r.getMessage()]) == 1
    dst.unlink()                                              # delete it to get the bundled one again
    assert ship(_version("3")) == [f"installed {NOTE}"]
    assert dst.read_text(encoding="utf-8") == _version("3")


def test_corrupt_record_never_leads_to_overwriting(dirs):
    ship, dst = dirs
    ship(_version("1"))
    dst.write_text(_version("1") + "# my edit\n", encoding="utf-8")
    (dst.parent / ".installed.json").write_text("{not json", encoding="utf-8")
    assert ship(_version("2")) == []
    assert dst.read_text(encoding="utf-8").endswith("# my edit\n")


def test_copies_from_before_the_record_existed(dirs):
    """An unedited copy of a shipped version is updated without a record; an edited one is kept."""
    ship, dst = dirs
    legacy = _version("3.20.51")
    known = frozenset({hashlib.sha256(legacy.encode()).hexdigest()})
    dst.parent.mkdir(parents=True)
    dst.write_text(legacy, encoding="utf-8")
    assert ship(_version("new"), known) == [f"updated {NOTE}"]
    (dst.parent / ".installed.json").unlink(missing_ok=True)
    dst.write_text(legacy + "# my edit\n", encoding="utf-8")
    assert ship(_version("newer"), known) == []
    assert dst.read_text(encoding="utf-8").endswith("# my edit\n")


def test_update_is_atomic_and_never_raises(dirs, monkeypatch):
    ship, dst = dirs
    ship(_version("1"))
    inode = dst.stat().st_ino
    assert ship(_version("2")) == [f"updated {NOTE}"]
    assert dst.stat().st_ino != inode                         # replaced, not rewritten in place
    assert _leftovers(dst) == []

    def boom(*_args, **_kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(os, "replace", boom)
    assert ship(_version("3")) == []                          # no exception
    assert dst.read_text(encoding="utf-8") == _version("2")   # old copy intact
    assert _leftovers(dst) == []


def test_record_format_is_the_baselines(dirs):
    ship, dst = dirs
    ship(_version("1"))
    record = (dst.parent / ".installed.json").read_text(encoding="utf-8")
    sha = hashlib.sha256(_version("1").encode()).hexdigest()
    assert record == '{\n  "grow_alerts.yaml": {\n    "sha256": "' + sha + '"\n  }\n}\n'


# ── shipped versions (lost .installed.json) ──────────────────────────────────


def test_bundled_blueprint_is_recognised():
    """The bundled blueprint's own hash is in the installer's shipped-hash list."""
    assert hashlib.sha256(BUNDLED.read_bytes()).hexdigest() in SHIPPED_SHA256
    assert "800487a765b6a8f2f5c71d1a8ba3517013d5d55140f8f2a6fdc7979fcd45ee85" in SHIPPED_SHA256
    assert len(SHIPPED) == len(SHIPPED_SHA256)


def test_shipped_list_matches_git_history():
    """Every blob the baseline's history ever held at the two blueprint paths is recognised."""
    git = shutil.which("git")
    if git is None or not (UPSTREAM_GIT / ".git").exists():
        pytest.skip("baseline git history not available")
    commits = subprocess.run(
        [git, "-C", str(UPSTREAM_GIT), "log", "--all", "--format=%H", "--", "*grow_alerts.yaml"],
        capture_output=True, text=True, check=True).stdout.split()
    if not commits:
        pytest.skip("baseline git history has no blueprint commits")
    seen: set[str] = set()
    for commit in commits:
        for path in GIT_PATHS:
            res = subprocess.run([git, "-C", str(UPSTREAM_GIT), "show", f"{commit}:{path}"],
                                 capture_output=True, check=False)
            if res.returncode == 0:
                seen.add(hashlib.sha256(res.stdout).hexdigest())
    assert seen <= SHIPPED_SHA256, sorted(seen - SHIPPED_SHA256)


@pytest.mark.parametrize("sha", sorted(SHIPPED_SHA256 - {
    "f67823f22c116edbc98b7cc066e13034b3d891f32c1f3d0b488cb9cb96ad262e",
    "800487a765b6a8f2f5c71d1a8ba3517013d5d55140f8f2a6fdc7979fcd45ee85"}))
def test_lost_record_newer_versions_are_still_updated(dirs, sha):
    """Baseline: a 3.20.52+ copy without a record counted as edited forever. Now it is updated."""
    ship, dst = dirs
    old = f"# pretend content of {sha}\n"
    dst.parent.mkdir(parents=True)
    dst.write_text(old, encoding="utf-8")
    known = frozenset({hashlib.sha256(old.encode()).hexdigest()})
    assert ship(_version("next"), known) == [f"updated {NOTE}"]
    assert dst.read_text(encoding="utf-8") == _version("next")


def test_lost_record_with_the_real_shipped_file(dirs):
    """The real shipped blueprint, present without a record: identical -> adopted when the
    bundled one changes (no ``.installed.json`` needed)."""
    ship, dst = dirs
    dst.parent.mkdir(parents=True)
    shutil.copyfile(BUNDLED, dst)
    assert ship(_version("rewrite+1")) == [f"updated {NOTE}"]


# ── opt-out ──────────────────────────────────────────────────────────────────


def test_opt_out_marker_stops_installing(dirs):
    ship, dst = dirs
    assert ship(_version("1")) == [f"installed {NOTE}"]
    dst.rename(str(dst) + ".disabled")                        # "rename it to switch it off"
    assert ship(_version("1")) == []
    assert ship(_version("2")) == []
    assert not dst.exists()
    os.unlink(str(dst) + ".disabled")                         # remove the marker: back again
    assert ship(_version("2")) == [f"installed {NOTE}"]


def test_opt_out_marker_leaves_an_existing_copy_alone(dirs):
    ship, dst = dirs
    ship(_version("1"))
    Path(str(dst) + ".disabled").write_text("", encoding="utf-8")
    assert ship(_version("2")) == []
    assert dst.read_text(encoding="utf-8") == _version("1")
