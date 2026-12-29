from datetime import UTC, datetime, timedelta

from cat_dash.hopper import (
    STALLED_CYCLES,
    dispense_value,
    distances_around,
    estimate,
    is_stalled,
    refills,
)

T0 = datetime(2026, 11, 1, tzinfo=UTC)


def days(n: float) -> datetime:
    return T0 + timedelta(days=n)


def spread(start: float, count: int, every: float = 0.5, value: float = 70) -> list:
    return [(days(start + every * (i + 1)), value) for i in range(count)]


def test_dispense_value():
    assert dispense_value("Litter Dispensed: 73") == 73
    assert dispense_value("Clean Cycles: 7407") is None


def test_distances_around_a_dispense():
    readings = [
        (T0 - timedelta(minutes=30), 480),  # too early
        (T0 - timedelta(minutes=12), 462),
        (T0 - timedelta(minutes=9), 300),  # a cat in the globe
        (T0 - timedelta(minutes=3), 462),
        (T0 + timedelta(minutes=1), 400),  # still settling
        (T0 + timedelta(minutes=5), 451),
        (T0 + timedelta(minutes=30), 470),  # too late
    ]
    assert distances_around(T0, readings) == (462, 451)
    assert distances_around(T0, []) == (None, None)


def test_stalled_only_past_the_longest_normal_gap():
    assert not is_stalled(18)  # the longest gap before the Dec 2026 stalls
    assert not is_stalled(STALLED_CYCLES - 1)
    assert is_stalled(STALLED_CYCLES)


def test_second_empty_within_a_day_is_not_a_refill():
    empties = [(days(0), 80), (days(5), 90), (days(5.5), 50), (days(10), 85)]
    assert refills(empties) == [days(0), days(5), days(10)]


def test_needs_a_full_stretch():
    assert estimate([(days(0), 80)], spread(0, 3), days(1)) is None


def test_full_right_after_a_refill():
    empties = [(days(0), 80), (days(5), 80), (days(10), 80)]
    dispenses = spread(0, 8) + spread(5, 8)
    found = estimate(empties, dispenses, days(10.1))
    assert found.percent == 100
    assert found.capacity_dispenses == 8
    assert not found.empty
    assert found.empty_at is not None and found.empty_at > days(10)


def test_counts_down_with_dispenses():
    empties = [(days(0), 80), (days(5), 80), (days(10), 80)]
    dispenses = spread(0, 8) + spread(5, 8) + spread(10, 2)
    found = estimate(empties, dispenses, days(11.2))
    assert found.dispenses_since_refill == 2
    assert found.percent == 75


def test_dry_dispense_means_empty():
    empties = [(days(0), 80), (days(5), 80), (days(10), 80)]
    dispenses = spread(0, 8) + spread(5, 8) + spread(10, 2) + [(days(11.5), 57)]
    found = estimate(empties, dispenses, days(12))
    assert found.empty and found.percent == 0 and found.empty_at is None


def test_one_missed_refill_does_not_skew_capacity():
    # Stretch 3 ran dry after 3 dispenses (it wasn't refilled); the median ignores it.
    empties = [(days(5 * i), 80) for i in range(6)]
    dispenses = (
        spread(0, 8)
        + spread(5, 9)
        + spread(10, 3)
        + [(days(12), 55)]
        + spread(15, 8)
        + spread(20, 8)
    )
    found = estimate(empties, dispenses, days(25.1))
    assert found.capacity_dispenses == 8


def test_count_running_out_is_not_empty_until_a_dry_dispense():
    # Dec 2026: capacity 5, a fifth dispense since the refill, and it still read 75.
    empties = [(days(0), 80), (days(5), 80), (days(10), 80)]
    dispenses = spread(0, 5) + spread(5, 5) + spread(10, 5, value=75)
    found = estimate(empties, dispenses, days(13))
    assert found.percent == 0 and not found.empty and found.empty_at is None

    dry = estimate(empties, [*dispenses, (days(13), 57)], days(13.1))
    assert dry.percent == 0 and dry.empty
