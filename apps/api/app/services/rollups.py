"""Hourly per-monitor rollups of check results (table `monitor_rollups_hourly`).

Why: whole-workspace analytics over 7d-90d would otherwise aggregate hundreds of thousands of raw
rows per request. A rollup row holds everything the dashboards need for one monitor, one UTC hour,
one status code and one failure cause:

* exact counts (checks, up, degraded, failed, apdex satisfied/tolerating),
* exact sums/min/max (latency, response bytes, DNS/connect/TLS/TTFB/transfer timings),
* a latency histogram in fixed bins (`h0`..`h78`), from which percentiles are interpolated.
  Bin edges include every edge of the dashboard histogram (100, 200, 300, 500, 800, 1200, 2000, 5000 ms),
  so the monitor histogram is exact; percentiles are accurate to within half a bin (<= ~5% of the value
  between 100 ms and 2 s).

Maintenance: `record()` is called by the check runner for every stored result (same transaction),
`rebuild()` recomputes rollups from raw rows (backfill, seed data, tests, repair) and retention deletes
rollups older than the plan history together with raw results.
"""
from __future__ import annotations

import uuid
from bisect import bisect_right
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

from sqlalchemy import text
from sqlalchemy.orm import Session

TABLE = "monitor_rollups_hourly"
DEFAULT_T_MS = 500

# lower edges of the latency bins, in ms; the last bin is open-ended
BOUNDS: list[int] = (
    list(range(0, 200, 10)) + list(range(200, 500, 20)) + list(range(500, 1200, 50)) + list(range(1200, 2000, 100))
    + list(range(2000, 5000, 250)) + list(range(5000, 10000, 1000)) + list(range(10000, 30000, 5000)) + [30000]
)
NBINS = len(BOUNDS)  # 79
H_COLS = [f"h{i}" for i in range(NBINS)]
SUM_COLS = ["checks", "up", "degraded", "failed", "lat_n", "lat_sum", "apdex_s", "apdex_t", "bytes_n", "bytes_sum",
            "dns_n", "dns_sum", "conn_n", "conn_sum", "tls_n", "tls_sum", "ttfb_n", "ttfb_sum", "xfer_n", "xfer_sum"]
MIN_COLS = ["lat_min", "bytes_min"]
MAX_COLS = ["lat_max", "bytes_max"]
KEY_COLS = ["workspace_id", "monitor_id", "client_id", "project_id", "bucket", "status_code", "cause"]


def hour_floor(dt: datetime) -> datetime:
    dt = dt.astimezone(timezone.utc)
    return dt.replace(minute=0, second=0, microsecond=0)


def bin_index(latency_ms: int) -> int:
    return max(0, bisect_right(BOUNDS, latency_ms) - 1)


def cause_for(error_type: str | None, failures: list[dict[str, Any]] | None, change_severity: str | None) -> str:
    """Failure cause of a DOWN check; mirrors incident_engine._cause."""
    if error_type:
        return error_type
    rules = {f.get("rule") for f in failures or []}
    if "status" in rules:
        return "unexpected_status"
    if rules & {"schema", "assertion", "json", "content_type"}:
        return "validation_failed"
    if change_severity == "breaking":
        return "breaking_change"
    return "failure"


CAUSE_SQL = """CASE WHEN r.outcome <> 'down' THEN '' ELSE COALESCE(r.error_type, CASE
    WHEN r.failures @> CAST('[{"rule": "status"}]' AS jsonb) THEN 'unexpected_status'
    WHEN r.failures @> CAST('[{"rule": "schema"}]' AS jsonb) OR r.failures @> CAST('[{"rule": "assertion"}]' AS jsonb)
      OR r.failures @> CAST('[{"rule": "json"}]' AS jsonb) OR r.failures @> CAST('[{"rule": "content_type"}]' AS jsonb)
      THEN 'validation_failed'
    WHEN r.change_severity = 'breaking' THEN 'breaking_change'
    ELSE 'failure' END) END"""


