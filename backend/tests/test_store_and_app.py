import sqlite3
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from cat_dash.app import create_app
from cat_dash.config import Settings
from cat_dash.hub import Hub
from cat_dash.models import FeederStatus, FeedEvent, LitterBoxStatus, LitterEvent
from cat_dash.store import Store


def hub_with_box(device_id: str = "box", **fields) -> Hub:
    """A hub that knows one litter box (the history routes 404 for boxes it doesn't)."""
    hub = Hub()
    hub.update_litter_box(
        LitterBoxStatus(
            **{
                "device_id": device_id,
                "name": "Box",
                "model": "LR4",
                "serial": "S",
                "online": True,
                "powered_on": True,
                "status_code": "RDY",
                "status_text": "Ready",
                "waste_drawer_percent": 0,
                "waste_drawer_full": False,
                "litter_level_percent": 90,
                "cat_weight_lbs": None,
                "sleeping": False,
                "updated_at": datetime(2026, 11, 1, tzinfo=UTC),
                **fields,
            }
        )
    )
    return hub


@pytest.fixture
def store():
    s = Store(":memory:")
    yield s


async def test_store_dedupes_events(store):
    now = datetime.now(UTC)
    events = [FeedEvent(device_id="SN1", timestamp=now, portions=2)]
    assert await store.add_feed_events(events) == 1
    assert await store.add_feed_events(events) == 0
    assert [e.portions for e in await store.feed_events("SN1", now - timedelta(hours=1))] == [2]

    litter = [LitterEvent(device_id="1", timestamp=now, code="CCC", text="Clean Cycle Complete")]
    await store.add_litter_events(litter)
    await store.add_litter_events(litter)
    assert len(await store.litter_events("1", now - timedelta(hours=1))) == 1
    assert await store.latest_litter_event("1") == now


async def test_old_database_gains_litter_distance(tmp_path):
    path = tmp_path / "old.sqlite3"
    old = sqlite3.connect(path)
    old.execute(
        "CREATE TABLE litter_snapshots (device_id TEXT NOT NULL, ts TEXT NOT NULL,"
        " waste_drawer_percent REAL, litter_level_percent REAL, cat_weight_lbs REAL,"
        " PRIMARY KEY (device_id, ts))"
    )
    old.execute(
        "INSERT INTO litter_snapshots VALUES ('box', '2026-10-01T00:00:00+00:00', 5, 90, 6)"
    )
    old.commit()
    old.close()

    Store(path).close()
    store = Store(path)  # opening it again must not add the column twice
    await store.add_litter_snapshot(hub_with_box(litter_distance_mm=452).litter_box("box"))
    rows = await store.litter_snapshots("box", datetime(2026, 1, 1, tzinfo=UTC))
    assert [row["litter_distance_mm"] for row in rows] == [None, 452]
    assert [row["cat_weight_lbs"] for row in rows] == [6, None]
    store.close()


def test_settings_placeholders_mean_unconfigured(monkeypatch):
    monkeypatch.setenv("CATDASH_PETLIBRO_EMAIL", "CHANGE_ME")
    monkeypatch.setenv("CATDASH_PETLIBRO_PASSWORD", "CHANGE_ME")
    monkeypatch.setenv("CATDASH_LITTERROBOT_USERNAME", "")
    settings = Settings(_env_file=None)
    assert not settings.petlibro_configured and not settings.litterrobot_configured


def test_data_dir_is_backend_data_wherever_started(monkeypatch, tmp_path):
    from cat_dash.config import BACKEND_DIR

    monkeypatch.chdir(tmp_path)
    assert Settings(_env_file=None).db_path == BACKEND_DIR / "data" / "cat_dash.sqlite3"
    monkeypatch.setenv("CATDASH_DATA_DIR", "elsewhere")
    assert Settings(_env_file=None).data_dir == BACKEND_DIR / "elsewhere"
    monkeypatch.setenv("CATDASH_DATA_DIR", str(tmp_path))
    assert Settings(_env_file=None).data_dir == tmp_path


