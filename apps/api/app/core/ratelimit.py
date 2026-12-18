"""Rate limiting with pluggable storage.

RATE_LIMIT_BACKEND (default: `redis` when REDIS_URL is set, otherwise `memory`):
  memory    in-process sliding window. Correct for ONE API process (the default docker-compose.prod setup).
  postgres  fixed-window counters in the rate_limit_counters table, shared by every API instance.
  redis     fixed-window INCR/EXPIRE counters in Redis (needs the `redis` package and REDIS_URL).
If the shared backend is unreachable the limiter fails open (logs a warning) rather than taking the API down.

API: hit() counts + enforces; check()/record()/clear() let callers count only failures (login).
"""
from __future__ import annotations

import ipaddress
import logging
import random
import threading
import time
from collections import defaultdict, deque
from functools import lru_cache

from fastapi import Request

from app.core.config import get_settings
from app.core.exceptions import AppError

log = logging.getLogger("app.ratelimit")
_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)


@lru_cache(maxsize=8)
def _trusted_networks(spec: str) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...] | None:
    """None means "trust any proxy" (TRUSTED_PROXIES=*)."""
    if spec.strip() == "*":
        return None
    nets = []
    for part in spec.split(","):
        if part.strip():
            try:
                nets.append(ipaddress.ip_network(part.strip(), strict=False))
            except ValueError:
                continue
    return tuple(nets)


def _is_trusted(ip: str, nets) -> bool:
    if nets is None:
        return True
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return any(addr in n for n in nets)


def client_ip(request: Request) -> str:
    """The real client IP. X-Forwarded-For is honoured only when the direct peer is a trusted proxy
    (TRUSTED_PROXIES: the local Next.js proxy in development; Caddy / the Docker network in production).
    The header is walked right-to-left, skipping trusted hops, so a spoofed left-most value is ignored."""
    peer = request.client.host if request.client else "unknown"
    fwd = request.headers.get("x-forwarded-for")
    nets = _trusted_networks(get_settings().trusted_proxies)
    if not fwd or not _is_trusted(peer, nets):
        return peer
    hops = [h.strip() for h in fwd.split(",") if h.strip()]
    if nets is None:
        return hops[0] if hops else peer
    for hop in reversed(hops):
        if not _is_trusted(hop, nets):
            return hop
    return hops[0] if hops else peer


class _Limited(Exception):
    def __init__(self, retry: int):
        self.retry = max(1, retry)


def _raise(retry: int) -> None:
    raise AppError(429, "RATE_LIMITED", f"Too many requests. Try again in {retry} seconds.", {"retry_after": retry})


def backend_name() -> str:
    s = get_settings()
    name = s.rate_limit_backend.strip().lower()
    if name:
        return name
    return "redis" if s.redis_url else "memory"


# ---------------------------------------------------------------- memory (sliding window)
def _mem(key: str, limit: int, window: int, count: bool, enforce: bool) -> None:
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and q[0] <= now - window:
            q.popleft()
        if enforce and len(q) >= limit:
            raise _Limited(int(window - (now - q[0])) + 1)
        if count:
            q.append(now)
        if len(_hits) > 50_000:  # memory bound
            for k in list(_hits)[:10_000]:
                _hits.pop(k, None)


def _mem_clear(key: str) -> None:
    with _lock:
        _hits.pop(key, None)


