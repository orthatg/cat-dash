"""Litter-Robot 4 integration via pylitterbot.

Live status is pushed over pylitterbot's GraphQL websocket subscription.
History (activity log) is pulled on a slow timer, and a periodic refresh() guards
against a silently stale websocket.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from pylitterbot import Account, LitterRobot4
from pylitterbot.activity import Activity, Insight
from pylitterbot.enums import LitterBoxStatus as LRStatus
from pylitterbot.event import EVENT_UPDATE
from pylitterbot.exceptions import LitterRobotLoginException
from pylitterbot.utils import to_timestamp

from ..cats import attribute
from ..drawer import FillModel, detect_empties, fill_model, forecast
from ..hopper import DISTANCE_WINDOW, SETTLE, dispense_value, distances_around, is_stalled
from ..hopper import estimate as hopper_estimate
from ..hub import Hub
from ..models import ApiValue, CatProfile, LitterBoxStatus, LitterEvent
from ..store import Store

_LOGGER = logging.getLogger(__name__)
NAME = "litterrobot"
# API properties to save and show as they are: litter, DFI (the waste drawer) and dirty sensors.
# DFI must be upper case, or it matches "laserBoardFirmwareVersion".
_TRACKED_PROPERTY_RE = re.compile(r"[Ll]itter|DFI|[Dd]irty")
_WEIGHT_RE = re.compile(r":\s*([\d.]+)\s*lbs", re.IGNORECASE)

# How far back to backfill history on first start. A busy box logs ~60 entries/day
# (about 1,850 for 30 days), so the backfill limit must be generous.
BACKFILL = timedelta(days=30)
BACKFILL_LIMIT = 5000
INCREMENTAL_LIMIT = 1000
CLEAN_CYCLE_COMPLETE = "CCC"
CAT_DETECTED = "CD"
# Safety-net full refresh even when the websocket is healthy.
REFRESH_INTERVAL = timedelta(minutes=5)
# At most one drawer/litter snapshot per robot in this window (unless values change).
SNAPSHOT_MIN_INTERVAL = timedelta(minutes=10)
AUTH_RETRY = timedelta(minutes=30)
# After a pushed status change, wait a bit and then pull the new activity entries.
SYNC_DELAY = timedelta(seconds=20)
# A saved dispense is worked out again this long, as height readings after it come in.
DISPENSE_UPDATE_FOR = timedelta(days=1)
# Raw activity value carrying the drawer level after each cycle.
DRAWER_LEVEL = "DFILevelPercent"

# The same query pylitterbot's get_activity_history() sends, except we keep the raw
# entries: pylitterbot drops actionValue for DFILevelPercent, which we need for
# drawer tracking. Uses pylitterbot's private _post/_parse_activity (version pinned).
_ACTIVITY_QUERY = """
query GetLR4Activity(
    $serial: String!
    $startTimestamp: String
    $limit: Int
    $consumer: String
) {
    getLitterRobot4Activity(
        serial: $serial
        startTimestamp: $startTimestamp
        limit: $limit
        consumer: $consumer
    ) {
        timestamp
        value
        actionValue
    }
}
"""


async def fetch_raw_activity(robot: Any, limit: int, start: datetime) -> list[dict]:
    start = start.astimezone(UTC).replace(microsecond=0)
    data = await robot._post(
        json={
            "query": _ACTIVITY_QUERY,
            "variables": {
                "serial": robot.serial,
                "limit": limit,
                "startTimestamp": start.strftime("%Y-%m-%d %H:%M:%S"),
                "consumer": "app",
            },
        }
    )
    entries = (data or {}).get("data", {}).get("getLitterRobot4Activity")
    if entries is None:
        raise RuntimeError("Litter-Robot activity history could not be retrieved")
    return entries


def parse_raw_activity(
    robot: Any, device_id: str, entries: list[dict]
) -> tuple[list[LitterEvent], list[tuple[datetime, float]]]:
    """Split raw entries into events (as pylitterbot would parse them) and drawer levels."""
    events: list[LitterEvent] = []
    levels: list[tuple[datetime, float]] = []
    for entry in entries:
        timestamp = to_timestamp(entry.get("timestamp"))
        if timestamp is None:
            continue
        if entry.get("value") == DRAWER_LEVEL:
            with contextlib.suppress(TypeError, ValueError):
                levels.append((timestamp, float(entry.get("actionValue"))))
            continue  # pylitterbot's version of this entry carries no value
        events.append(
            event_from_activity(device_id, Activity(timestamp, robot._parse_activity(entry)))
        )
    return events, levels


def _drawer_state(percent: float, full: bool) -> str:
    """Mirror the Whisker app: it showed "Empty" (no %) for DFILevelPercent 0.

    isDFIPartialFull is NOT used: it was true while the app said Empty.
    """
    if full or percent >= 100:
        return "full"
    if percent <= 0:
        return "empty"
    return "partial"


def _litter_distance(data: dict) -> float | None:
    """The raw litter sensor reading in mm. Mid-cycle the litter is moving, so no reading."""
    distance = data.get("litterLevel")
    if distance is None or data.get("robotStatus") == "ROBOT_CLEAN":
        return None
    return float(distance)


def tracked_properties(data: dict) -> dict[str, ApiValue]:
    """The API's own litter, DFI and dirty properties, unchanged. Matched by name, so one
    that Whisker (or pylitterbot) adds later is picked up too."""
    return {
        name: value
        for name, value in data.items()
        if _TRACKED_PROPERTY_RE.search(name)
        and (value is None or isinstance(value, (bool, int, float, str)))
    }


def status_from_robot(robot: Any, now: datetime | None = None) -> LitterBoxStatus:
    """Map a pylitterbot LitterRobot4 to our model.

    Checked against a live LR4 on 2026-11-20: pylitterbot's `cycle_count` is the
    lifetime odometer (odometerCleanCycles). The drawer state follows DFILevelPercent,
    which matched the Whisker app ("Empty" at 0); isDFIPartialFull did not. Last
    emptied / cycles since emptied come from history (see cat_dash.drawer).
    """
    data = robot.to_dict() if hasattr(robot, "to_dict") else {}
    status = robot.status
    weight = robot.pet_weight
    full = robot.is_waste_drawer_full
    percent = float(robot.waste_drawer_level)
    return LitterBoxStatus(
        device_id=str(robot.id),
        name=robot.name,
        model=robot.model,
        serial=robot.serial,
        online=robot.is_online,
        powered_on=robot.is_on,
        status_code=robot.status_code,
        status_text=getattr(status, "text", None),
        waste_drawer_percent=percent,
        waste_drawer_full=full,
        waste_drawer_state=_drawer_state(percent, full),
        litter_level_percent=float(robot.litter_level) if robot.litter_level is not None else None,
        litter_level_state=data.get("litterLevelState"),
        litter_distance_mm=_litter_distance(data),
        cat_weight_lbs=float(weight) if weight else None,
        lifetime_cycles=robot.cycle_count,
        sleeping=robot.is_sleeping,
        api_properties=tracked_properties(data),
        updated_at=now or datetime.now(UTC),
    )


def event_from_activity(device_id: str, activity: Activity) -> LitterEvent:
    action = activity.action
    if isinstance(action, LRStatus):
        code, text = action.value, action.text or str(action.value)
    else:
        code, text = None, str(action)
    weight = None
    if match := _WEIGHT_RE.search(text):
        weight = float(match.group(1))
    timestamp = activity.timestamp
    if not isinstance(timestamp, datetime):  # date-only entries
        timestamp = datetime(timestamp.year, timestamp.month, timestamp.day, tzinfo=UTC)
    return LitterEvent(
        device_id=device_id, timestamp=timestamp, code=code, text=text, cat_weight_lbs=weight
    )


class TokenFile:
    """Persists Cognito tokens so restarts don't re-send the password."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def load(self) -> dict | None:
        try:
            return json.loads(self.path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return None

    def save(self, tokens: dict | None) -> None:
        if not tokens:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(tokens))
        self.path.chmod(0o600)