async def test_api_status_and_feeder_daily(store):
    hub = Hub()
    now = datetime.now(UTC)
    hub.update_feeder(
        FeederStatus(
            device_id="SN1",
            name="Kibble",
            model="PLAF301",
            online=True,
            food_low=False,
            battery_percent=None,
            battery_state=None,
            today_dispensed_portions=3,
            today_feed_count=2,
            today_eat_count=None,
            last_feed_at=None,
            last_feed_portions=None,
            next_feed_at=None,
            next_feed_portions=None,
            desiccant_days_left=None,
            updated_at=now,
        )
    )
    await store.add_feed_events(
        [
            FeedEvent(device_id="SN1", timestamp=now - timedelta(minutes=5), portions=2),
            FeedEvent(device_id="SN1", timestamp=now - timedelta(minutes=1), portions=1),
        ]
    )
    app = create_app(Settings(_env_file=None, timezone="UTC"), store=store, hub=hub, adapters=[])
    with TestClient(app) as client:
        status = client.get("/api/status").json()
        assert status["feeders"][0]["food_low"] is False
        daily = client.get("/api/feeder/SN1/daily").json()
        assert sum(d["portions"] for d in daily) == 3
        assert sum(d["feeds"] for d in daily) == 2
        assert client.get("/api/litterbox/nope/insight").status_code == 404


async def test_drawer_endpoint(store):
    t = datetime(2026, 11, 1, tzinfo=UTC)
    await store.add_drawer_levels("box", [(t, 80.0), (t + timedelta(days=4), 90.0)])
    await store.add_drawer_empties(
        "box",
        [
            (t + timedelta(hours=1), 80.0),
            (t + timedelta(days=4, hours=1), 90.0),
            (t + timedelta(days=8, hours=1), 85.0),
        ],
    )

    def cycle(at: timedelta) -> LitterEvent:
        return LitterEvent(
            device_id="box", timestamp=t + at, code="CCC", text="Clean Cycle Complete"
        )

    await store.add_litter_events(
        [
            cycle(timedelta(0)),  # before the first empty: not counted
            *(cycle(timedelta(days=d)) for d in (1, 2, 3)),
            cycle(timedelta(days=4, hours=1)),  # at the second empty: counts toward it
            cycle(timedelta(days=5)),
            # Another code in the same window is not a clean cycle.
            LitterEvent(device_id="box", timestamp=t + timedelta(days=6), code="CD", text="Cat"),
            cycle(timedelta(days=9)),  # after the last empty: not counted
        ]
    )
    app = create_app(Settings(_env_file=None), store=store, hub=hub_with_box(), adapters=[])
    with TestClient(app) as client:
        body = client.get("/api/litterbox/box/drawer?days=3650").json()
    assert [e["clean_cycles"] for e in body["emptied"]] == [None, 4, 1]
    assert body["average_days_between_empties"] == 4.0
    assert body["average_cycles_between_empties"] == 2.5
    assert len(body["levels"]) == 2


async def test_drawer_endpoint_without_empties(store):
    app = create_app(Settings(_env_file=None), store=store, hub=hub_with_box(), adapters=[])
    with TestClient(app) as client:
        body = client.get("/api/litterbox/box/drawer").json()
    assert body["emptied"] == [] and body["last_emptied_at"] is None


def test_unknown_devices_are_404(store):
    """A wrong id must not look like a device with no history yet."""
    app = create_app(Settings(_env_file=None), store=store, hub=hub_with_box(), adapters=[])
    routes = [
        "/api/litterbox/{id}/events",
        "/api/litterbox/{id}/daily",
        "/api/litterbox/{id}/cats/daily",
        "/api/litterbox/{id}/levels",
        "/api/litterbox/{id}/drawer",
        "/api/litterbox/{id}/insight",
        "/api/feeder/{id}/events",
        "/api/feeder/{id}/daily",
        "/api/feeder/{id}/visits",
        "/api/feeder/{id}/visits/daily",
    ]
    with TestClient(app) as client:
        for route in routes:
            response = client.get(route.format(id="nope"))
            assert response.status_code == 404, route
            assert response.json()["detail"].startswith("Unknown ")
        # The known box still answers.
        assert client.get("/api/litterbox/box/daily").status_code == 200


async def test_litter_daily_uses_median_weight(store):
    t = datetime(2026, 11, 7, 15, tzinfo=UTC)
    await store.add_litter_events(
        [
            LitterEvent(
                device_id="box",
                timestamp=t + timedelta(minutes=i),
                code=None,
                text=f"Pet Weight Recorded: {w} lbs",
                cat_weight_lbs=w,
            )
            for i, w in enumerate([5.4, 5.43, 15.99, 5.5])
        ]
    )
    app = create_app(
        Settings(_env_file=None, timezone="UTC"), store=store, hub=hub_with_box(), adapters=[]
    )
    with TestClient(app) as client:
        rows = client.get("/api/litterbox/box/daily?days=365").json()
    assert rows == [
        {"date": "2026-11-07", "clean_cycles": 0, "cat_weight_lbs": 5.46, "weight_readings": 4}
    ]


