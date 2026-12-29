"""LitterHopper estimate: how full the hopper is, without a hopper sensor.

The LR4 doesn't report the hopper's level (its litter_level is the globe's). But every
time the hopper tops up the globe, the activity log gets "Litter Dispensed: N", where N
reads like the globe's litter level after the top-up: 67-76 normally, sliding to 53-61
once the hopper has run dry and the dispense adds little or nothing (live LR4, Oct-Nov
2026).

The house rule is to refill the hopper whenever the drawer is emptied, and it is nearly
empty by then. So:

- A refill happens at each drawer empty, except an empty within MERGE_WITHIN of the one
  before (a second emptying hours later is not a second refill; seen 2026-11-21).
- The hopper holds about as many dispenses as a refill usually lasts: the median of the
  recent stretches, so one missed refill can't skew it.
- Now: 1 - (dispenses since the refill / capacity). Only a dry dispense since the refill means
  it's empty, whatever the count says: the capacity is a guess, so a count that has run out
  (0 %) just means nearly empty.

Separately, the hopper has stalled when STALLED_CYCLES clean cycles pass with no dispense at
all, whatever the estimate says: a jam, a badly seated hopper or an empty one look the same.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median

DISPENSED = re.compile(r"^Litter Dispensed:\s*(\d+(?:\.\d+)?)")
# A dispense reading below this means the hopper had little or nothing left to give.
DRY_BELOW = 64.0
# An empty this soon after the previous one is not counted as a refill.
MERGE_WITHIN = timedelta(days=1)
# How many recent stretches (refill to refill) to learn from.
RECENT_STRETCHES = 5
# Clean cycles without a dispense that count as a stall. Normally about 6 pass between
# dispenses and at most 18; the two stalls of Dec 2026 ran to 33 and 45 (live LR4).
STALLED_CYCLES = 20
# A dispense is logged near the end of a clean cycle. The litter distance is compared between
# the readings up to it and those from SETTLE after it, when the globe is back and still.
SETTLE = timedelta(minutes=2)
DISTANCE_WINDOW = timedelta(minutes=20)


@dataclass(frozen=True)
class HopperEstimate:
    percent: float  # 0..100, by count; 0 without `empty` means nearly empty
    empty: bool  # a dry dispense since the last refill: it's out
    refilled_at: datetime
    dispenses_since_refill: int
    capacity_dispenses: float
    dispenses_per_day: float | None
    empty_at: datetime | None  # forecast; None once it's empty
    stretches_used: int


def dispense_value(text: str) -> float | None:
    """The N of "Litter Dispensed: N", or None for any other event."""
    match = DISPENSED.match(text)
    return float(match.group(1)) if match else None


def distances_around(
    dispensed_at: datetime, readings: Sequence[tuple[datetime, float]]
) -> tuple[float | None, float | None]:
    """Litter distance (mm) before and after a dispense: the median of the readings on each
    side, so one taken with a cat in the globe doesn't count for much. None without any."""
    before = [
        distance
        for read_at, distance in readings
        if dispensed_at - DISTANCE_WINDOW <= read_at < dispensed_at
    ]
    settled_at = dispensed_at + SETTLE
    after = [
        distance
        for read_at, distance in readings
        if settled_at <= read_at <= settled_at + DISTANCE_WINDOW
    ]
    return (median(before) if before else None, median(after) if after else None)


def is_stalled(cycles_since_dispense: int) -> bool:
    return cycles_since_dispense >= STALLED_CYCLES


def refills(empties: Sequence[tuple[datetime, float]]) -> list[datetime]:
    """Drawer empties that count as hopper refills (see MERGE_WITHIN)."""
    out: list[datetime] = []
    for emptied_at, _ in sorted(empties):
        if not out or emptied_at - out[-1] >= MERGE_WITHIN:
            out.append(emptied_at)
    return out


def _between(dispenses: Sequence[tuple[datetime, float]], start: datetime, end: datetime | None):
    return [(t, v) for t, v in dispenses if t > start and (end is None or t <= end)]


def _good_count(stretch: Sequence[tuple[datetime, float]]) -> int:
    """Full dispenses before the first dry one (or all of them)."""
    for i, (_, value) in enumerate(stretch):
        if value < DRY_BELOW:
            return i
    return len(stretch)


def estimate(
    empties: Sequence[tuple[datetime, float]],
    dispenses: Sequence[tuple[datetime, float]],
    now: datetime,
) -> HopperEstimate | None:
    """Hopper level from drawer empties and (time, N) dispense readings; None without
    at least one complete refill-to-refill stretch to learn from."""
    fills = refills(empties)
    if len(fills) < 2:
        return None
    dispenses = sorted(dispenses)
    stretches = [
        (start, end, _between(dispenses, start, end))
        for start, end in zip(fills, fills[1:], strict=False)
    ][-RECENT_STRETCHES:]
    counts = [_good_count(s) for _, _, s in stretches]
    capacity = median(counts)
    if capacity <= 0:
        return None
    rates = [
        len(s) / days
        for start, end, s in stretches
        if (days := (end - start).total_seconds() / 86400) > 0.5 and s
    ]
    per_day = median(rates) if rates else None

    refilled_at = fills[-1]
    since = _between(dispenses, refilled_at, None)
    good = _good_count(since)
    empty = good < len(since)
    left = 0.0 if empty else max(0.0, capacity - good)
    percent = round(100 * left / capacity, 0)
    # Counted from the last dispense (or the refill), so it holds still between dispenses.
    anchor = since[-1][0] if since else refilled_at
    empty_at = anchor + timedelta(days=left / per_day) if per_day and left > 0 else None
    if empty_at and empty_at < now:
        empty_at = now
    return HopperEstimate(
        percent=percent,
        empty=empty,
        refilled_at=refilled_at,
        dispenses_since_refill=len(since),
        capacity_dispenses=capacity,
        dispenses_per_day=round(per_day, 2) if per_day else None,
        empty_at=empty_at,
        stretches_used=len(stretches),
    )
