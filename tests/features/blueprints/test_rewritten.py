"""A blueprint that Home Assistant rewrote (imported by hand) follows our releases; an edited one is kept."""
from __future__ import annotations

import inspect
from pathlib import Path

import pytest
from homeassistant.components.blueprint.models import Blueprint
from homeassistant.util.yaml import parse_yaml

from custom_components.sf.features.blueprints import install as bi
from custom_components.sf.features.blueprints.fingerprint import _fingerprint, fingerprint
from custom_components.sf.features.blueprints.shipped import FINGERPRINTS

BUNDLED = Path(__file__).resolve().parents[3] / "custom_components" / "sf" / "blueprints"
NAMES = ("grow_alerts.yaml", "smart_irrigation.yaml")
NEXT = "blueprint:\n  name: the next release\n  domain: automation\n"
FOLDERS = ("spider_farmer", "cobragt2000")


def rewritten(name: str, text: str | None = None) -> str:
    """What Home Assistant stores for an import: its own dump, with the source_url."""
    kw = {}
    if "schema" in inspect.signature(Blueprint.__init__).parameters:
        from homeassistant.components.blueprint.schemas import BLUEPRINT_SCHEMA
        kw["schema"] = BLUEPRINT_SCHEMA
    source = text or (BUNDLED / name).read_text(encoding="utf-8")
    blueprint = Blueprint(parse_yaml(source), expected_domain="automation", **kw)
    blueprint.update_metadata(source_url=f"https://github.com/cobragt2000/spider_farmer_bridge/blob/main/{name}")
    return blueprint.yaml()


@pytest.fixture
def release(tmp_path):
    """Install the next release; returns the notes."""
    source = tmp_path / "sf" / "blueprints"
    source.mkdir(parents=True)
    for name in NAMES:
        (source / name).write_text(NEXT, encoding="utf-8")
    return lambda: bi.install_bundled_blueprints(str(tmp_path / "sf"), str(tmp_path / "config"))


def put(tmp_path: Path, folder: str, name: str, text: str) -> Path:
    path = tmp_path / "config" / "blueprints" / "automation" / folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


@pytest.mark.parametrize("name", NAMES)
def test_the_bundled_version_is_listed(name):
    """A changed blueprint needs its fingerprint in shipped.py, or imported copies stop following."""
    assert _fingerprint((BUNDLED / name).read_text(encoding="utf-8")) in FINGERPRINTS[name]


@pytest.mark.parametrize("folder", FOLDERS)
@pytest.mark.parametrize("name", NAMES)
def test_a_rewritten_copy_is_updated(tmp_path, release, name, folder):
    text = rewritten(name)
    assert text != (BUNDLED / name).read_text(encoding="utf-8")
    path = put(tmp_path, folder, name, text)
    assert any(folder in note and name in note and note.startswith("updated") for note in release())
    assert path.read_text(encoding="utf-8") == NEXT
    assert release() == []


@pytest.mark.parametrize("folder", FOLDERS)
@pytest.mark.parametrize("name,old,new", [
    ("grow_alerts.yaml", "name: Spider Farmer - Grow Alerts", "name: Spider Farmer - Grow Alerts (DEV)"),
    ("smart_irrigation.yaml", "max: 95", "max: 90"),                      # a slider's range
    ("smart_irrigation.yaml", "minutes: 15", "minutes: 20"),              # a default
    ("smart_irrigation.yaml", "homeassistant.turn_off", "script.my_pump_off"),
    ("smart_irrigation.yaml", "'guard'", "'my_guard'"),                   # a template
])
def test_an_edited_copy_is_kept(tmp_path, release, folder, name, old, new):
    source = (BUNDLED / name).read_text(encoding="utf-8")
    assert old in source
    edited = rewritten(name, source.replace(old, new, 1))
    path = put(tmp_path, folder, name, edited)
    release()
    assert path.read_text(encoding="utf-8") == edited


@pytest.mark.parametrize("folder", FOLDERS)
@pytest.mark.parametrize("text", ["blueprint: [", "", "- a list\n", "blueprint:\n  input: 3\n", "a: &a [*a]\n"])
def test_an_unreadable_copy_is_kept(tmp_path, release, folder, text):
    path = put(tmp_path, folder, "smart_irrigation.yaml", text)
    release()
    assert path.read_text(encoding="utf-8") == text


def test_a_copy_with_own_comments_is_kept(tmp_path, release):
    text = "# my notes\n" + rewritten("smart_irrigation.yaml")
    path = put(tmp_path, "cobragt2000", "smart_irrigation.yaml", text)
    release()
    assert path.read_text(encoding="utf-8") == text


def test_the_import_folder_is_never_created_and_can_opt_out(tmp_path, release):
    release()
    folder = tmp_path / "config" / "blueprints" / "automation" / "cobragt2000"
    assert not folder.exists()
    text = rewritten("smart_irrigation.yaml")
    path = put(tmp_path, "cobragt2000", "smart_irrigation.yaml", text)
    (folder / "smart_irrigation.yaml.disabled").touch()
    assert release() == []
    assert path.read_text(encoding="utf-8") == text
    assert not (folder / "grow_alerts.yaml").exists()


def test_the_selector_defaults_of_home_assistant_do_not_matter():
    """Older versions filled them in, and made a list of the filter."""
    head = "blueprint:\n  name: x\n  domain: automation\n  input:\n    pump:\n      selector:\n        entity:\n"
    ours = head + "          filter:\n            domain: switch\n"
    old = head + "          filter:\n          - domain:\n            - switch\n          multiple: false\n          reorder: false\n"
    edited = head + "          filter:\n          - domain:\n            - switch\n          multiple: true\n"
    assert fingerprint(ours) == fingerprint(old) != fingerprint(edited)
