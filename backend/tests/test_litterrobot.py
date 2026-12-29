import asyncio
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from pylitterbot import LitterRobot4
from pylitterbot.activity import Activity
from pylitterbot.enums import LitterBoxStatus as LRStatus

from cat_dash.adapters.litterrobot import (
    LitterRobotAdapter,
    TokenFile,
    event_from_activity,
    parse_raw_activity,
    status_from_robot,
)
from cat_dash.drawer import detect_empties
from cat_dash.hub import Hub
from cat_dash.store import Store

NOW = datetime(2026, 11, 18, 15, 0, tzinfo=UTC)
FIXTURE = Path(__file__).parent / "fixtures" / "litterrobot" / "robot.json"


def real_robot() -> LitterRobot4:
    """A real pylitterbot object built from an anonymized live LR4 response (2026-11-20)."""
    return LitterRobot4(data=json.loads(FIXTURE.read_text()), account=None)


def test_status_from_real_robot():
    status = status_from_robot(real_robot(), now=NOW)
    assert status.device_id == "abc123unitid" and status.serial == "LR4C000001"
    assert status.online and status.powered_on and not status.sleeping
    assert (status.status_code, status.status_text) == ("RDY", "Ready")
    # The Whisker app showed "Empty" for this response, even though isDFIPartialFull is true.
    assert status.waste_drawer_percent == 0.0 and status.waste_drawer_state == "empty"
    assert status.waste_drawer_full is False
    assert (status.litter_level_percent, status.litter_level_state) == (90.0, "OPTIMAL")
    assert status.litter_distance_mm == 450
    assert status.cat_weight_lbs == 5.38
    # pylitterbot's cycle_count is the lifetime odometer, not "since drawer emptied".
    assert status.lifetime_cycles == 7299
    assert status.last_emptied_at is None  # filled from history by the adapter


def test_no_litter_distance_while_the_globe_turns():
    data = json.loads(FIXTURE.read_text()) | {"robotStatus": "ROBOT_CLEAN"}
    assert status_from_robot(LitterRobot4(data=data, account=None)).litter_distance_mm is None


def test_drawer_full_state():
    data = json.loads(FIXTURE.read_text()) | {"isDFIFull": True}
    status = status_from_robot(LitterRobot4(data=data, account=None), now=NOW)
    assert status.waste_drawer_full and status.waste_drawer_state == "full"


def test_drawer_partial_state():
    data = json.loads(FIXTURE.read_text()) | {"DFILevelPercent": 45}
    status = status_from_robot(LitterRobot4(data=data, account=None), now=NOW)
    assert (status.waste_drawer_percent, status.waste_drawer_state) == (45.0, "partial")


def test_zero_weight_is_none():
    data = json.loads(FIXTURE.read_text()) | {"catWeight": 0}
    assert status_from_robot(LitterRobot4(data=data, account=None)).cat_weight_lbs is None


def test_event_from_status_activity():
    event = event_from_activity("123", Activity(NOW, LRStatus.CLEAN_CYCLE_COMPLETE))
    assert event.code == "CCC" and event.text == "Clean Cycle Complete"
    assert event.cat_weight_lbs is None


def test_event_from_weight_activity():
    event = event_from_activity("123", Activity(NOW, "Pet Weight Recorded: 10.25 lbs"))
    assert event.code is None and event.cat_weight_lbs == 10.25


def raw(ts: datetime, value: str, action: str = "") -> dict:
    return {
        "timestamp": ts.strftime("%Y-%m-%d %H:%M:%S.000000000"),
        "value": value,
        "actionValue": action,
    }


class HistoryRobot:
    """Wraps the real robot but answers the activity GraphQL query with canned entries."""

    def __init__(self, robot, entries):
        self._robot = robot
        self.entries = entries
        self.calls = []

    def __getattr__(self, name):
        return getattr(self._robot, name)

    async def _post(self, json):
        self.calls.append(json["variables"])
        return {"data": {"getLitterRobot4Activity": self.entries}}

    async def get_insight(self, days):
        return SimpleNamespace(total_cycles=3, average_cycles=1.0, cycle_history=[])


def test_parse_raw_activity_keeps_drawer_levels():
    t = datetime(2026, 11, 20, 15, 0, tzinfo=UTC)
    events, levels = parse_raw_activity(
        real_robot(),
        "dev",
        [
            raw(t, "robotStatusCatDetect"),
            raw(t, "robotCycleStatusIdle"),
            raw(t, "catWeight", "5.4"),
            raw(t, "DFILevelPercent", "42"),
        ],
    )
    assert [e.code for e in events] == ["CD", "CCC", None]
    assert events[2].cat_weight_lbs == 5.4
    assert levels == [(t, 42.0)]


def test_detect_empties_ignores_noise():
    t = datetime(2026, 11, 1, tzinfo=UTC)
    readings = [49, 87, 0, 3, 40, 92, 68, 76, 14, 82, 0, 2]  # from the live robot
    levels = [(t + timedelta(hours=i), float(p)) for i, p in enumerate(readings)]
    empties = detect_empties(levels)
    assert [(e[0] - t, e[1]) for e in empties] == [
        (timedelta(hours=2), 87.0),
        # Not noise: the full history reads 87, 76, 14, 3, then climbs for three days.
        (timedelta(hours=8), 76.0),
        (timedelta(hours=10), 82.0),
    ]


