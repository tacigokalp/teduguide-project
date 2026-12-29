"""A small limit on login tries (A-17): at most N tries per minute for one key.

Kept in memory, which is enough because the server is one process. A restart clears it.
"""

import time
from collections import deque
from collections.abc import Callable

WINDOW_S = 60.0


class RateLimiter:
    def __init__(self, limit: int, clock: Callable[[], float] = time.monotonic) -> None:
        self.limit = limit
        self.clock = clock
        self.tries: dict[str, deque[float]] = {}

    def allow(self, key: str) -> bool:
        """Counts one try. False when this key already used all its tries of the last minute."""
        now = self.clock()
        self._forget_old(now)
        times = self.tries.setdefault(key, deque())
        if len(times) >= self.limit:
            return False
        times.append(now)
        return True

    def _forget_old(self, now: float) -> None:
        for key in list(self.tries):
            times = self.tries[key]
            while times and now - times[0] >= WINDOW_S:
                times.popleft()
            if not times:
                del self.tries[key]
