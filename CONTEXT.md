# Cat Dash: domain language

Names used in code, docs and conversation. When a concept gets a new name, add it here.

## Devices

**Litter box**: a Litter-Robot 4. Reports a status code (`RDY`, `CCP`, `DFS`, faults…), the
last cat detected, clean cycles and its sensors. _Avoid_: robot, LR4 (except in adapter code).

**Clean cycle**: one rotation of the globe after a visit. It starts a fixed wait after the
last visit (`CLEAN_WAIT_MIN`); one that hasn't started well after that is **overdue**.

**Waste drawer**: the bin under the litter box. Its level is a sensor reading (%). An
**empty** is inferred when the level drops to ~0. The **fill forecast** gives
"empty it by" (the level it's usually emptied at) and "full".

**Litter**: the litter in the globe. The box's own sensor says good / needs refill / empty.

**API properties**: every litter, DFI (the drawer sensor) and dirty value Whisker sends, kept
under its API name. Saved on each change; History shows a few, unchanged. The meaning of some
is unknown.

**Hopper**: the LitterHopper add-on that tops the litter up. It has no sensor: its level is
an **estimate** from dispenses since it was assumed refilled (at the last drawer empty). It's
**empty** only once a dispense reads low; a used-up count is just "nearly empty". It has
**stalled** when many clean cycles pass with no dispense at all.

**Feeder**: a Petlibro feeder with an RFID cat reader. Reports portions dispensed, the next
meal, problems (blocked dispenser, food low, offline) and each cat's eating visits.

**Roomba**: the floor cleaner, read over its local connection. Slow and one connection at a
time, so it's polled, not streamed.

## The dashboard

**Status**: the live snapshot of every device the backend streams (`/api/stream`).

**History**: per-day data over a range (7 / 30 / 90 days): clean cycles, visits per cat,
weights, drawer levels and empties, food dispensed, eating time, and **insights** (gaps
between litter visits, litter visits around meals).

**Attention item**: something that needs a person, `critical` ("Now") or `warning`
("Soon"), shown at the top of the page. _Avoid_: alert (that's its look), problem (code name
in older files).

**Read-out**: what a card says, derived from status (and history, for cats): words, a level,
and 0–1 fractions for rings and fills. Plain data; no markup. The read-out module holds
every rule that turns device data into these.

**Data source**: where the dashboard gets status, history and the Roomba. Three of them:
**live** (the backend), **demo** (the local demo model and history snapshot) and an
in-memory one for tests.

**Demo scenario**: a named state of the demo model ("Drawer full", "Roomba stuck") that the
demo page can switch to. Also used as test cases for read-outs.
