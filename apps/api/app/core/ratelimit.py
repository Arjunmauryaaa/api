"""In-process sliding-window rate limiter.

Adequate for a single API instance. When running several instances, back this with Redis.
"""
from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import Request

from app.core.exceptions import AppError

_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)


def client_ip(request: Request) -> str:
    # Only trust X-Forwarded-For from the local Next.js proxy (first hop).
    fwd = request.headers.get("x-forwarded-for")
    peer = request.client.host if request.client else "unknown"
    if fwd and peer in ("127.0.0.1", "::1"):
        return fwd.split(",")[0].strip()
    return peer


def hit(key: str, limit: int, window_seconds: int) -> None:
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and q[0] <= now - window_seconds:
            q.popleft()
        if len(q) >= limit:
            retry = int(window_seconds - (now - q[0])) + 1
            raise AppError(429, "RATE_LIMITED", f"Too many requests. Try again in {retry} seconds.", {"retry_after": retry})
        q.append(now)
        if len(_hits) > 50_000:  # memory bound
            for k in list(_hits)[:10_000]:
                _hits.pop(k, None)


def limit(request: Request, bucket: str, per_window: int, window_seconds: int = 60) -> None:
    hit(f"{bucket}:{client_ip(request)}", per_window, window_seconds)


def reset() -> None:
    with _lock:
        _hits.clear()
