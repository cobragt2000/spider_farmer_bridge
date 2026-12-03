"""Files of a time-lapse instance: sessions, frames, sidecar, retention, path guards.

Pure filesystem helpers (no Home Assistant import); every caller runs them in the executor.
Layout (contract ``timelapse_media``): ``<root>/<YYYYMMDD-HHMMSS>/`` holds the
frames ``<YYYYMMDD-HHMMSS>.jpg``, the ``_env.jsonl`` sidecar and exported ``*.mp4`` files.

Changes against the original code:
- Every lister and resolver only accepts our own timestamp-named session folders
  (:func:`is_session`). The original code checked that only in clear and retention; ``list_sessions``
  returned any sub-folder with JPEGs, so a storage root such as ``/media`` listed foreign folders
  and a resume could capture into one (M6).
- Retention also removes the sidecar lines of deleted frames, old exports, the sidecar of a
  session without frames and the then empty folder (original swept ``.jpg`` only, M7).
"""
from __future__ import annotations

import contextlib
import json
import os
import re
from collections.abc import Iterable, Mapping
from typing import Any

FRAME_EXT = ".jpg"
VIDEO_EXT = ".mp4"
ENV_FILE = "_env.jsonl"
SESSION_FMT = "%Y%m%d-%H%M%S"
# Our session folders are named by the capture timestamp.
SESSION_RE = re.compile(r"^\d{8}-\d{6}$")
_WRITE_TEST = ".sf_tl_write_test"


def safe_segment(name: str) -> bool:
    """One path segment without separators or traversal."""
    return bool(name) and name not in (".", "..") and "/" not in name and "\\" not in name


def is_session(name: str | None) -> bool:
    """A session folder name this integration creates."""
    return bool(name) and SESSION_RE.match(str(name)) is not None


def _session_dirs(root: str) -> list[str]:
    try:
        names = os.listdir(root)
    except OSError:
        return []
    return [n for n in names if is_session(n) and os.path.isdir(os.path.join(root, n))]


def _frames_in(sdir: str) -> list[str]:
    try:
        return sorted(fn for fn in os.listdir(sdir) if fn.endswith(FRAME_EXT))
    except OSError:
        return []


# ── listing ─────────────────────────────────────────────────────────────────


def list_sessions(root: str) -> list[dict[str, Any]]:
    """Sessions newest first with frame count, size and time span."""
    out: list[dict[str, Any]] = []
    if not os.path.isdir(root):
        return out
    for session in sorted(_session_dirs(root), reverse=True):
        sdir = os.path.join(root, session)
        frames = _frames_in(sdir)
        if not frames:
            continue
        total = 0
        for fn in frames:
            with contextlib.suppress(OSError):
                total += os.path.getsize(os.path.join(sdir, fn))
        out.append({"session": session, "frames": len(frames), "bytes": total,
                    "first": frames[0][: -len(FRAME_EXT)], "last": frames[-1][: -len(FRAME_EXT)]})
    return out


def list_frames(root: str, session: str) -> list[str]:
    """Sorted frame names of one of our sessions."""
    if not is_session(session):
        return []
    sdir = os.path.join(root, session)
    if not os.path.isdir(sdir):
        return []
    return _frames_in(sdir)


def read_env(root: str, session: str) -> dict[str, dict[str, Any]]:
    """stamp -> readings from the session sidecar."""
    if not is_session(session):
        return {}
    out: dict[str, dict[str, Any]] = {}
    try:
        with open(os.path.join(root, session, ENV_FILE), encoding="utf-8") as f:
            for line in f:
                try:
                    d = json.loads(line)
                    s = d.pop("stamp", None)
                    if s:
                        out[s] = d
                except (ValueError, AttributeError):
                    continue
    except OSError:
        pass
    return out


# ── writing ─────────────────────────────────────────────────────────────────


def write_frame(session_dir: str, fname: str, content: bytes) -> None:
    """Atomic frame write through a ``.part`` file."""
    os.makedirs(session_dir, exist_ok=True)
    path = os.path.join(session_dir, fname)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(content)
    os.replace(tmp, path)


def write_env(session_dir: str, stamp: str, readings: Mapping[str, Any]) -> None:
    """Append one frame's readings to the sidecar; format ``{"stamp": …, **readings}``."""
    try:
        os.makedirs(session_dir, exist_ok=True)
        with open(os.path.join(session_dir, ENV_FILE), "a", encoding="utf-8") as f:
            f.write(json.dumps({"stamp": stamp, **readings}) + "\n")
    except OSError:
        pass


# ── deleting ────────────────────────────────────────────────────────────────


def _is_sf_artifact(name: str) -> bool:
    """A file the integration writes inside a session folder."""
    return (name.endswith(FRAME_EXT) or name.endswith(FRAME_EXT + ".part")
            or name == ENV_FILE or name.endswith(VIDEO_EXT))


def _rmdir_if_empty(path: str) -> None:
    try:
        if not os.listdir(path):
            os.rmdir(path)
    except OSError:
        pass


def clear_frames(root: str) -> int:
    """Remove our session folders' artifacts; anything else stays.

    Returns the number of frames removed. A session folder goes only once it is empty.
    """
    removed = 0
    for name in _session_dirs(root) if os.path.isdir(root) else []:
        sdir = os.path.join(root, name)
        try:
            files = os.listdir(sdir)
        except OSError:
            continue
        for fn in files:
            if not _is_sf_artifact(fn):
                continue
            try:
                os.remove(os.path.join(sdir, fn))
                if fn.endswith(FRAME_EXT):
                    removed += 1
            except OSError:
                pass
        _rmdir_if_empty(sdir)
    return removed


def _prune_env(sdir: str, keep: Iterable[str]) -> None:
    """Drop sidecar lines whose frame is gone; drop the sidecar when nothing is left."""
    path = os.path.join(sdir, ENV_FILE)
    if not os.path.isfile(path):
        return
    stamps = {fn[: -len(FRAME_EXT)] for fn in keep}
    if not stamps:
        with contextlib.suppress(OSError):
            os.remove(path)
        return
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.readlines()
    except OSError:
        return
    kept: list[str] = []
    for line in lines:
        try:
            stamp = json.loads(line).get("stamp")
        except (ValueError, AttributeError):
            continue                       # unreadable lines are skipped by read_env too
        if stamp in stamps:
            kept.append(line if line.endswith("\n") else line + "\n")
    if len(kept) == len(lines):
        return
    tmp = path + ".part"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            f.writelines(kept)
        os.replace(tmp, path)
    except OSError:
        pass


def sweep_retention(root: str, retention_days: float, now: float) -> int:
    """Delete our frames older than ``retention_days`` (mtime).

    Baseline removed old ``.jpg`` files only, so the sidecar kept every session
    folder forever (M7). Here a session also loses the sidecar lines of deleted frames;
    a session without frames loses its sidecar, and a folder left empty is removed. Exported
    videos are never touched (the option is "Keep frames for (days)"; an export is how a grow is
    kept once its frames rotate out), and neither are non-SF files: either keeps the
    folder. Returns the frames removed.
    """
    if not os.path.isdir(root):
        return 0
    cutoff = now - float(retention_days) * 86400.0
    removed = 0
    for session in _session_dirs(root):
        sdir = os.path.join(root, session)
        try:
            names = os.listdir(sdir)
        except OSError:
            continue
        frames: list[str] = []
        touched = False
        for fn in names:
            if not fn.endswith(FRAME_EXT):
                continue
            fp = os.path.join(sdir, fn)
            try:
                old = os.path.getmtime(fp) < cutoff
                if old:
                    os.remove(fp)
                    touched = True
                    removed += 1
            except OSError:
                old = False
            if not old:
                frames.append(fn)
        if touched or not frames:
            _prune_env(sdir, frames)
        _rmdir_if_empty(sdir)
    return removed


# ── resolving (HTTP view) ───────────────────────────────────────────────────


def resolve_media(root: str, session: str, name: str, exts: tuple[str, ...]) -> str | None:
    """Real path of a frame/video inside the root, or None."""
    if not (is_session(session) and safe_segment(name)):
        return None
    if not any(name.endswith(e) for e in exts):
        return None
    real_root = os.path.realpath(root)
    real_path = os.path.realpath(os.path.join(root, session, name))
    if not (real_path == real_root or real_path.startswith(real_root + os.sep)):
        return None
    return real_path if os.path.isfile(real_path) else None


def resolve_frame(root: str, session: str, name: str) -> str | None:
    return resolve_media(root, session, name, (FRAME_EXT,))


def resolve_video(root: str, session: str, name: str) -> str | None:
    return resolve_media(root, session, name, (VIDEO_EXT,))


def safe_mp4_name(name: str | None) -> str | None:
    """User export name -> one safe ``.mp4`` file name."""
    if not name:
        return None
    base = re.sub(r"[^A-Za-z0-9._-]", "_", str(name)).strip("._") or "timelapse"
    if not base.lower().endswith(VIDEO_EXT):
        base += VIDEO_EXT
    return base if safe_segment(base) else None


# ── storage folder validation ─────────────


def normalize_dir(raw: str) -> str:
    """Trim and normalise a user-entered storage path."""
    p = (raw or "").strip()
    return os.path.normpath(p) if p else ""


def is_blocked_dir(path: str, blocked_roots: Iterable[str]) -> bool:
    """Web-served roots (``/config/www`` …, any ``www`` segment) are refused."""
    norm = (path or "").replace("\\", "/").rstrip("/").lower()
    if not norm:
        return True
    for b in blocked_roots:
        bb = b.replace("\\", "/").rstrip("/").lower()
        if norm == bb or norm.startswith(bb + "/"):
            return True
    return "www" in norm.split("/")


def dir_writable(path: str) -> bool:
    """Create the folder if needed and prove a write works."""
    try:
        os.makedirs(path, exist_ok=True)
        test = os.path.join(path, _WRITE_TEST)
        with open(test, "w", encoding="utf-8") as f:
            f.write("ok")
        os.remove(test)
        return True
    except OSError:
        return False
