#!/usr/bin/env python3
"""Save the running backend's history as the demo's static snapshot (frontend/demo/snapshot.json).

The demo page never talks to the backend; it reads this file instead. Re-run this whenever the
demo's charts should show newer history:

    python3 backend/scripts/capture_demo_snapshot.py            # backend at http://localhost:8000
    python3 backend/scripts/capture_demo_snapshot.py http://host:8000

Device ids are replaced with the demo's own, so no real ids end up in the file. Cat names,
weights and visit counts stay: they're what the charts show.
"""

from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

DAYS = 90  # the longest History range; shorter ranges are sliced from it
INSIGHT_DAYS = (14, 30, 90)  # the dashboard asks for max(range, 14)
OUT = Path(__file__).resolve().parents[2] / "frontend" / "demo" / "snapshot.json"
DEMO_BOX_ID = "demo-litter-robot"


def get(base: str, path: str):
    with urllib.request.urlopen(f"{base}{path}", timeout=60) as response:
        return json.load(response)


def main() -> None:
    base = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/")
    q = urllib.parse.quote
    status = get(base, "/api/status")
    box = status["litter_boxes"][0]["device_id"]

    drawer = get(base, f"/api/litterbox/{q(box)}/drawer?days={DAYS}")
    for event in drawer.get("emptied", []):
        event["device_id"] = DEMO_BOX_ID

    def feeder_get(feeder: dict, what: str):
        return get(base, f"/api/feeder/{q(feeder['device_id'])}/{what}?days={DAYS}")

    snapshot = {
        "captured_at": datetime.now(UTC).isoformat(),
        # The local calendar day of the capture; the demo shifts every date by (today - this).
        "captured_day": datetime.now().astimezone().date().isoformat(),
        "litter_daily": get(base, f"/api/litterbox/{q(box)}/daily?days={DAYS}"),
        "litter_drawer": drawer,
        "litter_cats_daily": get(base, f"/api/litterbox/{q(box)}/cats/daily?days={DAYS}"),
        "feeders": {
            feeder["name"]: {
                "daily": feeder_get(feeder, "daily"),
                "visits_daily": feeder_get(feeder, "visits/daily"),
            }
            for feeder in status["feeders"]
        },
        "insights": {str(d): get(base, f"/api/insights?days={d}") for d in INSIGHT_DAYS},
    }
    OUT.write_text(json.dumps(snapshot, separators=(",", ":")) + "\n")
    print(f"Wrote {OUT} ({OUT.stat().st_size // 1024} KB), captured {snapshot['captured_day']}")


if __name__ == "__main__":
    main()
