"""Try the harmless Roomba commands against the real robot and report each result.

    uv run python scripts/try_roomba_commands.py

1. `find`: the robot beeps only if it is OFF its dock; on the dock nothing happens.
2. `binPause`: reads the current value, flips it, checks the robot reports the new value,
   then ALWAYS puts the original value back.

Never sends start/stop. Close the iRobot app first: the robot accepts one local connection.
"""

from __future__ import annotations

import asyncio
import sys

from cat_dash.config import Settings
from cat_dash.roomba import MqttRoombaClient, RoombaError

# The robot has no acknowledgement and refuses a new connection right after one closes,
# so wait between every connection.
SETTLE_SECONDS = 5.0


async def read_bin_pause(client: MqttRoombaClient) -> object:
    await asyncio.sleep(SETTLE_SECONDS)
    return (await client.fetch_state(30)).get("binPause")


async def settle() -> None:
    await asyncio.sleep(SETTLE_SECONDS)


async def try_find(client: MqttRoombaClient) -> None:
    await client.send_command("find")
    print("find: sent (a beep is expected only if the robot is off its dock)")


async def try_bin_pause(client: MqttRoombaClient) -> bool:
    await settle()
    original = (await client.fetch_state(30)).get("binPause")
    if not isinstance(original, bool):
        print(f"binPause: robot reports {original!r}, not a boolean; skipping")
        return True
    print(f"binPause: currently {original}")
    try:
        await settle()
        await client.set_preferences({"binPause": not original})
        flipped = await read_bin_pause(client)
    finally:
        await settle()
        await client.set_preferences({"binPause": original})
    restored = await read_bin_pause(client)
    print(f"binPause: after flip {flipped}, after restore {restored}")
    return flipped == (not original) and restored == original


async def main() -> int:
    settings = Settings()
    if not settings.roomba_configured:
        print("Roomba not configured: see backend/.env.example")
        return 1
    client = MqttRoombaClient(
        settings.roomba_host, settings.roomba_blid, settings.roomba_password_value()
    )
    try:
        await try_find(client)
        ok = await try_bin_pause(client)
    except RoombaError as err:
        print(f"{type(err).__name__}: {err}")
        return 2
    print("PASS" if ok else "FAIL: robot did not report the expected binPause value")
    return 0 if ok else 3


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