def test_attribute_by_nearest_profile():
    from cat_dash.cats import attribute
    from cat_dash.models import CatProfile

    cats = [CatProfile(name="Maui", weight_lbs=14.66), CatProfile(name="Zora", weight_lbs=5.38)]
    assert attribute(5.46, cats) == "Zora"
    assert attribute(15.99, cats) == "Maui"
    assert attribute(10.86, cats) == "Maui"
    assert attribute(25.0, cats) is None  # far from everyone
    assert attribute(5.4, []) is None


async def test_cats_daily_endpoint(store):
    from cat_dash.models import CatProfile, LitterBoxStatus

    t = datetime(2026, 11, 7, 15, tzinfo=UTC)
    await store.add_litter_events(
        [
            LitterEvent(
                device_id="box",
                timestamp=t + timedelta(minutes=i),
                code=None,
                text=f"Pet Weight Recorded: {w} lbs",
                cat_weight_lbs=w,
            )
            for i, w in enumerate([5.4, 5.43, 15.99, 5.5, 14.5])
        ]
    )
    hub = Hub()
    hub.update_litter_box(
        LitterBoxStatus(
            device_id="box",
            name="Box",
            model="LR4",
            serial="S",
            online=True,
            powered_on=True,
            status_code="RDY",
            status_text="Ready",
            waste_drawer_percent=0,
            waste_drawer_full=False,
            litter_level_percent=90,
            cat_weight_lbs=5.4,
            sleeping=False,
            updated_at=t,
            cats=[
                CatProfile(name="Maui", weight_lbs=14.66),
                CatProfile(name="Zora", weight_lbs=5.38),
            ],
        )
    )
    app = create_app(Settings(_env_file=None, timezone="UTC"), store=store, hub=hub, adapters=[])
    with TestClient(app) as client:
        rows = client.get("/api/litterbox/box/cats/daily?days=365").json()
    assert rows == [
        {"date": "2026-11-07", "cat": "Maui", "visits": 2, "weight_lbs": 15.25},
        {"date": "2026-11-07", "cat": "Zora", "visits": 3, "weight_lbs": 5.43},
    ]


def test_dashboard_served_with_no_cache(store, tmp_path):
    (tmp_path / "index.html").write_text("<!doctype html><title>Cat Dash</title>")
    settings = Settings(_env_file=None, frontend_dir=tmp_path)
    app = create_app(settings, store=store, hub=Hub(), adapters=[])
    with TestClient(app) as client:
        page = client.get("/")
        assert page.status_code == 200 and "Cat Dash" in page.text
        assert page.headers["cache-control"] == "no-cache"
        assert "cache-control" not in client.get("/api/health").headers


async def test_property_history_starts_with_the_value_in_force(store):
    now = datetime.now(UTC)
    for days_ago, value in ((30, 1), (10, 2), (3, 3)):
        await store.add_box_properties(
            "box", now - timedelta(days=days_ago), {"DFITriggerCount": value}
        )
    app = create_app(
        Settings(_env_file=None, timezone="UTC"), store=store, hub=hub_with_box(), adapters=[]
    )
    with TestClient(app) as client:
        changes = client.get("/api/litterbox/box/properties?days=7").json()
        assert [change["value"] for change in changes["DFITriggerCount"]] == [2, 3]
        assert client.get("/api/litterbox/nope/properties").status_code == 404


async def test_litter_level_history_starts_from_the_snapshots(tmp_path):
    path = tmp_path / "history.sqlite3"
    start = datetime(2026, 12, 28, tzinfo=UTC)
    store = Store(path)
    for hour, distance in enumerate((448, 448, None, 450, 448)):
        box = hub_with_box(litter_distance_mm=distance, updated_at=start + timedelta(hours=hour))
        await store.add_litter_snapshot(box.litter_box("box"))
    store.close()

    Store(path).close()
    store = Store(path)  # opening it again must not copy twice
    changes = await store.box_property_changes("box", start)
    assert [change["value"] for change in changes["litterLevel"]] == [448, 450, 448]
    store.close()