class LitterRobotAdapter:
    def __init__(
        self,
        hub: Hub,
        store: Store,
        username: str,
        password: str,
        token_file: TokenFile,
        history_poll_seconds: int = 900,
        account_factory: Callable[..., Account] = Account,
    ) -> None:
        self._hub = hub
        self._store = store
        self._username = username
        self._password = password
        self._tokens = token_file
        self._history_poll = history_poll_seconds
        self._account_factory = account_factory
        self._account: Account | None = None
        self._unsubscribers: list[Callable[[], None]] = []
        self._tasks: list[asyncio.Task] = []
        self._last_snapshot: dict[str, tuple[datetime, tuple]] = {}
        # device_id -> the API property values last saved
        self._saved_properties: dict[str, dict[str, ApiValue]] = {}
        self._insights: dict[str, Insight] = {}
        # device_id -> {"last_clean_cycle_at": dt, "last_cat_detected_at": dt}
        self._latest: dict[str, dict[str, Any]] = {}
        self._last_code: dict[str, str | None] = {}
        self._last_drawer: dict[str, float] = {}
        self._cats: list[CatProfile] = []
        self._fill_models: dict[str, FillModel] = {}
        self._sync_lock = asyncio.Lock()
        self._sync_task: asyncio.Task | None = None

    @property
    def robots(self) -> list[LitterRobot4]:
        return self._account.get_robots(LitterRobot4) if self._account else []

    def insight(self, device_id: str) -> Insight | None:
        return self._insights.get(device_id)

    async def start(self) -> None:
        self._tasks.append(asyncio.create_task(self._run(), name="litterrobot"))

    async def stop(self) -> None:
        if self._sync_task:
            self._tasks.append(self._sync_task)
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._tasks.clear()
        for unsubscribe in self._unsubscribers:
            unsubscribe()
        self._unsubscribers.clear()
        if self._account:
            with contextlib.suppress(Exception):
                await self._account.disconnect()
            self._account = None

    async def _run(self) -> None:
        delay = 30
        while True:
            try:
                await self._connect()
                self._hub.set_error(NAME, None)
                delay = 30
                await self._maintain()
            except asyncio.CancelledError:
                raise
            except LitterRobotLoginException as err:
                # Bad credentials won't fix themselves, and repeated failed logins can
                # lock the Whisker account: wait a long time between attempts.
                _LOGGER.error("Litter-Robot login rejected; retrying in 30 min: %s", err)
                self._hub.set_error(NAME, f"Login failed: {err}")
                await self._teardown_account()
                await asyncio.sleep(AUTH_RETRY.total_seconds())
            except Exception as err:  # noqa: BLE001 - keep the service alive
                _LOGGER.warning("Litter-Robot error, retrying in %ss: %s", delay, err)
                self._hub.set_error(NAME, str(err) or type(err).__name__)
                await self._teardown_account()
                await asyncio.sleep(delay)
                delay = min(delay * 2, 900)

    async def _connect(self) -> None:
        self._account = self._account_factory(
            token=self._tokens.load(),
            token_update_callback=self._tokens.save,
            robot_types=[LitterRobot4],
        )
        await self._account.connect(
            username=self._username,
            password=self._password,
            load_robots=True,
            subscribe_for_updates=True,
        )
        self._tokens.save(self._account.session.tokens)
        robots = self.robots
        _LOGGER.info("Litter-Robot connected: %d robot(s)", len(robots))
        for robot in robots:
            device_id = str(robot.id)
            self._saved_properties[device_id] = await self._store.latest_box_properties(device_id)
            self._unsubscribers.append(
                robot.on(EVENT_UPDATE, lambda r=robot: self._on_robot_update(r))
            )
            self._on_robot_update(robot)

    async def _teardown_account(self) -> None:
        for unsubscribe in self._unsubscribers:
            unsubscribe()
        self._unsubscribers.clear()
        if self._account:
            with contextlib.suppress(Exception):
                await self._account.disconnect()
        self._account = None

    async def _maintain(self) -> None:
        """Pull history now and on a timer; refresh state as a websocket safety net."""
        last_history = datetime.min.replace(tzinfo=UTC)
        while True:
            now = datetime.now(UTC)
            if now - last_history >= timedelta(seconds=self._history_poll):
                await self.sync_history()
                last_history = now
            await asyncio.sleep(REFRESH_INTERVAL.total_seconds())
            for robot in self.robots:
                await robot.refresh()  # emits EVENT_UPDATE -> _on_robot_update

    def _on_robot_update(self, robot: LitterRobot4) -> None:
        # Called synchronously by pylitterbot; it swallows exceptions, so log our own.
        try:
            status = status_from_robot(robot)
            if latest := self._latest.get(status.device_id):
                status = status.model_copy(update=latest)
            if model := self._fill_models.get(status.device_id):
                outlook = forecast(model, status.waste_drawer_percent, status.updated_at)
                status = status.model_copy(
                    update={
                        "drawer_fill_rate_per_day": round(model.rate_percent_per_day, 1),
                        "drawer_usual_empty_percent": model.usual_empty_percent,
                        "drawer_needs_emptying_at": outlook.needs_emptying_at,
                        "drawer_full_at": outlook.full_at,
                    }
                )
            if self._cats:
                status = status.model_copy(
                    update={
                        "cats": self._cats,
                        "last_cat": attribute(status.cat_weight_lbs, self._cats),
                    }
                )
            self._hub.update_litter_box(status)
            previous = self._last_code.get(status.device_id, status.status_code)
            self._last_code[status.device_id] = status.status_code
            previous_pct = self._last_drawer.get(status.device_id, status.waste_drawer_percent)
            self._last_drawer[status.device_id] = status.waste_drawer_percent
            if previous != status.status_code or previous_pct != status.waste_drawer_percent:
                # A pushed state change (cat detected, cycle done...) means new activity.
                self._schedule_sync()
            self._maybe_snapshot(status)
            self._save_changed_properties(status)
        except Exception:
            _LOGGER.exception("Failed to process Litter-Robot update")

    def _maybe_snapshot(self, status: LitterBoxStatus) -> None:
        values = (
            status.waste_drawer_percent,
            status.litter_level_percent,
            status.litter_distance_mm,
            status.cat_weight_lbs,
        )
        previous = self._last_snapshot.get(status.device_id)
        if (
            previous
            and previous[1] == values
            and (status.updated_at - previous[0] < SNAPSHOT_MIN_INTERVAL)
        ):
            return
        self._last_snapshot[status.device_id] = (status.updated_at, values)
        task = asyncio.get_running_loop().create_task(self._store.add_litter_snapshot(status))
        task.add_done_callback(_log_task_error)

    def _save_changed_properties(self, status: LitterBoxStatus) -> None:
        saved = self._saved_properties.setdefault(status.device_id, {})
        changes = {
            name: value
            for name, value in status.api_properties.items()
            if name not in saved or saved[name] != value
        }
        if status.litter_distance_mm is None:  # the globe is turning: not a real level
            changes.pop("litterLevel", None)
        if not changes:
            return
        saved.update(changes)
        task = asyncio.get_running_loop().create_task(
            self._store.add_box_properties(status.device_id, status.updated_at, changes)
        )
        task.add_done_callback(_log_task_error)

    def _schedule_sync(self) -> None:
        if self._sync_task and not self._sync_task.done():
            return
        self._sync_task = asyncio.get_running_loop().create_task(self._delayed_sync())
        self._sync_task.add_done_callback(_log_task_error)

    async def _delayed_sync(self) -> None:
        await asyncio.sleep(SYNC_DELAY.total_seconds())  # let Whisker log the activity
        await self.sync_history()

    async def sync_history(self) -> None:
        async with self._sync_lock:
            await self._sync_history()

    def cats(self) -> list[CatProfile]:
        return list(self._cats)

    async def _load_cats(self) -> None:
        """Whisker pet profiles; failures here never block the rest of the sync."""
        if not self._account or not hasattr(self._account, "load_pets"):
            return
        try:
            await self._account.load_pets()
            self._cats = sorted(
                (
                    CatProfile(name=pet.name, weight_lbs=float(pet.weight))
                    for pet in self._account.pets
                    if pet.name and pet.weight
                ),
                key=lambda cat: cat.name,
            )
        except Exception:  # noqa: BLE001
            _LOGGER.warning("Could not load Whisker pet profiles", exc_info=True)

    async def _sync_history(self) -> None:
        await self._load_cats()
        for robot in self.robots:
            device_id = str(robot.id)
            # Drawer levels are logged after every cycle, so the latest one is a good
            # cursor; anything refetched is de-duplicated by the store.
            latest = await self._store.latest_drawer_level(device_id)
            if latest:
                entries = await fetch_raw_activity(robot, INCREMENTAL_LIMIT, latest)
            else:
                entries = await fetch_raw_activity(
                    robot, BACKFILL_LIMIT, datetime.now(UTC) - BACKFILL
                )
            events, levels = parse_raw_activity(robot, device_id, entries)
            added = await self._store.add_litter_events(events)
            await self._store.add_drawer_levels(device_id, levels)
            new_empties = await self._store.add_drawer_empties(
                device_id, detect_empties(await self._store.drawer_levels(device_id))
            )
            _LOGGER.info(
                "Litter-Robot %s: %d new activity rows, %d drawer empties",
                robot.name,
                added,
                new_empties,
            )
            await self._save_dispenses(device_id)
            empties = await self._store.drawer_empties(device_id)
            last_emptied = empties[-1][0] if empties else None
            if model := fill_model(empties):
                self._fill_models[device_id] = model
            self._latest[device_id] = {
                "last_clean_cycle_at": await self._store.latest_litter_event(
                    device_id, code=CLEAN_CYCLE_COMPLETE
                ),
                "last_cat_detected_at": await self._store.latest_litter_event(
                    device_id, code=CAT_DETECTED
                ),
                "last_emptied_at": last_emptied,
                "cycles_since_emptied": (
                    await self._store.count_litter_events(
                        device_id, CLEAN_CYCLE_COMPLETE, after=last_emptied
                    )
                    if last_emptied
                    else None
                ),
                **await self._hopper_fields(device_id, empties, robot.is_hopper_removed),
            }
            self._insights[device_id] = await robot.get_insight(days=30)
            self._on_robot_update(robot)

    async def _dispenses(self, device_id: str) -> list[tuple[datetime, float]]:
        rows = await self._store.litter_events_with_text(device_id, "Litter Dispensed")
        return [
            (dispensed_at, value)
            for dispensed_at, text in rows
            if (value := dispense_value(text)) is not None
        ]

    async def _save_dispenses(self, device_id: str) -> None:
        """Save each dispense with the litter height around it (see hopper.distances_around)."""
        saved = {
            datetime.fromisoformat(row["timestamp"])
            for row in await self._store.litter_dispenses(device_id)
        }
        update_from = datetime.now(UTC) - DISPENSE_UPDATE_FOR
        for dispensed_at, reading in await self._dispenses(device_id):
            if dispensed_at in saved and dispensed_at < update_from:
                continue
            distances = await self._store.litter_distances(
                device_id,
                dispensed_at - DISTANCE_WINDOW,
                dispensed_at + SETTLE + DISTANCE_WINDOW,
            )
            before, after = distances_around(dispensed_at, distances)
            await self._store.save_litter_dispense(device_id, dispensed_at, reading, before, after)

    async def _hopper_fields(
        self, device_id: str, empties: list[tuple[datetime, float]], hopper_removed: bool
    ) -> dict[str, Any]:
        dispenses = await self._dispenses(device_id)
        fields: dict[str, Any] = {}
        if dispenses and not hopper_removed:
            last_dispensed_at = dispenses[-1][0]
            cycles = await self._store.count_litter_events(
                device_id, CLEAN_CYCLE_COMPLETE, after=last_dispensed_at
            )
            fields = {
                "hopper_stalled": is_stalled(cycles),
                "hopper_last_dispensed_at": last_dispensed_at,
                "hopper_cycles_since_dispense": cycles,
            }
        found = hopper_estimate(empties, dispenses, datetime.now(UTC))
        if found is None:
            return fields
        return fields | {
            "hopper_percent": found.percent,
            "hopper_empty": found.empty,
            "hopper_refilled_at": found.refilled_at,
            "hopper_dispenses_since_refill": found.dispenses_since_refill,
            "hopper_capacity_dispenses": found.capacity_dispenses,
            "hopper_empty_at": found.empty_at,
        }


def _log_task_error(task: asyncio.Task) -> None:
    if not task.cancelled() and task.exception():
        _LOGGER.error("Background store write failed", exc_info=task.exception())
