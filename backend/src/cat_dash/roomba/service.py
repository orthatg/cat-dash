"""On-demand status and commands, with a short cache and a pause between robot connections."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

from .client import RoombaClient, RoombaCommand
from .models import RoombaStatus
from .parse import parse_status

# The robot refuses a connection made right after another closes; wait this long between them.
DEFAULT_RECONNECT_SECONDS = 5.0


class RoombaService:
    def __init__(
        self,
        client: RoombaClient,
        *,
        device_id: str,
        timezone: str,
        cache_seconds: float = 30.0,
        timeout: float = 15.0,
        reconnect_seconds: float = DEFAULT_RECONNECT_SECONDS,
    ) -> None:
        self._client, self._device_id, self._tz = client, device_id, timezone
        self._cache_seconds, self._timeout = cache_seconds, timeout
        # The robot refuses (ECONNREFUSED) a connection made right after another one closes.
        self._reconnect_seconds = reconnect_seconds
        self._last_connection_ended = -reconnect_seconds
        self._lock = asyncio.Lock()  # the robot allows one connection: serialize
        self._cached: tuple[float, RoombaStatus] | None = None

    async def status(self, *, refresh: bool = False) -> RoombaStatus:
        async with self._lock:
            if self._cached and not refresh:
                age = time.monotonic() - self._cached[0]
                if age < self._cache_seconds:
                    return self._cached[1]
            reported = await self._talk(lambda: self._client.fetch_state(self._timeout))
            status = parse_status(
                reported, device_id=self._device_id, timezone=self._tz, now=datetime.now(UTC)
            )
            self._cached = (time.monotonic(), status)
            return status

    async def start(self) -> None:
        await self._send("start")

    async def stop(self) -> None:
        await self._send("stop")

    async def find(self) -> None:
        """Make the robot beep (only if it is off its dock)."""
        await self._send("find")

    async def set_bin_pause(self, enabled: bool) -> None:
        """Whether the robot pauses its mission when the bin is full."""
        async with self._lock:
            await self._talk(
                lambda: self._client.set_preferences({"binPause": enabled}, self._timeout)
            )
            self._cached = None

    async def _send(self, command: RoombaCommand) -> None:
        async with self._lock:
            await self._talk(lambda: self._client.send_command(command, self._timeout))
            self._cached = None  # the robot's state is about to change

    async def _talk[Result](self, call: Callable[[], Awaitable[Result]]) -> Result:
        """Run one robot connection, after the pause the robot needs since the last one.

        Call with the lock held.
        """
        pause = self._reconnect_seconds - (time.monotonic() - self._last_connection_ended)
        if pause > 0:
            await asyncio.sleep(pause)
        try:
            return await call()
        finally:
            self._last_connection_ended = time.monotonic()