# ---------------------------------------------------------------- postgres (fixed window)
def _pg(key: str, limit: int, window: int, count: bool, enforce: bool) -> None:
    from sqlalchemy import text

    from app.core.database import get_engine

    now = time.time()
    start = int(now // window) * window
    retry = int(start + window - now) + 1
    with get_engine().begin() as c:
        if count:
            n = c.execute(
                text(
                    "INSERT INTO rate_limit_counters (key, window_start, count, expires_at) "
                    "VALUES (:k, :w, 1, to_timestamp(:exp)) "
                    "ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_counters.count + 1 "
                    "RETURNING count"
                ),
                {"k": key[:200], "w": start, "exp": start + window},
            ).scalar_one()
            if random.random() < 0.01:  # opportunistic cleanup of expired windows
                c.execute(text("DELETE FROM rate_limit_counters WHERE expires_at < now()"))
            if enforce and n > limit:
                raise _Limited(retry)
        elif enforce:
            n = c.execute(
                text("SELECT count FROM rate_limit_counters WHERE key = :k AND window_start = :w"), {"k": key[:200], "w": start}
            ).scalar_one_or_none() or 0
            if n >= limit:
                raise _Limited(retry)


def _pg_clear(key: str) -> None:
    from sqlalchemy import text

    from app.core.database import get_engine

    with get_engine().begin() as c:
        c.execute(text("DELETE FROM rate_limit_counters WHERE key = :k"), {"k": key[:200]})


# ---------------------------------------------------------------- redis (fixed window)
_redis_client = None


def _redis():
    global _redis_client
    if _redis_client is None:
        import redis  # type: ignore[import-not-found]

        _redis_client = redis.Redis.from_url(get_settings().redis_url, socket_timeout=0.5, socket_connect_timeout=0.5)
    return _redis_client


def _rd(key: str, limit: int, window: int, count: bool, enforce: bool) -> None:
    now = time.time()
    start = int(now // window) * window
    retry = int(start + window - now) + 1
    rkey = f"pb:rl:{key}:{start}"
    r = _redis()
    if count:
        pipe = r.pipeline()
        pipe.incr(rkey)
        pipe.expire(rkey, window + 5)
        n = int(pipe.execute()[0])
        if enforce and n > limit:
            raise _Limited(retry)
    elif enforce and int(r.get(rkey) or 0) >= limit:
        raise _Limited(retry)


def _rd_clear(key: str) -> None:
    r = _redis()
    for k in r.scan_iter(match=f"pb:rl:{key}:*", count=100):
        r.delete(k)


_BACKENDS = {"memory": (_mem, _mem_clear), "postgres": (_pg, _pg_clear), "redis": (_rd, _rd_clear)}


def _run(key: str, limit: int, window: int, count: bool, enforce: bool) -> None:
    name = backend_name()
    fn = _BACKENDS.get(name, _BACKENDS["memory"])[0]
    try:
        fn(key, limit, window, count, enforce)
    except _Limited as exc:
        _raise(exc.retry)
    except Exception as exc:  # noqa: BLE001 - shared store down: fail open, keep the API up
        if name == "memory":
            raise
        log.warning("rate-limit backend %s unavailable (%s); allowing request", name, exc.__class__.__name__)


def hit(key: str, limit: int, window_seconds: int) -> None:
    """Count this request and raise 429 when `limit` requests happened within the window."""
    _run(key, limit, window_seconds, count=True, enforce=True)


def check(key: str, limit: int, window_seconds: int) -> None:
    """Raise 429 if `limit` events were already recorded in the window; records nothing."""
    _run(key, limit, window_seconds, count=False, enforce=True)


def record(key: str, window_seconds: int) -> None:
    """Record one event (e.g. a failed login) without enforcing."""
    _run(key, 1 << 30, window_seconds, count=True, enforce=False)


def clear(key: str) -> None:
    name = backend_name()
    try:
        _BACKENDS.get(name, _BACKENDS["memory"])[1](key)
    except Exception as exc:  # noqa: BLE001
        log.warning("rate-limit backend %s unavailable for clear (%s)", name, exc.__class__.__name__)


def limit(request: Request, bucket: str, per_window: int, window_seconds: int = 60) -> None:
    hit(f"{bucket}:{client_ip(request)}", per_window, window_seconds)


def reset() -> None:
    """Tests: forget every counter (memory store; plus the shared table/keys when that backend is active)."""
    with _lock:
        _hits.clear()
    if backend_name() == "postgres":
        from sqlalchemy import text

        from app.core.database import get_engine

        with get_engine().begin() as c:
            c.execute(text("DELETE FROM rate_limit_counters"))
