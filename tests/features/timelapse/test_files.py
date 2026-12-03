"""Session folders, frames, sidecar, retention and path guards (baseline tests/test_timelapse.py)."""
from __future__ import annotations

import json
import os
import time

import pytest

from custom_components.sf.const import TIMELAPSE_BLOCKED_ROOTS
from custom_components.sf.features.timelapse import files

S1 = "20260101-090000"
S2 = "20260102-090000"
ENV_LINE = "_env.jsonl"


def _touch(path, data: bytes = b"x", age_days: float = 0.0) -> str:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    if age_days:
        past = time.time() - age_days * 86400
        os.utime(path, (past, past))
    return str(path)


# ── storage path validation (security) ──────────────────────────────────────


@pytest.mark.parametrize("path", ["/config/www", "/config/www/timelapse", "/www", "/www/sub",
                                  "/some/www", "/config/www/", ""])
def test_blocked_dirs_rejected(path):
    assert files.is_blocked_dir(files.normalize_dir(path) or path, TIMELAPSE_BLOCKED_ROOTS)


@pytest.mark.parametrize("path", ["/media/sf_timelapse", "/share/sf_timelapse",
                                  "/config/sf_timelapse", "/config/sf/timelapse",
                                  "/data/grow/frames"])
def test_secure_dirs_allowed(path):
    assert not files.is_blocked_dir(files.normalize_dir(path), TIMELAPSE_BLOCKED_ROOTS)


def test_normalize_strips_and_cleans():
    assert files.normalize_dir("  /media/sf_timelapse/  ") == "/media/sf_timelapse"
    assert files.normalize_dir("") == ""


def test_dir_writable(tmp_path):
    d = str(tmp_path / "tl")
    assert files.dir_writable(d) is True
    assert os.path.isdir(d)
    assert ".sf_tl_write_test" not in os.listdir(d)


# ── resolution (traversal guard) ────────────────────────────────────────────


def test_resolve_frame_guards_traversal(tmp_path):
    root = str(tmp_path)
    _touch(tmp_path / S1 / "20260101-000000.jpg")
    assert files.resolve_frame(root, S1, "20260101-000000.jpg")
    assert files.resolve_frame(root, "..", "20260101-000000.jpg") is None
    assert files.resolve_frame(root, S1, "../../etc/passwd") is None
    assert files.resolve_frame(root, S1 + "/..", "20260101-000000.jpg") is None
    assert files.resolve_frame(root, S1, "not_a_frame.txt") is None
    assert files.resolve_frame(root, S1, "missing.jpg") is None


def test_safe_mp4_name_and_resolve_video(tmp_path):
    assert files.safe_mp4_name("my grow!!") == "my_grow.mp4"
    assert files.safe_mp4_name("clip.mp4") == "clip.mp4"
    assert files.safe_mp4_name("../evil") == "evil.mp4"
    assert files.safe_mp4_name("") is None
    root = str(tmp_path)
    _touch(tmp_path / S1 / "v.mp4")
    assert files.resolve_video(root, S1, "v.mp4")
    assert files.resolve_video(root, S1, "v.jpg") is None
    assert files.resolve_video(root, "..", "v.mp4") is None
    assert files.resolve_frame(root, S1, "v.mp4") is None


def test_resolve_refuses_symlink_out_of_root(tmp_path):
    outside = tmp_path / "outside"
    _touch(outside / "secret.jpg")
    root = tmp_path / "root"
    (root / S1).mkdir(parents=True)
    os.symlink(outside / "secret.jpg", root / S1 / "link.jpg")
    assert files.resolve_frame(str(root), S1, "link.jpg") is None


# ── listing ─────────────────────────────────────────────────────────────────


def test_list_sessions_and_frames(tmp_path):
    root = str(tmp_path)
    for name in ("20260101-090000.jpg", "20260101-090500.jpg", "junk.txt"):
        _touch(tmp_path / S1 / name)
    sessions = files.list_sessions(root)
    assert sessions == [{"session": S1, "frames": 2, "bytes": 2,
                         "first": "20260101-090000", "last": "20260101-090500"}]
    assert files.list_frames(root, S1) == ["20260101-090000.jpg", "20260101-090500.jpg"]


def test_list_sessions_newest_first_and_skips_empty(tmp_path):
    _touch(tmp_path / S1 / "a.jpg")
    _touch(tmp_path / S2 / "b.jpg")
    (tmp_path / "20260103-000000").mkdir()
    assert [s["session"] for s in files.list_sessions(str(tmp_path))] == [S2, S1]
    assert files.list_sessions(str(tmp_path / "missing")) == []


def test_listers_ignore_foreign_folders(tmp_path):
    """Fix M6: a storage root like /media lists only our own timestamp folders."""
    _touch(tmp_path / S1 / "20260101-090000.jpg")
    _touch(tmp_path / "zz_holiday_photos" / "beach.jpg")      # sorts after our sessions
    _touch(tmp_path / "2026" / "img.jpg")
    _touch(tmp_path / "zz_holiday_photos" / ENV_LINE, b'{"stamp": "x", "temp": "1"}\n')
    root = str(tmp_path)
    assert [s["session"] for s in files.list_sessions(root)] == [S1]
    assert files.list_frames(root, "zz_holiday_photos") == []
    assert files.read_env(root, "zz_holiday_photos") == {}
    assert files.resolve_frame(root, "zz_holiday_photos", "beach.jpg") is None


