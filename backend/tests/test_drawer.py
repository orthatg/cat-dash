from datetime import UTC, datetime, timedelta

import pytest

from cat_dash.drawer import detect_empties

START = datetime(2026, 11, 1, tzinfo=UTC)


def hourly(*percents: float) -> list[tuple[datetime, float]]:
    return [(START + timedelta(hours=i), percent) for i, percent in enumerate(percents)]


def test_empty_whose_first_reading_is_above_zero():
    """Live LR4, 2026-12-23: the drawer already read 7% at the first cycle after emptying."""

    def at(day: int, hour: int, minute: int, second: int = 0) -> datetime:
        return datetime(2026, 12, day, hour, minute, second, tzinfo=UTC)

    levels = [
        (at(23, 2, 30), 89.0),  # approximate time; the level is real
        (at(23, 3, 34, 4), 95.0),
        (at(23, 4, 19, 3), 7.0),
        (at(23, 7, 49, 54), 25.0),
        (at(23, 10, 42), 28.0),
        (at(23, 12, 39), 17.0),
        (at(23, 13, 10), 15.0),
        (at(23, 15, 28), 24.0),
        (at(23, 17, 5), 17.0),
        (at(23, 18, 51), 20.0),
        (at(24, 0, 46), 34.0),
    ]
    assert detect_empties(levels) == [(at(23, 4, 19, 3), 95.0)]


def test_empty_is_counted_once_when_the_level_keeps_falling():
    # Live LR4, 2026-11-02.
    levels = hourly(87, 87, 76, 14, 3, 35, 22)
    assert detect_empties(levels) == [(START + timedelta(hours=3), 76)]


@pytest.mark.parametrize(
    "percents",
    [
        (79, 69, 92, 68, 77, 81),
        (37, 60, 81, 55, 45, 49),
        (45, 46, 39, 24, 45, 35),
        (43, 40, 61, 38, 37, 160, 46, 49),  # spike
        (6, 5, 162, 14, 29, 19),  # spike in a nearly empty drawer
    ],
)
def test_noise_seen_live_is_not_an_empty(percents):
    assert detect_empties(hourly(*percents)) == []


def test_spike_right_after_an_empty_is_not_a_second_one():
    levels = hourly(85, 87, 0, 162, 14)
    assert detect_empties(levels) == [(START + timedelta(hours=2), 87)]


def test_single_reading_before_the_drop_is_not_enough_unless_it_falls_to_empty():
    assert detect_empties(hourly(95, 7)) == []
    assert detect_empties(hourly(95, 0)) == [(START + timedelta(hours=1), 95)]
