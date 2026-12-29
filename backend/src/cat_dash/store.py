"""SQLite history store (litter events, drawer snapshots, feeds, pet visits)."""

from __future__ import annotations

import asyncio
import json
import sqlite3
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path

from .models import ApiValue, FeedEvent, LitterBoxStatus, LitterEvent, PetVisit

_SCHEMA = """
CREATE TABLE IF NOT EXISTS litter_events (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    code TEXT,
    text TEXT NOT NULL,
    cat_weight_lbs REAL,
    PRIMARY KEY (device_id, ts, text)
);
CREATE TABLE IF NOT EXISTS litter_snapshots (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    waste_drawer_percent REAL,
    litter_level_percent REAL,
    cat_weight_lbs REAL,
    litter_distance_mm REAL,
    PRIMARY KEY (device_id, ts)
);
CREATE TABLE IF NOT EXISTS feed_events (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    portions INTEGER NOT NULL,
    PRIMARY KEY (device_id, ts)
);
CREATE TABLE IF NOT EXISTS pet_visits (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    pet_key TEXT NOT NULL,
    pet_id INTEGER,
    pet_name TEXT,
    seconds INTEGER,
    event_type TEXT,
    PRIMARY KEY (device_id, ts, pet_key)
);
CREATE TABLE IF NOT EXISTS drawer_levels (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    percent REAL NOT NULL,
    PRIMARY KEY (device_id, ts)
);
CREATE TABLE IF NOT EXISTS drawer_empties (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    level_before REAL,
    PRIMARY KEY (device_id, ts)
);
CREATE TABLE IF NOT EXISTS litter_dispenses (
    device_id TEXT NOT NULL,
    ts TEXT NOT NULL,
    reading REAL NOT NULL,
    distance_before_mm REAL,
    distance_after_mm REAL,
    PRIMARY KEY (device_id, ts)
);
CREATE TABLE IF NOT EXISTS litter_box_properties (
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    ts TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (device_id, name, ts)
);
CREATE TABLE IF NOT EXISTS sync_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _ts(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat()


def _dt(value: str) -> datetime:
    return datetime.fromisoformat(value)


class Store:
    """Thin async wrapper over a single sqlite3 connection."""

    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.executescript(_SCHEMA)
        self._add_missing_columns()
        self._start_litter_level_history()
        self._lock = asyncio.Lock()

    def _add_missing_columns(self) -> None:
        """Bring a database made by an older version up to the current schema."""
        columns = {row[1] for row in self._conn.execute("PRAGMA table_info(litter_snapshots)")}
        if "litter_distance_mm" not in columns:
            with self._conn:
                self._conn.execute(
                    "ALTER TABLE litter_snapshots ADD COLUMN litter_distance_mm REAL"
                )

    def _start_litter_level_history(self) -> None:
        """Before litterLevel was saved as a property, the snapshots already held it. Copy its
        changes over once, so its history doesn't start from nothing."""
        with self._conn:
            self._conn.execute(
                "INSERT INTO litter_box_properties (device_id, name, ts, value)"
                " SELECT device_id, 'litterLevel', ts, CAST(litter_distance_mm AS TEXT) FROM ("
                "  SELECT device_id, ts, litter_distance_mm, LAG(litter_distance_mm)"
                "   OVER (PARTITION BY device_id ORDER BY ts) AS previous"
                "  FROM litter_snapshots WHERE litter_distance_mm IS NOT NULL)"
                " WHERE previous IS NOT litter_distance_mm AND NOT EXISTS"
                "  (SELECT 1 FROM litter_box_properties WHERE name = 'litterLevel')"
            )

    async def _run(self, fn, *args):
        async with self._lock:
            return await asyncio.to_thread(fn, *args)

    def close(self) -> None:
        self._conn.close()

    # --- litter events ---
    async def add_litter_events(self, events: Iterable[LitterEvent]) -> int:
        rows = [(e.device_id, _ts(e.timestamp), e.code, e.text, e.cat_weight_lbs) for e in events]

        def write() -> int:
            with self._conn:
                cur = self._conn.executemany(
                    "INSERT OR IGNORE INTO litter_events VALUES (?, ?, ?, ?, ?)", rows
                )
            return cur.rowcount

        return await self._run(write)

    async def latest_litter_event(self, device_id: str, code: str | None = None) -> datetime | None:
        def read():
            if code is None:
                return self._conn.execute(
                    "SELECT MAX(ts) FROM litter_events WHERE device_id = ?", (device_id,)
                ).fetchone()[0]
            return self._conn.execute(
                "SELECT MAX(ts) FROM litter_events WHERE device_id = ? AND code = ?",
                (device_id, code),
            ).fetchone()[0]

        value = await self._run(read)
        return _dt(value) if value else None

    async def litter_events(self, device_id: str, since: datetime) -> list[LitterEvent]:
        def read():
            return self._conn.execute(
                "SELECT device_id, ts, code, text, cat_weight_lbs FROM litter_events"
                " WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since)),
            ).fetchall()

        return [
            LitterEvent(
                device_id=r[0], timestamp=_dt(r[1]), code=r[2], text=r[3], cat_weight_lbs=r[4]
            )
            for r in await self._run(read)
        ]

    # --- litter snapshots (drawer level over time) ---
    async def add_litter_snapshot(self, status: LitterBoxStatus) -> None:
        row = (
            status.device_id,
            _ts(status.updated_at),
            status.waste_drawer_percent,
            status.litter_level_percent,
            status.cat_weight_lbs,
            status.litter_distance_mm,
        )

        def write() -> None:
            with self._conn:
                self._conn.execute(
                    "INSERT OR REPLACE INTO litter_snapshots (device_id, ts, waste_drawer_percent,"
                    " litter_level_percent, cat_weight_lbs, litter_distance_mm)"
                    " VALUES (?, ?, ?, ?, ?, ?)",
                    row,
                )

        await self._run(write)

    async def litter_snapshots(self, device_id: str, since: datetime) -> list[dict]:
        def read():
            return self._conn.execute(
                "SELECT ts, waste_drawer_percent, litter_level_percent, cat_weight_lbs,"
                " litter_distance_mm FROM litter_snapshots"
                " WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since)),
            ).fetchall()

        return [
            {
                "timestamp": r[0],
                "waste_drawer_percent": r[1],
                "litter_level_percent": r[2],
                "cat_weight_lbs": r[3],
                "litter_distance_mm": r[4],
            }
            for r in await self._run(read)
        ]

    async def litter_distances(
        self, device_id: str, start: datetime, end: datetime
    ) -> list[tuple[datetime, float]]:
        def read():
            return self._conn.execute(
                "SELECT ts, litter_distance_mm FROM litter_snapshots WHERE device_id = ?"
                " AND ts >= ? AND ts <= ? AND litter_distance_mm IS NOT NULL ORDER BY ts",
                (device_id, _ts(start), _ts(end)),
            ).fetchall()

        return [(_dt(row[0]), row[1]) for row in await self._run(read)]

    # --- raw API properties (one row per change, value as JSON) ---
    async def add_box_properties(
        self, device_id: str, changed_at: datetime, changes: dict[str, ApiValue]
    ) -> None:
        rows = [
            (device_id, name, _ts(changed_at), json.dumps(value)) for name, value in changes.items()
        ]

        def write() -> None:
            with self._conn:
                self._conn.executemany(
                    "INSERT OR REPLACE INTO litter_box_properties VALUES (?, ?, ?, ?)", rows
                )

        await self._run(write)

    async def latest_box_properties(self, device_id: str) -> dict[str, ApiValue]:
        def read():
            # SQLite takes `value` from the row that has the MAX(ts).
            return self._conn.execute(
                "SELECT name, value, MAX(ts) FROM litter_box_properties"
                " WHERE device_id = ? GROUP BY name",
                (device_id,),
            ).fetchall()

        return {row[0]: json.loads(row[1]) for row in await self._run(read)}

    async def box_property_changes(self, device_id: str, since: datetime) -> dict[str, list[dict]]:
        """Each property's changes, oldest first. The first entry may be older than `since`:
        it is the value the property still had at that time."""

        def read():
            return self._conn.execute(
                "SELECT name, ts, value FROM litter_box_properties AS saved"
                " WHERE device_id = ? AND ts >= COALESCE("
                "  (SELECT MAX(ts) FROM litter_box_properties"
                "   WHERE device_id = saved.device_id AND name = saved.name AND ts <= ?), '')"
                " ORDER BY name, ts",
                (device_id, _ts(since)),
            ).fetchall()

        changes: dict[str, list[dict]] = {}
        for name, timestamp, value in await self._run(read):
            changes.setdefault(name, []).append(
                {"timestamp": timestamp, "value": json.loads(value)}
            )
        return changes

    # --- hopper dispenses ---
    async def save_litter_dispense(
        self,
        device_id: str,
        dispensed_at: datetime,
        reading: float,
        distance_before_mm: float | None,
        distance_after_mm: float | None,
    ) -> None:
        row = (device_id, _ts(dispensed_at), reading, distance_before_mm, distance_after_mm)

        def write() -> None:
            with self._conn:
                self._conn.execute(
                    "INSERT OR REPLACE INTO litter_dispenses VALUES (?, ?, ?, ?, ?)", row
                )

        await self._run(write)

    async def litter_dispenses(self, device_id: str, since: datetime | None = None) -> list[dict]:
        """Each dispense, oldest first. litter_added_mm is how far the litter rose, and is
        None without a distance reading on both sides."""

        def read():
            return self._conn.execute(
                "SELECT ts, reading, distance_before_mm, distance_after_mm,"
                " distance_before_mm - distance_after_mm FROM litter_dispenses"
                " WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since) if since else ""),
            ).fetchall()

        return [
            {
                "timestamp": row[0],
                "reading": row[1],
                "distance_before_mm": row[2],
                "distance_after_mm": row[3],
                "litter_added_mm": row[4],
            }
            for row in await self._run(read)
        ]

    # --- feed events ---
    async def add_feed_events(self, events: Iterable[FeedEvent]) -> int:
        rows = [(e.device_id, _ts(e.timestamp), e.portions) for e in events]

        def write() -> int:
            with self._conn:
                cur = self._conn.executemany(
                    "INSERT OR IGNORE INTO feed_events VALUES (?, ?, ?)", rows
                )
            return cur.rowcount

        return await self._run(write)

    async def feed_events(self, device_id: str, since: datetime) -> list[FeedEvent]:
        def read():
            return self._conn.execute(
                "SELECT device_id, ts, portions FROM feed_events"
                " WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since)),
            ).fetchall()

        return [
            FeedEvent(device_id=r[0], timestamp=_dt(r[1]), portions=r[2])
            for r in await self._run(read)
        ]

    async def latest_feed_event(self, device_id: str) -> FeedEvent | None:
        def read():
            return self._conn.execute(
                "SELECT device_id, ts, portions FROM feed_events WHERE device_id = ?"
                " ORDER BY ts DESC LIMIT 1",
                (device_id,),
            ).fetchone()

        row = await self._run(read)
        return FeedEvent(device_id=row[0], timestamp=_dt(row[1]), portions=row[2]) if row else None

    # --- pet visits (RFID eating sessions) ---
    async def add_pet_visits(self, visits: Iterable[PetVisit]) -> int:
        rows = [
            (
                v.device_id,
                _ts(v.timestamp),
                str(v.pet_id if v.pet_id is not None else v.pet_name or ""),
                v.pet_id,
                v.pet_name,
                v.seconds,
                v.event_type,
            )
            for v in visits
        ]

        def write() -> int:
            with self._conn:
                cur = self._conn.executemany(
                    "INSERT OR IGNORE INTO pet_visits VALUES (?, ?, ?, ?, ?, ?, ?)", rows
                )
            return cur.rowcount

        return await self._run(write)

    async def pet_visits(self, device_id: str, since: datetime) -> list[PetVisit]:
        def read():
            return self._conn.execute(
                "SELECT device_id, ts, pet_id, pet_name, seconds, event_type FROM pet_visits"
                " WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since)),
            ).fetchall()

        return [
            PetVisit(
                device_id=r[0],
                timestamp=_dt(r[1]),
                pet_id=r[2],
                pet_name=r[3],
                seconds=r[4],
                event_type=r[5],
            )
            for r in await self._run(read)
        ]

    # --- small key/value state (sync cursors) ---
    async def get_state(self, key: str) -> str | None:
        def read():
            row = self._conn.execute(
                "SELECT value FROM sync_state WHERE key = ?", (key,)
            ).fetchone()
            return row[0] if row else None

        return await self._run(read)

    async def set_state(self, key: str, value: str) -> None:
        def write() -> None:
            with self._conn:
                self._conn.execute("INSERT OR REPLACE INTO sync_state VALUES (?, ?)", (key, value))

        await self._run(write)

    # --- waste drawer (level readings + inferred empties) ---
    async def add_drawer_levels(
        self, device_id: str, levels: Iterable[tuple[datetime, float]]
    ) -> int:
        rows = [(device_id, _ts(ts), pct) for ts, pct in levels]

        def write() -> int:
            with self._conn:
                cur = self._conn.executemany(
                    "INSERT OR IGNORE INTO drawer_levels VALUES (?, ?, ?)", rows
                )
            return cur.rowcount

        return await self._run(write)

    async def drawer_levels(
        self, device_id: str, since: datetime | None = None
    ) -> list[tuple[datetime, float]]:
        def read():
            return self._conn.execute(
                "SELECT ts, percent FROM drawer_levels WHERE device_id = ? AND ts >= ? ORDER BY ts",
                (device_id, _ts(since) if since else ""),
            ).fetchall()

        return [(_dt(r[0]), r[1]) for r in await self._run(read)]

    async def latest_drawer_level(self, device_id: str) -> datetime | None:
        def read():
            return self._conn.execute(
                "SELECT MAX(ts) FROM drawer_levels WHERE device_id = ?", (device_id,)
            ).fetchone()[0]

        value = await self._run(read)
        return _dt(value) if value else None

    async def add_drawer_empties(
        self, device_id: str, empties: Iterable[tuple[datetime, float]]
    ) -> int:
        rows = [(device_id, _ts(ts), before) for ts, before in empties]

        def write() -> int:
            with self._conn:
                cur = self._conn.executemany(
                    "INSERT OR IGNORE INTO drawer_empties VALUES (?, ?, ?)", rows
                )
            return cur.rowcount

        return await self._run(write)

    async def drawer_empties(
        self, device_id: str, since: datetime | None = None
    ) -> list[tuple[datetime, float]]:
        def read():
            return self._conn.execute(
                "SELECT ts, level_before FROM drawer_empties WHERE device_id = ? AND ts >= ?"
                " ORDER BY ts",
                (device_id, _ts(since) if since else ""),
            ).fetchall()

        return [(_dt(r[0]), r[1]) for r in await self._run(read)]

    async def litter_events_with_text(
        self, device_id: str, prefix: str
    ) -> list[tuple[datetime, str]]:
        """(time, text) of the events whose text starts with `prefix`, oldest first."""

        def read():
            return self._conn.execute(
                "SELECT ts, text FROM litter_events WHERE device_id = ? AND text LIKE ?"
                " ORDER BY ts",
                (device_id, prefix.replace("%", "") + "%"),
            ).fetchall()

        return [(_dt(r[0]), r[1]) for r in await self._run(read)]

    async def litter_event_times(
        self, device_id: str, code: str, after: datetime
    ) -> list[datetime]:
        """Times of the events with `code` after `after`, oldest first."""

        def read():
            return self._conn.execute(
                "SELECT ts FROM litter_events WHERE device_id = ? AND code = ? AND ts > ?"
                " ORDER BY ts",
                (device_id, code, _ts(after)),
            ).fetchall()

        return [_dt(r[0]) for r in await self._run(read)]

    async def count_litter_events(
        self, device_id: str, code: str, after: datetime | None, before: datetime | None = None
    ) -> int:
        def read():
            return self._conn.execute(
                "SELECT COUNT(*) FROM litter_events WHERE device_id = ? AND code = ?"
                " AND ts > ? AND ts <= ?",
                (device_id, code, _ts(after) if after else "", _ts(before) if before else "9"),
            ).fetchone()[0]

        return await self._run(read)