async def test_sync_tracks_drawer_empties(tmp_path):
    t = datetime.now(UTC).replace(microsecond=0) - timedelta(days=3)
    entries = [
        raw(t, "DFILevelPercent", "80"),
        raw(t + timedelta(hours=1), "DFILevelPercent", "0"),  # emptied
        raw(t + timedelta(hours=2), "robotStatusCatDetect"),
        raw(t + timedelta(hours=3), "robotCycleStatusIdle"),
        raw(t + timedelta(hours=4), "robotCycleStatusIdle"),
        raw(t + timedelta(hours=4, minutes=1), "DFILevelPercent", "5"),
    ]
    robot = HistoryRobot(real_robot(), entries)
    hub, store = Hub(), Store(":memory:")
    adapter = LitterRobotAdapter(hub, store, "u", "p", TokenFile(tmp_path / "t.json"))
    adapter._account = SimpleNamespace(get_robots=lambda _cls: [robot])

    await adapter.sync_history()
    assert robot.calls[0]["limit"] == 5000  # first run: 30-day backfill
    status = hub.litter_box("abc123unitid")
    assert status.last_emptied_at == t + timedelta(hours=1)
    assert status.cycles_since_emptied == 2
    assert status.last_cat_detected_at == t + timedelta(hours=2)
    assert status.last_clean_cycle_at == t + timedelta(hours=4)

    await adapter.sync_history()
    second = robot.calls[1]
    assert second["limit"] == 1000
    assert second["startTimestamp"] == (t + timedelta(hours=4, minutes=1)).strftime(
        "%Y-%m-%d %H:%M:%S"
    )
    assert len(await store.drawer_empties("abc123unitid")) == 1  # no duplicates


def test_fill_model_and_forecast_from_live_empties():
    from cat_dash.drawer import fill_model, forecast

    # The six empties seen on the live robot (Oct 25 - Nov 20, 2026).
    empties = [
        (datetime(2026, 10, 25, 3, 7, 53, tzinfo=UTC), 87.0),
        (datetime(2026, 10, 28, 12, 25, 23, tzinfo=UTC), 65.0),
        (datetime(2026, 11, 5, 23, 49, 3, tzinfo=UTC), 82.0),
        (datetime(2026, 11, 10, 14, 54, 56, tzinfo=UTC), 87.0),
        (datetime(2026, 11, 15, 20, 25, 39, tzinfo=UTC), 70.0),
        (datetime(2026, 11, 20, 15, 2, 32, tzinfo=UTC), 107.0),
    ]
    model = fill_model(empties)
    assert model.cycles_used == 5
    assert round(model.rate_percent_per_day, 1) == 18.8
    assert model.usual_empty_percent == 82.0

    now = datetime(2026, 11, 20, 23, 0, tzinfo=UTC)
    outlook = forecast(model, 6.0, now)
    assert round((outlook.needs_emptying_at - now).total_seconds() / 86400, 1) == 4.0
    assert round((outlook.full_at - now).total_seconds() / 86400, 1) == 5.0
    # Already past full: due now.
    assert forecast(model, 120.0, now).full_at == now


def test_fill_model_needs_two_empties():
    from cat_dash.drawer import fill_model

    assert fill_model([]) is None
    assert fill_model([(datetime(2026, 11, 1, tzinfo=UTC), 80.0)]) is None


async def test_status_carries_drawer_forecast(tmp_path):
    t = datetime.now(UTC).replace(microsecond=0) - timedelta(days=10)
    entries = [
        raw(t, "DFILevelPercent", "60"),
        raw(t + timedelta(days=1), "DFILevelPercent", "0"),  # emptied
        raw(t + timedelta(days=5), "DFILevelPercent", "80"),
        raw(t + timedelta(days=5, hours=1), "DFILevelPercent", "0"),  # emptied: 80% in 4 days
    ]
    robot = HistoryRobot(real_robot(), entries)  # live level in the fixture: 0%
    hub, store = Hub(), Store(":memory:")
    adapter = LitterRobotAdapter(hub, store, "u", "p", TokenFile(tmp_path / "t.json"))
    adapter._account = SimpleNamespace(get_robots=lambda _cls: [robot])
    await adapter.sync_history()
    status = hub.litter_box("abc123unitid")
    assert status.drawer_fill_rate_per_day == 19.8  # 80% over 4.04 days
    assert status.drawer_usual_empty_percent == 70.0  # median of 60 and 80
    days_to_full = (status.drawer_full_at - status.updated_at).total_seconds() / 86400
    assert round(days_to_full, 1) == 5.1