def percentiles(hist: list[int], qs: Iterable[float], lo: float | None = None, hi: float | None = None) -> list[float | None]:
    """percentile_cont-style ranks interpolated inside histogram bins, clamped to the observed [lo, hi]."""
    total = sum(hist)
    qs = list(qs)
    if not total:
        return [None] * len(qs)
    out: list[float | None] = []
    for q in qs:
        rank = q * (total - 1)
        cum = 0
        val: float | None = None
        for k, c in enumerate(hist):
            if not c:
                continue
            if rank < cum + c:
                lower = BOUNDS[k]
                upper = BOUNDS[k + 1] if k + 1 < NBINS else max(lower, hi or lower)
                val = lower + (upper - lower) * ((rank - cum + 0.5) / c)
                break
            cum += c
        if val is None:
            val = hi
        if val is not None:
            if lo is not None:
                val = max(val, lo)
            if hi is not None:
                val = min(val, hi)
        out.append(val)
    return out


# ---------------------------------------------------------------- write path (worker)
_COLS = KEY_COLS + SUM_COLS + MIN_COLS + MAX_COLS + H_COLS
_UPSERT = text(
    f"INSERT INTO {TABLE} ({', '.join(_COLS)}) VALUES ({', '.join(':' + c for c in _COLS)}) "
    f"ON CONFLICT (monitor_id, bucket, status_code, cause) DO UPDATE SET "
    + ", ".join(
        [f"{c} = {TABLE}.{c} + EXCLUDED.{c}" for c in SUM_COLS + H_COLS]
        + [f"{c} = LEAST({TABLE}.{c}, EXCLUDED.{c})" for c in MIN_COLS]
        + [f"{c} = GREATEST({TABLE}.{c}, EXCLUDED.{c})" for c in MAX_COLS]
    )
)


def record(db: Session, result: Any, max_response_ms: int | None) -> None:
    """Add one stored check result to its hourly rollup (call inside the result's transaction)."""
    lat = result.latency_ms
    t = max_response_ms or DEFAULT_T_MS
    down = result.outcome == "down"
    v: dict[str, Any] = {c: 0 for c in SUM_COLS + H_COLS}
    v.update({
        "workspace_id": result.workspace_id, "monitor_id": result.monitor_id, "client_id": result.client_id,
        "project_id": result.project_id, "bucket": hour_floor(result.checked_at),
        "status_code": result.status_code if result.status_code is not None else -1,
        "cause": cause_for(result.error_type, result.failures, result.change_severity) if down else "",
        "checks": 1, "up": int(result.outcome == "up"), "degraded": int(result.outcome == "degraded"), "failed": int(down),
        "lat_min": lat, "lat_max": lat, "bytes_min": result.response_bytes, "bytes_max": result.response_bytes,
    })
    if lat is not None:
        v["lat_n"], v["lat_sum"] = 1, lat
        v[H_COLS[bin_index(lat)]] = 1
        if not down and lat <= t:
            v["apdex_s"] = 1
        elif not down and lat <= 4 * t:
            v["apdex_t"] = 1
    if result.response_bytes is not None:
        v["bytes_n"], v["bytes_sum"] = 1, result.response_bytes
    for col, attr in (("dns", "dns_ms"), ("conn", "connect_ms"), ("tls", "tls_ms"), ("ttfb", "ttfb_ms")):
        x = getattr(result, attr)
        if x is not None:
            v[f"{col}_n"], v[f"{col}_sum"] = 1, x
    if lat is not None and result.ttfb_ms is not None:
        v["xfer_n"], v["xfer_sum"] = 1, max(0, lat - result.ttfb_ms)
    for k in ("workspace_id", "monitor_id", "client_id", "project_id"):
        v[k] = str(v[k])
    db.execute(_UPSERT, v)