# ── sidecar ─────────────────────────────────────────────────────────────────


def test_env_sidecar_roundtrip(tmp_path):
    sdir = str(tmp_path / S1)
    files.write_env(sdir, "20260101-120000", {"temp": "70°F", "vpd": "1.1kPa"})
    files.write_env(sdir, "20260101-120500", {"temp": "71°F"})
    env = files.read_env(str(tmp_path), S1)
    assert env == {"20260101-120000": {"temp": "70°F", "vpd": "1.1kPa"},
                   "20260101-120500": {"temp": "71°F"}}
    with open(os.path.join(sdir, ENV_LINE), encoding="utf-8") as f:
        assert json.loads(f.readline()) == {"stamp": "20260101-120000", "temp": "70°F",
                                            "vpd": "1.1kPa"}


def test_write_frame_is_atomic(tmp_path):
    files.write_frame(str(tmp_path / S1), "a.jpg", b"data")
    assert os.listdir(tmp_path / S1) == ["a.jpg"]


# ── clear ───────────────────────────────────────────────────────────────────


def test_clear_frames_only_touches_sf_artifacts(tmp_path):
    sess = tmp_path / S1
    for n in ("20260101-000000.jpg", "20260101-000005.jpg", ENV_LINE, "timelapse_export.mp4"):
        _touch(sess / n)
    _touch(sess / "notes.txt")
    _touch(tmp_path / "important.txt")
    _touch(tmp_path / "my_photos" / "vacation.jpg")
    assert files.clear_frames(str(tmp_path)) == 2
    assert sorted(os.listdir(sess)) == ["notes.txt"]
    assert os.path.exists(tmp_path / "important.txt")
    assert os.path.exists(tmp_path / "my_photos" / "vacation.jpg")


def test_clear_frames_removes_empty_session_folder(tmp_path):
    _touch(tmp_path / "20260303-101112" / "20260303-101112.jpg")
    assert files.clear_frames(str(tmp_path)) == 1
    assert not os.path.exists(tmp_path / "20260303-101112")
    assert os.path.isdir(tmp_path)


# ── retention ───────────────────────────────────────────────────────────────


def test_retention_deletes_old_frames(tmp_path):
    old = _touch(tmp_path / S1 / "old.jpg", age_days=10)
    new = _touch(tmp_path / S1 / "new.jpg")
    assert files.sweep_retention(str(tmp_path), 7, time.time()) == 1
    assert not os.path.exists(old)
    assert os.path.exists(new)


def test_retention_only_touches_sf_session_folders(tmp_path):
    sf_old = _touch(tmp_path / S1 / "20260101-000000.jpg", age_days=30)
    user_jpg = _touch(tmp_path / "my_photos" / "vacation.jpg", age_days=30)
    root_jpg = _touch(tmp_path / "loose.jpg", age_days=30)
    files.sweep_retention(str(tmp_path), 7, time.time())
    assert not os.path.exists(sf_old)
    assert os.path.exists(user_jpg) and os.path.exists(root_jpg)


def test_retention_removes_sidecar_and_empty_folders(tmp_path):
    """Fix M7: an expired session without exports disappears (baseline kept _env.jsonl)."""
    _touch(tmp_path / S1 / "20260101-090000.jpg", age_days=30)
    _touch(tmp_path / S1 / ENV_LINE, b'{"stamp": "20260101-090000", "temp": "70"}\n', age_days=30)
    files.sweep_retention(str(tmp_path), 7, time.time())
    assert not os.path.exists(tmp_path / S1)


def test_retention_never_deletes_exports(tmp_path):
    """AUDIT-H5: exports are kept like in the baseline; the sidecar of the swept frames goes."""
    _touch(tmp_path / S1 / "20260101-090000.jpg", age_days=30)
    _touch(tmp_path / S1 / ENV_LINE, b'{"stamp": "20260101-090000", "temp": "70"}\n', age_days=30)
    _touch(tmp_path / S1 / "timelapse_20260101-090000.mp4", age_days=30)
    files.sweep_retention(str(tmp_path), 7, time.time())
    assert os.listdir(tmp_path / S1) == ["timelapse_20260101-090000.mp4"]


def test_retention_prunes_sidecar_lines_and_keeps_exports(tmp_path):
    _touch(tmp_path / S1 / "20260101-090000.jpg", age_days=30)
    _touch(tmp_path / S1 / "20260101-090500.jpg")
    lines = [{"stamp": "20260101-090000", "temp": "1"}, {"stamp": "20260101-090500", "temp": "2"}]
    _touch(tmp_path / S1 / ENV_LINE, "".join(json.dumps(x) + "\n" for x in lines).encode())
    _touch(tmp_path / S1 / "old.mp4", age_days=30)
    _touch(tmp_path / S1 / "new.mp4")
    files.sweep_retention(str(tmp_path), 7, time.time())
    assert sorted(os.listdir(tmp_path / S1)) == ["20260101-090500.jpg", ENV_LINE, "new.mp4",
                                                 "old.mp4"]
    assert files.read_env(str(tmp_path), S1) == {"20260101-090500": {"temp": "2"}}


def test_retention_keeps_session_with_user_file(tmp_path):
    _touch(tmp_path / S1 / "20260101-090000.jpg", age_days=30)
    _touch(tmp_path / S1 / "notes.txt", age_days=30)
    files.sweep_retention(str(tmp_path), 7, time.time())
    assert os.listdir(tmp_path / S1) == ["notes.txt"]