async def synced_status(tmp_path, cycles: int, dispensed: bool = True, **robot_data):
    """The box's status after a sync with `cycles` clean cycles since the last dispense."""
    start = datetime.now(UTC).replace(microsecond=0) - timedelta(days=5)
    entries = [raw(start - timedelta(hours=1), "robotCycleStatusIdle")]  # before the dispense
    if dispensed:
        entries.append(raw(start, "litterHopperDispensed", "73"))
    entries += [raw(start + timedelta(hours=i + 1), "robotCycleStatusIdle") for i in range(cycles)]
    data = json.loads(FIXTURE.read_text()) | robot_data
    robot = HistoryRobot(LitterRobot4(data=data, account=None), entries)
    hub, store = Hub(), Store(":memory:")
    adapter = LitterRobotAdapter(hub, store, "u", "p", TokenFile(tmp_path / "t.json"))
    adapter._account = SimpleNamespace(get_robots=lambda _cls: [robot])
    await adapter.sync_history()
    return hub.litter_box("abc123unitid"), start


async def test_status_reports_a_hopper_stall(tmp_path):
    status, dispensed_at = await synced_status(tmp_path, cycles=20)
    assert status.hopper_stalled is True
    assert status.hopper_cycles_since_dispense == 20
    assert status.hopper_last_dispensed_at == dispensed_at

    status, _ = await synced_status(tmp_path, cycles=19)
    assert status.hopper_stalled is False


async def test_no_stall_without_a_hopper(tmp_path):
    never_dispensed, _ = await synced_status(tmp_path, cycles=30, dispensed=False)
    assert never_dispensed.hopper_stalled is None
    removed, _ = await synced_status(tmp_path, cycles=30, isHopperRemoved=True)
    assert removed.hopper_stalled is None


async def test_sync_saves_how_much_each_dispense_added(tmp_path):
    dispensed_at = datetime.now(UTC).replace(microsecond=0) - timedelta(hours=1)
    robot = HistoryRobot(real_robot(), [raw(dispensed_at, "litterHopperDispensed", "73")])
    store = Store(":memory:")
    adapter = LitterRobotAdapter(Hub(), store, "u", "p", TokenFile(tmp_path / "t.json"))
    adapter._account = SimpleNamespace(get_robots=lambda _cls: [robot])

    async def snapshot(minutes: int, distance: int):
        data = json.loads(FIXTURE.read_text()) | {"litterLevel": distance}
        box = LitterRobot4(data=data, account=None)
        await store.add_litter_snapshot(
            status_from_robot(box, now=dispensed_at + timedelta(minutes=minutes))
        )

    await snapshot(-5, 460)
    await adapter.sync_history()
    [saved] = await store.litter_dispenses("abc123unitid")
    assert (saved["reading"], saved["distance_before_mm"]) == (73, 460)
    assert saved["litter_added_mm"] is None  # nothing read after it yet

    await snapshot(5, 452)
    await adapter.sync_history()
    [saved] = await store.litter_dispenses("abc123unitid")
    assert (saved["distance_after_mm"], saved["litter_added_mm"]) == (452, 8)


def test_status_carries_every_litter_dfi_and_dirty_property():
    properties = status_from_robot(real_robot(), now=NOW).api_properties
    assert properties == {
        "DFIFullCounter": 0,
        "DFILevelMM": 75,
        "DFILevelPercent": 0,
        "DFINumberOfCycles": 17,
        "DFITriggerCount": 0,
        "isDFIFull": False,
        "isDFIPartialFull": True,
        "isDFIResetPending": False,
        "isLaserDirty": False,
        "litterLevel": 450,
        "litterLevelPercentage": 0.9,
        "litterLevelState": "OPTIMAL",
        "optimalLitterLevel": 450,
    }


async def test_properties_are_saved_only_when_they_change(tmp_path):
    store = Store(":memory:")
    adapter = LitterRobotAdapter(Hub(), store, "u", "p", TokenFile(tmp_path / "t.json"))
    dirty = json.loads(FIXTURE.read_text()) | {"isLaserDirty": True}
    for robot in (real_robot(), real_robot(), LitterRobot4(data=dirty, account=None)):
        adapter._on_robot_update(robot)
        await asyncio.sleep(0.05)  # the write runs in the background

    changes = await store.box_property_changes("abc123unitid", NOW)
    assert [change["value"] for change in changes["isLaserDirty"]] == [False, True]
    assert [change["value"] for change in changes["DFILevelMM"]] == [75]
    latest = await store.latest_box_properties("abc123unitid")
    assert latest["isLaserDirty"] is True and latest["litterLevelState"] == "OPTIMAL"


async def test_litter_level_is_not_saved_while_the_globe_turns(tmp_path):
    store = Store(":memory:")
    adapter = LitterRobotAdapter(Hub(), store, "u", "p", TokenFile(tmp_path / "t.json"))
    turning = json.loads(FIXTURE.read_text()) | {"robotStatus": "ROBOT_CLEAN", "litterLevel": 300}
    for robot in (real_robot(), LitterRobot4(data=turning, account=None), real_robot()):
        adapter._on_robot_update(robot)
        await asyncio.sleep(0.05)
    changes = await store.box_property_changes("abc123unitid", NOW)
    assert [change["value"] for change in changes["litterLevel"]] == [450]