# ---------------------------------------------------------------- rebuild (backfill / repair)
def rebuild(db: Session, workspace_id: uuid.UUID | None = None, monitor_id: uuid.UUID | None = None,
            since: datetime | None = None) -> int:
    """Recompute rollups from raw results for a workspace and/or monitor (whole hours from `since`)."""
    where_u, where_r, p = ["TRUE"], ["TRUE"], {}
    if workspace_id is not None:
        where_u.append("workspace_id = CAST(:ws AS uuid)")
        where_r.append("r.workspace_id = CAST(:ws AS uuid)")
        p["ws"] = str(workspace_id)
    if monitor_id is not None:
        where_u.append("monitor_id = CAST(:mon AS uuid)")
        where_r.append("r.monitor_id = CAST(:mon AS uuid)")
        p["mon"] = str(monitor_id)
    if since is not None:
        p["since"] = hour_floor(since)
        where_u.append("bucket >= :since")
        where_r.append("r.checked_at >= :since")
    db.execute(text(f"DELETE FROM {TABLE} WHERE {' AND '.join(where_u)}"), p)
    bounds = ", ".join(str(b) for b in BOUNDS)
    t = f"COALESCE(m.max_response_ms, {DEFAULT_T_MS})"
    sql = f"""
INSERT INTO {TABLE} ({', '.join(_COLS)})
SELECT x.workspace_id, x.monitor_id, x.client_id, x.project_id, x.bucket, x.status_code, x.cause,
  count(*), count(*) FILTER (WHERE x.outcome = 'up'), count(*) FILTER (WHERE x.outcome = 'degraded'),
  count(*) FILTER (WHERE x.outcome = 'down'),
  count(x.latency_ms), COALESCE(sum(x.latency_ms), 0),
  count(*) FILTER (WHERE x.outcome <> 'down' AND x.latency_ms <= x.t),
  count(*) FILTER (WHERE x.outcome <> 'down' AND x.latency_ms > x.t AND x.latency_ms <= 4 * x.t),
  count(x.response_bytes), COALESCE(sum(x.response_bytes), 0),
  count(x.dns_ms), COALESCE(sum(x.dns_ms), 0), count(x.connect_ms), COALESCE(sum(x.connect_ms), 0),
  count(x.tls_ms), COALESCE(sum(x.tls_ms), 0), count(x.ttfb_ms), COALESCE(sum(x.ttfb_ms), 0),
  count(x.xfer), COALESCE(sum(x.xfer), 0),
  min(x.latency_ms), min(x.response_bytes), max(x.latency_ms), max(x.response_bytes),
  {', '.join(f'count(*) FILTER (WHERE x.b = {i})' for i in range(NBINS))}
FROM (
  SELECT r.workspace_id, r.monitor_id, r.client_id, r.project_id,
    date_bin(INTERVAL '1 hour', r.checked_at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS bucket,
    COALESCE(r.status_code, -1) AS status_code, {CAUSE_SQL} AS cause,
    r.outcome, r.latency_ms, r.response_bytes, r.dns_ms, r.connect_ms, r.tls_ms, r.ttfb_ms,
    CASE WHEN r.latency_ms IS NOT NULL AND r.ttfb_ms IS NOT NULL THEN GREATEST(r.latency_ms - r.ttfb_ms, 0) END AS xfer,
    {t} AS t,
    CASE WHEN r.latency_ms IS NULL THEN NULL ELSE width_bucket(r.latency_ms, ARRAY[{bounds}]) - 1 END AS b
  FROM monitor_results r JOIN monitors m ON m.id = r.monitor_id
  WHERE {' AND '.join(where_r)}
) x
GROUP BY x.workspace_id, x.monitor_id, x.client_id, x.project_id, x.bucket, x.status_code, x.cause"""
    res = db.execute(text(sql), p)
    return res.rowcount or 0


def delete_before(db: Session, workspace_id: uuid.UUID, before: datetime) -> None:
    db.execute(text(f"DELETE FROM {TABLE} WHERE workspace_id = CAST(:ws AS uuid) AND bucket < :b"),
               {"ws": str(workspace_id), "b": hour_floor(before)})


_ = timedelta
