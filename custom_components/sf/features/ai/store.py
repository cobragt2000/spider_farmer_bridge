"""The durable adaptive-climate store ``/config/sf/ai_store.db`` (the original code, schema v3).

Same file, tables and ``PRAGMA user_version = 3``, so a store moves freely between
the original code and this build:

- ``samples(panel, ts, k, v, loaded)`` WITHOUT ROWID, primary key (panel, ts, k);
- ``meta(panel, seeded)`` (vestigial: created and cleared, never read);
- ``profiles(id, name UNIQUE, panel, created, meta)`` and ``profile_samples(profile_id, ts, k, v)``.

Temperatures are stored in °C; schema < 3 stores are converted once on open. Every
method does blocking I/O under one lock and must run in an executor.

Changed ("Adaptive climate: profiles", M4): a profile loaded into a panel is
re-timed so that it ends ``PROFILE_GAP_S`` before the panel's earliest remaining row (or before
"now" when the panel is empty). The original code kept the profile's original timestamps
: the 1/3/7-day levels never saw a loaded profile (their window starts at
"now - N days"), and a profile merged into another panel interleaved two tents' samples, so rate
rows spanned tents. The copy is tagged ``loaded = profile_id + 1`` (the original code only tests
``loaded = 0``), so loading the same profile again replaces its earlier copy instead of stacking a
second one. Reloading a profile into the panel it was saved from while its rows are still there
keeps the original behaviour (same timeline, nothing added twice, rows marked as loaded).
Loaded rows are still exempt from the retention purge (by design: they are
the warm start the user asked for).

Retention (M2): the default stays 0 = keep everything (contract default of ``ai_retention_days``).
A sample costs about 380 bytes (10 keys); a positive retention purges daily and right after setup.
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any

from .model import DENOISE_HALF_SEC, MAX_DT_S, Sample

SCHEMA_VERSION = 3
TEMP_KEYS = ("temperature", "ambient_temperature")
# No training row or smoothing window may span the seam between a loaded profile and other data.
PROFILE_GAP_S = MAX_DT_S + 2.0 * DENOISE_HALF_SEC + 60.0
_CREATE_SAMPLES = (
    "CREATE TABLE IF NOT EXISTS {name} (panel TEXT NOT NULL, ts REAL NOT NULL, "
    "k TEXT NOT NULL, v REAL, loaded INTEGER NOT NULL DEFAULT 0, "
    "PRIMARY KEY (panel, ts, k)) WITHOUT ROWID")


class AiStore:
    """SQLite time series of all panels of one entry."""

    def __init__(self, path: str, legacy_temp_unit: str = "°C") -> None:
        self._path = path
        self._lock = threading.RLock()
        self._db: sqlite3.Connection | None = sqlite3.connect(
            path, check_same_thread=False, isolation_level=None)
        # Bumped on every change other than appending newer captures.
        self.generation = 0
        self._stats_cache: dict[str | None, dict[str, Any]] = {}
        self._profiles_cache: list[dict[str, Any]] | None = None
        rebuilt = False
        with self._tx() as db:
            db.execute(_CREATE_SAMPLES.format(name="samples"))
            db.execute("CREATE TABLE IF NOT EXISTS meta (panel TEXT PRIMARY KEY, seeded INTEGER)")
            db.execute("CREATE TABLE IF NOT EXISTS profiles ("
                       "id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, panel TEXT, "
                       "created REAL, meta TEXT)")
            db.execute("CREATE TABLE IF NOT EXISTS profile_samples "
                       "(profile_id INTEGER, ts REAL, k TEXT, v REAL)")
            db.execute("CREATE INDEX IF NOT EXISTS ix_profsamp ON profile_samples (profile_id, ts)")
            rebuilt = self._migrate(db, legacy_temp_unit)
        if rebuilt:
            with self._lock:
                self._conn().execute("VACUUM")

    @staticmethod
    def _migrate(db: sqlite3.Connection, legacy_temp_unit: str) -> bool:
        """Bring an older store to schema 3. True when the table was rebuilt."""
        version = db.execute("PRAGMA user_version").fetchone()[0]
        if version >= SCHEMA_VERSION:
            return False
        rebuilt = False
        sql = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='samples'"
                         ).fetchone()[0] or ""
        if "WITHOUT ROWID" not in sql.upper():
            cols = {r[1] for r in db.execute("PRAGMA table_info(samples)")}
            loaded = "loaded" if "loaded" in cols else "0"
            db.execute(_CREATE_SAMPLES.format(name="samples_v2"))
            db.execute("INSERT OR IGNORE INTO samples_v2 (panel, ts, k, v, loaded) "  # noqa: S608 - {loaded} is a trusted column name / literal 0, not user input
                       f"SELECT panel, ts, k, v, {loaded} FROM samples ORDER BY rowid")
            db.execute("DROP TABLE samples")
            db.execute("ALTER TABLE samples_v2 RENAME TO samples")
            rebuilt = True
        if str(legacy_temp_unit or "").strip().upper().endswith("F"):
            keys = ",".join("?" * len(TEMP_KEYS))
            for table in ("samples", "profile_samples"):
                db.execute(f"UPDATE {table} SET v = (v - 32.0) * 5.0 / 9.0 "  # noqa: S608 - {table} is from a hardcoded tuple, {keys} is '?' placeholders
                           f"WHERE k IN ({keys})", TEMP_KEYS)
        db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        return rebuilt

    # ── plumbing ──────────────────────────────────────────────────

    def _conn(self) -> sqlite3.Connection:
        if self._db is None:
            raise sqlite3.ProgrammingError("AiStore is closed")
        return self._db

    @contextmanager
    def _tx(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            db = self._conn()
            db.execute("BEGIN IMMEDIATE")
            try:
                yield db
            except BaseException:
                db.execute("ROLLBACK")
                raise
            db.execute("COMMIT")

    def _all(self, sql: str, args: Sequence[Any] = ()) -> list[Any]:
        with self._lock:
            return self._conn().execute(sql, args).fetchall()

    def _one(self, sql: str, args: Sequence[Any] = ()) -> Any:
        with self._lock:
            return self._conn().execute(sql, args).fetchone()

    def _changed(self) -> None:
        self.generation += 1
        self._stats_cache.clear()

    @property
    def closed(self) -> bool:
        return self._db is None

    # ── samples ──────────────────────────────────────────────────────────────

    def append(self, panel: str, ts: float, values: Mapping[str, float | None]) -> None:
        """One capture: a row per non-None value, all at ``ts``."""
        rows = [(panel, float(ts), k, float(v)) for k, v in values.items() if v is not None]
        if not rows:
            return
        with self._tx() as db:
            added = db.executemany(
                "INSERT OR IGNORE INTO samples (panel, ts, k, v) VALUES (?,?,?,?)", rows).rowcount
            self._note_append(panel, float(ts), added)

    def _note_append(self, panel: str, ts: float, added: int) -> None:
        """Keep cached coverage in step with an append."""
        if added <= 0:
            return
        for key in (panel, None):
            c = self._stats_cache.get(key)
            if c is None:
                continue
            if c["last"] is not None and ts <= c["last"]:
                self._stats_cache.pop(key, None)
                continue
            c["rows"] += added
            c["samples"] += 1
            c["last"] = ts
            if c["first"] is None:
                c["first"] = ts

    def samples(self, panel: str, metric_names: Sequence[str], since_ts: float = 0.0,
                until_ts: float | None = None) -> list[Sample]:
        """Samples with since <= ts (< until); metric keys -> metrics, others -> outputs."""
        mset = set(metric_names)
        if until_ts is None:
            rows = self._all("SELECT ts, k, v FROM samples WHERE panel=? AND ts>=? "
                             "AND v IS NOT NULL ORDER BY ts", (panel, float(since_ts)))
        else:
            rows = self._all("SELECT ts, k, v FROM samples WHERE panel=? AND ts>=? AND ts<? "
                             "AND v IS NOT NULL ORDER BY ts",
                             (panel, float(since_ts), float(until_ts)))
        out: list[Sample] = []
        cur_ts = None
        metrics: dict[str, float] = {}
        outputs: dict[str, float] = {}
        for ts, k, v in rows:
            if cur_ts is None:
                cur_ts = ts
            elif ts != cur_ts:
                if metrics:
                    out.append(Sample(cur_ts, metrics, outputs))
                cur_ts, metrics, outputs = ts, {}, {}
            (metrics if k in mset else outputs)[k] = v
        if cur_ts is not None and metrics:
            out.append(Sample(cur_ts, metrics, outputs))
        return out

    def reset(self, panel: str | None = None) -> int:
        """Clear samples (and the vestigial seeded flags); profiles are kept."""
        with self._tx() as db:
            if panel is None:
                n = db.execute("DELETE FROM samples").rowcount
                db.execute("DELETE FROM meta")
            else:
                n = db.execute("DELETE FROM samples WHERE panel=?", (panel,)).rowcount
                db.execute("DELETE FROM meta WHERE panel=?", (panel,))
            self._changed()
        return int(n)

    def purge(self, before_ts: float) -> int:
        """Delete captured rows older than ``before_ts``; loaded rows are kept."""
        with self._tx() as db:
            n = db.execute("DELETE FROM samples WHERE ts < ? AND loaded = 0",
                           (float(before_ts),)).rowcount
            if n:
                self._changed()
        return int(n)

    def stats(self, panel: str | None = None) -> dict[str, Any]:
        """{rows, samples, first, last}, counted once then kept current."""
        with self._lock:
            c = self._stats_cache.get(panel)
            if c is None:
                if panel is None:
                    row = self._one("SELECT COUNT(*), COUNT(DISTINCT ts), MIN(ts), MAX(ts) "
                                    "FROM samples")
                else:
                    row = self._one("SELECT COUNT(*), COUNT(DISTINCT ts), MIN(ts), MAX(ts) "
                                    "FROM samples WHERE panel=?", (panel,))
                c = {"rows": row[0] or 0, "samples": row[1] or 0, "first": row[2],
                     "last": row[3]}
                self._stats_cache[panel] = c
            return dict(c)

    def recent_samples(self, panel: str, since_ts: float) -> int:
        """Distinct timestamps at/after ``since_ts``."""
        row = self._one("SELECT COUNT(DISTINCT ts) FROM samples WHERE panel=? AND ts>=?",
                        (panel, float(since_ts)))
        return int(row[0] or 0)

    def size_bytes(self) -> int:
        """Size of the database file."""
        try:
            return os.path.getsize(self._path) if self._path not in (":memory:", "") else 0
        except OSError:
            return 0

    def vacuum(self) -> None:
        """Hand freed pages back to the file system; used after a large purge."""
        with self._lock:
            self._conn().execute("VACUUM")

    # ── profiles ──────────────────────────────────────────────────

    def save_profile(self, name: str, panel: str, meta: Mapping[str, Any] | None = None) -> int:
        """Snapshot a panel's samples under ``name``, replacing a same-name profile."""
        name = str(name).strip()
        if not name:
            raise ValueError("profile name required")
        with self._tx() as db:
            row = db.execute("SELECT id FROM profiles WHERE name=?", (name,)).fetchone()
            if row:
                self._delete_profile(db, row[0])
            pid = db.execute(
                "INSERT INTO profiles (name, panel, created, meta) VALUES (?,?,?,?)",
                (name, panel, time.time(), json.dumps(dict(meta or {})))).lastrowid
            db.execute("INSERT INTO profile_samples (profile_id, ts, k, v) "
                       "SELECT ?, ts, k, v FROM samples WHERE panel=?", (pid, panel))
            self._profiles_cache = None
        return int(pid or 0)

    def list_profiles(self) -> list[dict[str, Any]]:
        """Profiles newest first with their sample counts; callers get a copy."""
        with self._lock:
            if self._profiles_cache is None:
                rows = self._all(
                    "SELECT p.id, p.name, p.panel, p.created, p.meta, "
                    "       (SELECT COUNT(DISTINCT ts) FROM profile_samples s "
                    "        WHERE s.profile_id=p.id) "
                    "FROM profiles p ORDER BY p.created DESC")
                out = []
                for pid, name, panel, created, meta, nsamp in rows:
                    try:
                        m = json.loads(meta) if meta else {}
                    except (ValueError, TypeError):
                        m = {}
                    out.append({"id": int(pid), "name": name, "panel": panel,
                                "created": created, "meta": m, "samples": int(nsamp or 0)})
                self._profiles_cache = out
            return json.loads(json.dumps(self._profiles_cache))  # type: ignore[no-any-return]

    def load_profile(self, profile_id: int, panel: str, replace: bool = False,
                     now: float | None = None) -> int:
        """Copy a profile into ``panel``; returns the net number of rows added (see module doc)."""
        pid = int(profile_id)
        with self._tx() as db:
            prof = db.execute("SELECT panel FROM profiles WHERE id=?", (pid,)).fetchone()
            if not prof:
                return 0
            if replace:
                db.execute("DELETE FROM samples WHERE panel=?", (panel,))
            elif prof[0] == panel and db.execute(
                    "SELECT 1 FROM profile_samples p JOIN samples s ON s.panel=? AND s.ts=p.ts "
                    "AND s.k=p.k WHERE p.profile_id=? LIMIT 1", (panel, pid)).fetchone():
                added = self._merge_in_place(db, pid, panel)
                self._changed()
                return added
            removed = db.execute("DELETE FROM samples WHERE panel=? AND loaded=?",
                                 (panel, pid + 1)).rowcount
            span = db.execute("SELECT MAX(ts) FROM profile_samples WHERE profile_id=?",
                              (pid,)).fetchone()
            first = db.execute("SELECT MIN(ts) FROM samples WHERE panel=?", (panel,)).fetchone()
            if span[0] is None:
                self._changed()
                return -int(removed)
            anchor = float(first[0]) if first[0] is not None else float(
                time.time() if now is None else now)
            shift = anchor - PROFILE_GAP_S - float(span[0])
            added = db.execute(
                "INSERT OR IGNORE INTO samples (panel, ts, k, v, loaded) "
                "SELECT ?, ts + ?, k, v, ? FROM profile_samples WHERE profile_id=?",
                (panel, shift, pid + 1, pid)).rowcount
            self._changed()
        return int(added) - int(removed)

    @staticmethod
    def _merge_in_place(db: sqlite3.Connection, pid: int, panel: str) -> int:
        """The original merge on the profile's own timeline."""
        added = db.execute(
            "INSERT OR IGNORE INTO samples (panel, ts, k, v, loaded) "
            "SELECT ?, ts, k, v, 1 FROM profile_samples WHERE profile_id=?", (panel, pid)).rowcount
        db.execute(
            "UPDATE samples SET loaded=1 WHERE panel=? AND loaded=0 "
            "AND ts BETWEEN (SELECT MIN(ts) FROM profile_samples WHERE profile_id=?) "
            "           AND (SELECT MAX(ts) FROM profile_samples WHERE profile_id=?) "
            "AND EXISTS (SELECT 1 FROM profile_samples p WHERE p.profile_id=? "
            "            AND p.ts=samples.ts AND p.k=samples.k)", (panel, pid, pid, pid))
        return int(added)

    @staticmethod
    def _delete_profile(db: sqlite3.Connection, profile_id: int) -> int:
        db.execute("DELETE FROM profile_samples WHERE profile_id=?", (int(profile_id),))
        return int(db.execute("DELETE FROM profiles WHERE id=?", (int(profile_id),)).rowcount)

    def delete_profile(self, profile_id: int) -> int:
        with self._tx() as db:
            n = self._delete_profile(db, profile_id)
            self._profiles_cache = None
        return n

    def delete_profile_by_name(self, name: str) -> int:
        with self._tx() as db:
            row = db.execute("SELECT id FROM profiles WHERE name=?", (str(name),)).fetchone()
            n = self._delete_profile(db, row[0]) if row else 0
            self._profiles_cache = None
        return n

    def close(self) -> None:
        """Close; waits for an in-flight call (it holds the lock). Safe twice."""
        with self._lock:
            if self._db is not None:
                self._db.close()
                self._db = None
