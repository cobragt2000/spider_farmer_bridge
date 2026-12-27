"""Copy the bundled blueprints into ``config/blueprints`` so Home Assistant can load them.

Home Assistant only loads blueprints from ``config/blueprints/<domain>/``, not from a custom
integration's folder, so setup copies ours there. Kept from
the original code:

- the destination ``blueprints/automation/spider_farmer/grow_alerts.yaml`` and the record
  ``.installed.json`` beside it, ``{file_name: {sha256, kept_for?}}``;
- a copy the user edited is never overwritten; only a file that is still exactly what the
  integration wrote is replaced;
- atomic writes (temp file + ``os.replace``, keeping the file mode);
- never raises, returns human notes for the log.

Changed ("Grow Alerts installer"):

- Every version the original code ever shipped is recognised (``shipped.py``), so an unedited copy from
  3.20.52 or later is still updated when ``.installed.json`` is lost (the original code knew only 3.20.49-3.20.51).
- A copy that Home Assistant itself rewrote (imported by hand, or saved over its websocket) is not taken for an
  edited one: ``fingerprint.py`` compares what the blueprint says. Hand-imported copies live in their own folder,
  ``blueprints/automation/cobragt2000/``; those that exist there are updated too, never created.
- Opt-out: a file named ``grow_alerts.yaml.disabled`` next to the blueprint (for example the
  blueprint itself, renamed) stops the installer from writing or updating ``grow_alerts.yaml``. The original code reinstalled a deleted blueprint on every start, with no way to stop it. Deleting the file
  still means "give me the bundled one again" log message says.
- No module-level lock or "announced" set (no module-level mutable state): setup runs once per
  entry, and the ``kept_for`` record already limits the "left as is" message to once per version.

All functions do blocking file I/O and must run in an executor.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
import stat
import tempfile
from typing import Any, Final

from .fingerprint import fingerprint
from .shipped import FINGERPRINTS, SHIPPED_IRRIGATION_SHA256, SHIPPED_SHA256

_LOGGER = logging.getLogger(__name__)

# Bundled source (inside the integration) -> destination under config/blueprints.
BLUEPRINTS: Final = (
    ("grow_alerts.yaml", ("automation", "spider_farmer", "grow_alerts.yaml")),
    ("smart_irrigation.yaml", ("automation", "spider_farmer", "smart_irrigation.yaml")),
)
# Hashes of the earlier shipped versions of each blueprint other than Grow Alerts (whose
# list is the ``known`` argument). Each file is checked only against its own list.
KNOWN_BY_SOURCE: Final = {
    "smart_irrigation.yaml": SHIPPED_IRRIGATION_SHA256,
}
IMPORT_FOLDER: Final = "cobragt2000"    # where Home Assistant puts a blueprint imported from our repository
RECORD_NAME: Final = ".installed.json"
OPT_OUT_SUFFIX: Final = ".disabled"


def install_bundled_blueprints(integration_dir: str, config_dir: str,
                               known: frozenset[str] = SHIPPED_SHA256) -> list[str]:
    """Install or update each bundled blueprint. Executor only; never raises.

    ``known`` holds the hashes of every Grow Alerts version the integration ever wrote; an
    unedited copy of one of them is still ours to update when the record is missing. The other
    blueprints use their own lists (``KNOWN_BY_SOURCE``).
    """
    notes: list[str] = []
    for src_name, dst_parts in BLUEPRINTS:
        for step in (_install_one, _update_imported):
            try:
                note = step(integration_dir, config_dir, src_name, dst_parts,
                            KNOWN_BY_SOURCE.get(src_name, known))
            except Exception:  # best effort, never break setup
                _LOGGER.debug("blueprint install failed for %s", src_name, exc_info=True)
                continue
            if note:
                notes.append(note)
    return notes


def _only_rewritten(src_name: str, text: str) -> bool:
    """One of our versions, rewritten by Home Assistant but not edited."""
    return fingerprint(text) in FINGERPRINTS.get(src_name, frozenset())


def _update_imported(integration_dir: str, config_dir: str, src_name: str,
                     dst_parts: tuple[str, ...], known: frozenset[str]) -> str | None:
    """Update a copy the user imported by hand, unless it was edited."""
    rel = os.path.join("blueprints", dst_parts[0], IMPORT_FOLDER, dst_parts[-1])
    dst = os.path.join(config_dir, rel)
    if not os.path.isfile(dst) or os.path.exists(dst + OPT_OUT_SUFFIX):
        return None
    content, existing = _read(os.path.join(integration_dir, "blueprints", src_name)), _read(dst)
    if existing == content or not (sha256(existing) in known or _only_rewritten(src_name, existing)):
        return None
    _atomic_write(dst, content)
    return f"updated {rel}"


def _install_one(integration_dir: str, config_dir: str, src_name: str,
                 dst_parts: tuple[str, ...], known: frozenset[str]) -> str | None:
    src = os.path.join(integration_dir, "blueprints", src_name)
    dst = os.path.join(config_dir, "blueprints", *dst_parts)
    rel = os.path.join("blueprints", *dst_parts)
    name = dst_parts[-1]
    record_path = os.path.join(os.path.dirname(dst), RECORD_NAME)

    if os.path.exists(dst + OPT_OUT_SUFFIX):
        _LOGGER.debug("blueprint %s not installed: %s%s exists", rel, rel, OPT_OUT_SUFFIX)
        return None
    try:
        content = _read(src)
    except OSError as exc:
        _LOGGER.debug("blueprint source unreadable (%s): %s", src, exc)
        return None
    shipped = sha256(content)

    try:
        existing: str | None = _read(dst)
    except FileNotFoundError:
        existing = None
    except OSError as exc:
        _LOGGER.debug("blueprint destination unreadable (%s): %s", dst, exc)
        return None

    record = _load_record(record_path)
    entry: dict[str, Any] = record[name] if isinstance(record.get(name), dict) else {}

    if existing is not None:
        current = sha256(existing)
        if current == shipped:
            if entry.get("sha256") != shipped:  # adopt an identical copy
                record[name] = {"sha256": shipped}
                _save_record(record_path, record)
            return None
        if (current != entry.get("sha256") and current not in known
                and not _only_rewritten(src_name, existing)):
            # Edited since we wrote it (or never ours): leave it alone and say so once per
            # bundled version.
            if entry.get("sha256") != shipped and entry.get("kept_for") != shipped:
                _LOGGER.info(
                    "Spider Farmer Bridge: %s differs from the copy the integration installed "
                    "(edited?), so it was left as is and this version's blueprint was not "
                    "installed. Delete the file and restart to get the bundled one.",
                    rel,
                )
                record[name] = {**entry, "kept_for": shipped}
                _save_record(record_path, record)
            return None

    try:
        _atomic_write(dst, content)
    except OSError as exc:
        _LOGGER.debug("could not write blueprint (%s): %s", dst, exc)
        return None
    record[name] = {"sha256": shipped}
    _save_record(record_path, record)
    return f"{'updated' if existing is not None else 'installed'} {rel}"


def _read(path: str) -> str:
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _load_record(path: str) -> dict[str, Any]:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _save_record(path: str, record: dict[str, Any]) -> None:
    try:
        _atomic_write(path, json.dumps(record, indent=2, sort_keys=True) + "\n")
    except OSError as exc:
        _LOGGER.debug("could not write blueprint record (%s): %s", path, exc)


def _atomic_write(path: str, text: str) -> None:
    """Temp file in the same folder + ``os.replace``. The temp name starts with a dot and
    does not end in ``.yaml``, so Home Assistant never loads it."""
    directory = os.path.dirname(path)
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".sf-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(text.encode("utf-8"))
            fh.flush()
            os.fsync(fh.fileno())
        try:
            mode = stat.S_IMODE(os.stat(path).st_mode)
        except OSError:
            mode = 0o644
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise
