"""FastAPI app: current status, history for charts, and a live SSE stream."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from bisect import bisect_right
from collections import defaultdict
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, datetime, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .adapters.litterrobot import LitterRobotAdapter, TokenFile
from .adapters.petlibro import PetlibroAdapter
from .cats import attribute
from .config import Settings
from .hub import Hub
from .insights import meal_timing, merge_visits, visit_gaps
from .models import (
    DashboardStatus,
    DrawerEmptied,
    FeedEvent,
    LitterBoxStatus,
    LitterEvent,
    PetVisit,
)
from .petlibro import PetlibroClient
from .roomba import (
    MqttRoombaClient,
    RoombaAuthError,
    RoombaError,
    RoombaService,
    RoombaStatus,
    RoombaTimeout,
)
from .store import Store

_LOGGER = logging.getLogger(__name__)
CLEAN_CYCLE_COMPLETE = "CCC"


def build_adapters(settings: Settings, hub: Hub, store: Store) -> list:
    adapters: list = []
    lr_password = settings.litterrobot_password_value()
    pl_password = settings.petlibro_password_value()
    hub.set_configured("litterrobot", bool(settings.litterrobot_username and lr_password))
    hub.set_configured("petlibro", bool(settings.petlibro_email and pl_password))
    if settings.litterrobot_username and lr_password:
        adapters.append(
            LitterRobotAdapter(
                hub,
                store,
                settings.litterrobot_username,
                lr_password,
                TokenFile(settings.litterrobot_token_path),
                history_poll_seconds=settings.litterrobot_history_poll_seconds,
            )
        )
    else:
        _LOGGER.warning(
            "Litter-Robot not configured; set CATDASH_LITTERROBOT_USERNAME in .env and run "
            "`uv run cat-dash-secrets set litterrobot`"
        )
    if settings.petlibro_email and pl_password:
        client = PetlibroClient(
            settings.petlibro_email,
            pl_password,
            region=settings.petlibro_region,
            timezone=settings.timezone,
        )
        adapters.append(
            PetlibroAdapter(
                hub,
                store,
                client,
                timezone=settings.timezone,
                poll_seconds=settings.petlibro_poll_seconds,
                token_path=settings.petlibro_token_path,
            )
        )
    else:
        _LOGGER.warning(
            "Petlibro not configured; set CATDASH_PETLIBRO_EMAIL in .env and run "
            "`uv run cat-dash-secrets set petlibro`"
        )
    return adapters


def build_roomba(settings: Settings) -> RoombaService | None:
    password = settings.roomba_password_value()
    if not (settings.roomba_host and settings.roomba_blid and password):
        _LOGGER.warning(
            "Roomba not configured; set CATDASH_ROOMBA_HOST/CATDASH_ROOMBA_BLID in .env and run "
            "`uv run cat-dash-secrets set roomba`"
        )
        return None
    client = MqttRoombaClient(settings.roomba_host, settings.roomba_blid, password)
    return RoombaService(
        client,
        device_id=settings.roomba_blid,
        timezone=settings.timezone,
        cache_seconds=settings.roomba_cache_seconds,
        reconnect_seconds=settings.roomba_reconnect_seconds,
    )


class BinPauseSetting(BaseModel):
    enabled: bool


@contextmanager
def roomba_http_errors() -> Iterator[None]:
    """Turn the Roomba client's errors into the HTTP status the dashboard expects."""
    try:
        yield
    except RoombaAuthError as err:
        raise HTTPException(502, f"Roomba rejected the credentials: {err}") from err
    except RoombaTimeout as err:
        raise HTTPException(504, str(err)) from err
    except RoombaError as err:
        raise HTTPException(502, f"Roomba unreachable: {err}") from err


def create_app(
    settings: Settings | None = None,
    *,
    store: Store | None = None,
    hub: Hub | None = None,
    adapters: list | None = None,
    roomba: RoombaService | None = None,
) -> FastAPI:
    settings = settings or Settings()
    hub = hub or Hub()
    store = store or Store(settings.db_path)
    tz = ZoneInfo(settings.timezone)
    if adapters is None:
        adapters = build_adapters(settings, hub, store)
    if roomba is None:
        roomba = build_roomba(settings)
    hub.set_configured("roomba", roomba is not None)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        for adapter in adapters:
            await adapter.start()
        try:
            yield
        finally:
            for adapter in adapters:
                with contextlib.suppress(Exception):
                    await adapter.stop()
            store.close()

    app = FastAPI(title="Cat Dash", lifespan=lifespan)
    app.state.hub, app.state.store, app.state.adapters = hub, store, adapters
    # Local frontend dev servers / Electron. Tighten when deployed.
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^(https?://(localhost|127\.0\.0\.1)(:\d+)?|app://.*|file://.*)$",
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    def since(days: int) -> datetime:
        return datetime.now(UTC) - timedelta(days=days)

    def local_day(ts: datetime) -> str:
        return ts.astimezone(tz).date().isoformat()

    @app.get("/api/health")
    async def health() -> dict:
        return {"ok": True}

    @app.get("/api/status", response_model=DashboardStatus)
    async def status() -> DashboardStatus:
        return hub.snapshot()

    def require_roomba() -> RoombaService:
        if roomba is None:
            raise HTTPException(503, "Roomba not configured")
        return roomba

    @app.get("/api/roomba/status", response_model=RoombaStatus)
    async def roomba_status(refresh: bool = False) -> RoombaStatus:
        """Live Roomba status, fetched from the robot on request (cached ~30 s)."""
        service = require_roomba()
        with roomba_http_errors():
            return await service.status(refresh=refresh)

    @app.post("/api/roomba/start")
    async def roomba_start() -> dict:
        """Start a cleaning job. The robot sends no reply; poll the status for the result."""
        service = require_roomba()
        with roomba_http_errors():
            await service.start()
        return {"sent": "start"}

    @app.post("/api/roomba/find")
    async def roomba_find() -> dict:
        """Make the robot beep so you can locate it. Does nothing while it is on its dock."""
        service = require_roomba()
        with roomba_http_errors():
            await service.find()
        return {"sent": "find"}

    @app.post("/api/roomba/settings/bin-pause")
    async def roomba_bin_pause(setting: BinPauseSetting) -> dict:
        """Pause (or not) when the bin is full. Takes effect on the robot's next mission."""
        service = require_roomba()
        with roomba_http_errors():
            await service.set_bin_pause(setting.enabled)
        return {"sent": {"binPause": setting.enabled}}

    @app.post("/api/roomba/stop")
    async def roomba_stop() -> dict:
        """Stop the current cleaning job (the robot stays where it is)."""
        service = require_roomba()
        with roomba_http_errors():
            await service.stop()
        return {"sent": "stop"}

    @app.get("/api/stream")
    async def stream(request: Request) -> StreamingResponse:
        """Server-sent events: a full DashboardStatus on connect and on every change."""

        async def events() -> AsyncIterator[str]:
            queue = hub.subscribe()
            try:
                yield f"data: {hub.snapshot().model_dump_json()}\n\n"
                while not await request.is_disconnected():
                    try:
                        snapshot = await asyncio.wait_for(queue.get(), timeout=25)
                    except TimeoutError:
                        yield ": keepalive\n\n"
                        continue
                    yield f"data: {snapshot.model_dump_json()}\n\n"
            finally:
                hub.unsubscribe(queue)

        return StreamingResponse(events(), media_type="text/event-stream")

    # --- litter box history ---
    # A device the hub doesn't know answers 404, not an empty history that looks like "no data".
    def require_litter_box(device_id: str) -> LitterBoxStatus:
        box = hub.litter_box(device_id)
        if box is None:
            raise HTTPException(404, "Unknown litter box")
        return box

    def require_feeder(device_id: str) -> None:
        if hub.feeder(device_id) is None:
            raise HTTPException(404, "Unknown feeder")

    @app.get("/api/litterbox/{device_id}/events", response_model=list[LitterEvent])
    async def litter_events(device_id: str, days: int = Query(7, ge=1, le=365)):
        require_litter_box(device_id)
        return await store.litter_events(device_id, since(days))

    @app.get("/api/litterbox/{device_id}/daily")
    async def litter_daily(device_id: str, days: int = Query(30, ge=1, le=365)) -> list[dict]:
        """Clean cycles per local day, plus the median cat weight that day.

        Median, not last: a box can log occasional readings far off the usual weight
        (e.g. ~15 lb among ~5.4 lb), which would otherwise become the day's value.
        """
        require_litter_box(device_id)
        cycles: dict[str, int] = defaultdict(int)
        weights: dict[str, list[float]] = defaultdict(list)
        for event in await store.litter_events(device_id, since(days)):
            day = local_day(event.timestamp)
            if event.code == CLEAN_CYCLE_COMPLETE:
                cycles[day] += 1
            if event.cat_weight_lbs is not None:
                weights[day].append(event.cat_weight_lbs)
        return [
            {
                "date": day,
                "clean_cycles": cycles.get(day, 0),
                "cat_weight_lbs": round(median(weights[day]), 2) if weights.get(day) else None,
                "weight_readings": len(weights.get(day, [])),
            }
            for day in sorted(set(cycles) | set(weights))
        ]

    @app.get("/api/litterbox/{device_id}/cats/daily")
    async def litter_cats_daily(device_id: str, days: int = Query(30, ge=1, le=365)) -> list[dict]:
        """Per cat per local day: litter box visits (weight readings) and median weight.
        Readings are matched to Whisker pet profiles by weight (see cat_dash.cats)."""
        cats = require_litter_box(device_id).cats
        readings: dict[tuple[str, str], list[float]] = defaultdict(list)
        for event in await store.litter_events(device_id, since(days)):
            if event.cat_weight_lbs is None:
                continue
            name = attribute(event.cat_weight_lbs, cats) or "Unknown"
            readings[(local_day(event.timestamp), name)].append(event.cat_weight_lbs)
        return [
            {
                "date": day,
                "cat": name,
                "visits": len(values),
                "weight_lbs": round(median(values), 2),
            }
            for (day, name), values in sorted(readings.items())
        ]

    @app.get("/api/litterbox/{device_id}/levels")
    async def litter_levels(device_id: str, days: int = Query(7, ge=1, le=365)) -> list[dict]:
        """Waste drawer and litter level over time."""
        require_litter_box(device_id)
        return await store.litter_snapshots(device_id, since(days))

    @app.get("/api/litterbox/{device_id}/properties")
    async def litter_properties(
        device_id: str, days: int = Query(7, ge=1, le=365)
    ) -> dict[str, list[dict]]:
        """Changes of every litter, DFI and dirty API property, by its API name. The first
        entry is the value at the start of the range, so it can be older than the range."""
        require_litter_box(device_id)
        return await store.box_property_changes(device_id, since(days))

    @app.get("/api/litterbox/{device_id}/dispenses")
    async def litter_dispenses(device_id: str, days: int = Query(30, ge=1, le=365)) -> list[dict]:
        """Every hopper dispense: the box's own reading, and the litter height around it."""
        require_litter_box(device_id)
        return await store.litter_dispenses(device_id, since(days))

    @app.get("/api/litterbox/{device_id}/drawer")
    async def litter_drawer(device_id: str, days: int = Query(90, ge=1, le=3650)) -> dict:
        """Waste drawer tracking: when it was emptied, how full it got, and the level
        after each clean cycle. Empties are inferred from the level falling to ~0."""
        box = require_litter_box(device_id)
        empties = await store.drawer_empties(device_id)
        # Every clean cycle since the first empty, read once; each empty counts the ones
        # after the previous empty, up to and including its own time.
        cycle_times = (
            await store.litter_event_times(device_id, CLEAN_CYCLE_COMPLETE, after=empties[0][0])
            if empties
            else []
        )
        history: list[DrawerEmptied] = []
        previous: datetime | None = None
        for ts, level_before in empties:
            history.append(
                DrawerEmptied(
                    device_id=device_id,
                    timestamp=ts,
                    level_before_percent=level_before,
                    clean_cycles=(
                        bisect_right(cycle_times, ts) - bisect_right(cycle_times, previous)
                        if previous
                        else None
                    ),
                    days_since_previous=(
                        round((ts - previous).total_seconds() / 86400, 2) if previous else None
                    ),
                )
            )
            previous = ts
        intervals = [e.days_since_previous for e in history if e.days_since_previous]
        cycles = [e.clean_cycles for e in history if e.clean_cycles is not None]
        cutoff = since(days)
        return {
            "current_percent": box.waste_drawer_percent,
            "current_state": box.waste_drawer_state,
            "last_emptied_at": previous,
            "days_since_emptied": (
                round((datetime.now(UTC) - previous).total_seconds() / 86400, 2)
                if previous
                else None
            ),
            "cycles_since_emptied": box.cycles_since_emptied,
            "fill_rate_per_day": box.drawer_fill_rate_per_day,
            "usual_empty_percent": box.drawer_usual_empty_percent,
            "needs_emptying_at": box.drawer_needs_emptying_at,
            "full_at": box.drawer_full_at,
            "average_days_between_empties": (
                round(sum(intervals) / len(intervals), 2) if intervals else None
            ),
            "average_cycles_between_empties": (
                round(sum(cycles) / len(cycles), 1) if cycles else None
            ),
            "emptied": [e for e in history if e.timestamp >= cutoff],
            "levels": [
                {"timestamp": ts, "percent": pct}
                for ts, pct in await store.drawer_levels(device_id, cutoff)
            ],
        }

    @app.get("/api/litterbox/{device_id}/insight")
    async def litter_insight(device_id: str) -> dict:
        require_litter_box(device_id)
        adapter = next((a for a in adapters if isinstance(a, LitterRobotAdapter)), None)
        insight = adapter.insight(device_id) if adapter else None
        if insight is None:
            raise HTTPException(404, "No insight loaded yet")
        return {
            "total_cycles": insight.total_cycles,
            "average_cycles": insight.average_cycles,
            "cycle_history": [
                {"date": day.isoformat(), "cycles": count} for day, count in insight.cycle_history
            ],
        }

    # --- feeder history ---
    @app.get("/api/feeder/{device_id}/events", response_model=list[FeedEvent])
    async def feeder_events(device_id: str, days: int = Query(7, ge=1, le=365)):
        require_feeder(device_id)
        return await store.feed_events(device_id, since(days))

    @app.get("/api/feeder/{device_id}/daily")
    async def feeder_daily(device_id: str, days: int = Query(30, ge=1, le=365)) -> list[dict]:
        """Portions dispensed and number of feeds per local day."""
        require_feeder(device_id)
        portions: dict[str, int] = defaultdict(int)
        feeds: dict[str, int] = defaultdict(int)
        for event in await store.feed_events(device_id, since(days)):
            day = local_day(event.timestamp)
            portions[day] += event.portions
            feeds[day] += 1
        return [
            {"date": day, "portions": portions[day], "feeds": feeds[day]} for day in sorted(feeds)
        ]

    @app.get("/api/feeder/{device_id}/visits", response_model=list[PetVisit])
    async def feeder_visits(device_id: str, days: int = Query(7, ge=1, le=365)):
        """Each RFID-identified eating visit (cat, time, seconds)."""
        require_feeder(device_id)
        return await store.pet_visits(device_id, since(days))

    @app.get("/api/insights")
    async def insights(days: int = Query(30, ge=7, le=365)) -> dict:
        """Per cat: time between litter box visits, and litter visits relative to meals.
        Cats are matched across devices by name (Whisker pet profile = Petlibro RFID pet)."""
        cutoff = since(days)
        litter: dict[str, list[datetime]] = defaultdict(list)
        for box in hub.snapshot().litter_boxes:
            for event in await store.litter_events(box.device_id, cutoff):
                if event.cat_weight_lbs is None:
                    continue
                if name := attribute(event.cat_weight_lbs, box.cats):
                    litter[name.casefold()].append(event.timestamp)
        meals: dict[str, list[datetime]] = defaultdict(list)
        names: dict[str, str] = {}
        for feeder in hub.snapshot().feeders:
            for visit in await store.pet_visits(feeder.device_id, cutoff):
                if visit.pet_name:
                    meals[visit.pet_name.casefold()].append(visit.timestamp)
                    names.setdefault(visit.pet_name.casefold(), visit.pet_name)
        for box in hub.snapshot().litter_boxes:
            for cat in box.cats:
                names.setdefault(cat.name.casefold(), cat.name)
        cats = []
        for key in sorted(set(litter) | set(meals)):
            visits = merge_visits(litter.get(key, []))
            cats.append(
                {
                    "name": names.get(key, key),
                    "litter_gaps": visit_gaps(visits),
                    "meal_timing": meal_timing(visits, meals.get(key, [])),
                }
            )
        return {"days": days, "cats": cats}

    @app.get("/api/feeder/{device_id}/visits/daily")
    async def feeder_visits_daily(
        device_id: str, days: int = Query(30, ge=1, le=365)
    ) -> list[dict]:
        """Per cat per local day: number of visits and total seconds eating."""
        require_feeder(device_id)
        totals: dict[tuple[str, str], list[int]] = defaultdict(lambda: [0, 0])
        for visit in await store.pet_visits(device_id, since(days)):
            key = (local_day(visit.timestamp), visit.pet_name or "Unknown")
            totals[key][0] += 1
            totals[key][1] += visit.seconds or 0
        return [
            {"date": day, "pet_name": pet, "visits": v[0], "eating_seconds": v[1]}
            for (day, pet), v in sorted(totals.items())
        ]

    @app.middleware("http")
    async def revalidate_dashboard(request: Request, call_next):
        # Make browsers re-check dashboard files (cheap 304s via ETag) so a rebuild shows up
        # on the next reload instead of a stale index.html.
        response = await call_next(request)
        if not request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    # The built dashboard (frontend/dist). Mounted last so /api/* wins.
    if settings.frontend_dir.is_dir():
        app.mount("/", StaticFiles(directory=settings.frontend_dir, html=True), name="frontend")
    else:
        _LOGGER.warning(
            "Dashboard not built: %s is missing. Run `npm install && npm run build` in frontend/, "
            "or use the Vite dev server (`npm run dev`, port 5173).",
            settings.frontend_dir,
        )

    return app
