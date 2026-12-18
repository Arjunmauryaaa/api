"""Deep analytics: query and aggregation logic over monitor_results and incidents.

Everything heavy runs inside PostgreSQL (percentile_cont, date_bin, FILTER, window functions,
extract(isodow/hour)). Python only reshapes small, already-aggregated row sets (at most a few
hundred rows per query), fills empty buckets and computes derived scores.

Definitions used throughout (documented in docs/analytics-api.md):

* uptime_pct      = (up + degraded checks) / all checks * 100. Degraded is also reported separately.
* apdex           = (satisfied + tolerating / 2) / all checks, with T = monitor.max_response_ms or 500 ms.
                    satisfied: not down and latency <= T; tolerating: not down and T < latency <= 4T;
                    everything else (including every failed check) is frustrated.
* change events   = onsets of a warning/breaking response change: a flagged check whose previous flagged
                    check on the same monitor is missing, has a different severity, or is more than
                    2.5 check intervals earlier.
* health_score    = see `health_score()`.
"""
from __future__ import annotations

import math
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.diagnosis import client_headline
from app.core.exceptions import bad_request
from app.services import rollups as ru
from app.services.rollups import hour_floor

# ------------------------------------------------------------------ constants
RANGE_SPECS: dict[str, tuple[timedelta, int]] = {
    "24h": (timedelta(hours=24), 900),
    "7d": (timedelta(days=7), 3600),
    "30d": (timedelta(days=30), 21600),
    "90d": (timedelta(days=90), 86400),
}
DEFAULT_APDEX_T_MS = 500
ACTIVE_INCIDENT = ("open", "acknowledged", "investigating")
EPOCH = datetime(2000, 1, 1, tzinfo=timezone.utc)  # date_bin origin: buckets align to the UTC clock
SPARK_POINTS = 30
PCTS = ((50, 0.5), (90, 0.9), (95, 0.95), (99, 0.99))
T_EXPR = f"COALESCE(m.max_response_ms, {DEFAULT_APDEX_T_MS})"
HIST_BINS = [
    ("0-100", 0, 100), ("100-200", 100, 200), ("200-300", 200, 300), ("300-500", 300, 500),
    ("500-800", 500, 800), ("800-1200", 800, 1200), ("1200-2000", 1200, 2000),
    ("2000-5000", 2000, 5000), ("5000+", 5000, None),
]
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
STATUS_RANK = {"down": 5, "degraded": 4, "pending": 3, "operational": 2, "paused": 1}


# ------------------------------------------------------------------ small helpers
def iso(dt: datetime | None) -> str | None:
    return dt.astimezone(timezone.utc).isoformat() if dt else None


def rnd(x: Any, n: int = 1) -> float | None:
    return round(float(x), n) if x is not None else None


def pct(a: float | int | None, b: float | int | None, n: int = 3) -> float | None:
    return round(100.0 * float(a or 0) / float(b), n) if b else None


def _key(dt: datetime) -> int:
    return int(dt.timestamp())


def change(cur: Any, prev: Any) -> dict[str, Any]:
    """KPI wrapper: current, previous, absolute change and relative change (%)."""
    ch = None
    chp = None
    if isinstance(cur, (int, float)) and isinstance(prev, (int, float)):
        ch = round(cur - prev, 3)
        chp = round(100.0 * (cur - prev) / prev, 2) if prev else None
    return {"current": cur, "previous": prev, "change": ch, "change_pct": chp}


def local_ts_sql(col: str, tz: str, start: datetime, end: datetime, prefix: str = "tzb") -> tuple[str, dict[str, Any]]:
    """SQL for `col` converted to local wall-clock time in `tz`.

    Offsets (including DST transitions inside [start, end]) are computed in Python with zoneinfo and
    passed as fixed intervals, so this works even on PostgreSQL builds without a timezone database.
    """
    z = ZoneInfo(tz)

    def off(t: datetime) -> int:
        return int(t.astimezone(z).utcoffset().total_seconds())

    t = start - timedelta(hours=1)
    cur = first = off(t)
    bounds: list[tuple[datetime, int]] = []
    hour = timedelta(hours=1)
    while t <= end + hour:
        o = off(t)
        if o != cur:
            lo, hi = t - hour, t  # refine the transition to the minute
            while (hi - lo) > timedelta(minutes=1):
                mid = lo + (hi - lo) / 2
                if off(mid) == cur:
                    lo = mid
                else:
                    hi = mid
            bounds.append((hi, o))
            cur = o
        t += hour
    if not bounds:
        return f"({col} AT TIME ZONE make_interval(secs => {first}))", {}
    params: dict[str, Any] = {}
    whens = []
    prev = first
    for i, (b, o) in enumerate(bounds):
        params[f"{prefix}{i}"] = b
        whens.append(f"WHEN {col} < :{prefix}{i} THEN {prev}")
        prev = o
    return f"({col} AT TIME ZONE make_interval(secs => CASE {' '.join(whens)} ELSE {prev} END))", params


def safe_tz(name: str | None) -> str:
    try:
        ZoneInfo(name or "UTC")
        return name or "UTC"
    except (ZoneInfoNotFoundError, ValueError):
        return "UTC"


# ------------------------------------------------------------------ window
@dataclass
class Window:
    range: str
    start: datetime
    end: datetime
    bucket_seconds: int
    clamped: bool
    history_days: int
    earliest: datetime
    prev_start: datetime
    prev_end: datetime
    prev_clamped: bool
    raw: bool = False  # force exact raw-row queries (reports)

    @property
    def use_rollups(self) -> bool:
        """Hourly buckets or coarser read the hourly rollups; 15-minute windows (24h) read raw rows."""
        return not self.raw and self.bucket_seconds >= 3600

    @property
    def source(self) -> str:
        return "rollup_hourly" if self.use_rollups else "raw"

    @property
    def seconds(self) -> float:
        return (self.end - self.start).total_seconds()

    @property
    def has_prev(self) -> bool:
        return self.prev_end > self.prev_start

    def meta(self) -> dict[str, Any]:
        return {
            "range": self.range,
            "from": iso(self.start),
            "to": iso(self.end),
            "bucket_seconds": self.bucket_seconds,
            "clamped_to_plan_history": self.clamped,
            "history_days": self.history_days,
            "data_source": self.source,
            "previous_period": {
                "from": iso(self.prev_start),
                "to": iso(self.prev_end),
                "clamped_to_plan_history": self.prev_clamped,
            },
        }

    def params(self) -> dict[str, Any]:
        return {"start": self.start, "end": self.end, "pstart": self.prev_start}


def _parse_ts(v: str, label: str) -> datetime:
    try:
        d = datetime.fromisoformat(v.strip().replace("Z", "+00:00"))
    except ValueError:
        raise bad_request("INVALID_RANGE", f"'{label}' must be an ISO-8601 timestamp.")
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def bucket_for_span(seconds: float) -> int:
    if seconds <= 36 * 3600:
        return 900
    if seconds <= 10 * 86400:
        return 3600
    if seconds <= 45 * 86400:
        return 21600
    return 86400


def make_window(start: datetime, end: datetime, history_days: int, range_label: str = "custom",
                bucket_seconds: int | None = None, now: datetime | None = None) -> Window:
    now = now or datetime.now(timezone.utc)
    earliest = now - timedelta(days=history_days)
    clamped = False
    if start < earliest:
        start, clamped = earliest, True
    if end <= start:
        raise bad_request("RANGE_OUTSIDE_HISTORY", f"The requested period is outside your plan's {history_days}-day history.")
    length = end - start
    prev_end = start
    prev_start = start - length
    prev_clamped = False
    if prev_start < earliest:
        prev_start, prev_clamped = min(earliest, prev_end), True
    return Window(range_label, start, end, bucket_seconds or bucket_for_span(length.total_seconds()), clamped,
                  history_days, earliest, prev_start, prev_end, prev_clamped)


def resolve_window(range_: str | None, from_: str | None, to: str | None, history_days: int,
                   now: datetime | None = None) -> Window:
    now = now or datetime.now(timezone.utc)
    if from_ or to:
        e = _parse_ts(to, "to") if to else now
        s = _parse_ts(from_, "from") if from_ else e - timedelta(days=7)
        e = min(e, now)
        if e <= s:
            raise bad_request("INVALID_RANGE", "'to' must be after 'from'.")
        return make_window(s, e, history_days, "custom", None, now)
    r = range_ or "7d"
    if r not in RANGE_SPECS:
        raise bad_request("INVALID_RANGE", "Range must be one of 24h, 7d, 30d, 90d.")
    delta, bucket = RANGE_SPECS[r]
    return make_window(now - delta, now, history_days, r, bucket, now)


# ------------------------------------------------------------------ scope
@dataclass
class Scope:
    """Tenant + visibility + drill-down filter, rendered as SQL for any table alias."""

    ws_id: uuid.UUID
    visible: set[uuid.UUID] | None = None  # None = every client in the workspace
    client_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    monitor_id: uuid.UUID | None = None

    def sql(self, alias: str, own: str | None = None) -> tuple[str, dict[str, Any]]:
        """`own` names the dimension whose id is the table's own primary key (client|project|monitor)."""
        col = {d: (f"{alias}.id" if own == d else f"{alias}.{d}_id") for d in ("client", "project", "monitor")}
        parts = [f"{alias}.workspace_id = CAST(:ws AS uuid)"]
        p: dict[str, Any] = {"ws": str(self.ws_id)}
        if self.visible is not None:
            parts.append(f"{col['client']} = ANY(CAST(:visible AS uuid[]))")
            p["visible"] = [str(v) for v in self.visible] or [str(uuid.UUID(int=0))]
        # clients have no project/monitor column; projects have no monitor column
        missing = {"client": {"project", "monitor"}, "project": {"monitor"}}.get(own or "", set())
        for dim, val in (("client", self.client_id), ("project", self.project_id), ("monitor", self.monitor_id)):
            if val is not None:
                if dim in missing:
                    continue
                parts.append(f"{col[dim]} = CAST(:f_{dim} AS uuid)")
                p[f"f_{dim}"] = str(val)
        return " AND ".join(parts), p


def _rows(db: Session, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    return [dict(r) for r in db.execute(text(sql), params).mappings()]


def _one(db: Session, sql: str, params: dict[str, Any]) -> dict[str, Any]:
    return dict(db.execute(text(sql), params).mappings().one())


# ------------------------------------------------------------------ aggregate SQL builders
def _agg(prefix: str = "", cond: str | None = None, full: bool = True) -> str:
    def f(extra: str | None = None) -> str:
        cs = [c for c in (cond, extra) if c]
        return f" FILTER (WHERE {' AND '.join(cs)})" if cs else ""

    p = prefix
    is_up, is_deg, is_down = "r.outcome = 'up'", "r.outcome = 'degraded'", "r.outcome = 'down'"
    sat =f"r.outcome <> 'down' AND r.latency_ms <= {T_EXPR}"
    tol = f"r.outcome <> 'down' AND r.latency_ms > {T_EXPR} AND r.latency_ms <= 4 * {T_EXPR}"
    cols = [
        f"count(*){f()} AS {p}checks",
        f"count(*){f(is_up)} AS {p}up",
        f"count(*){f(is_deg)} AS {p}degraded",
        f"count(*){f(is_down)} AS {p}failed",
        f"avg(r.latency_ms){f()} AS {p}avg_ms",
        f"count(*){f(sat)} AS {p}apdex_s",
        f"count(*){f(tol)} AS {p}apdex_t",
    ]
    if full:
        arr = ", ".join(str(q) for _, q in PCTS)
        cols += [
            f"min(r.latency_ms){f()} AS {p}min_ms",
            f"max(r.latency_ms){f()} AS {p}max_ms",
            # one sort for all percentiles
            f"percentile_cont(ARRAY[{arr}]) WITHIN GROUP (ORDER BY r.latency_ms){f()} AS {p}pcts",
            f"avg(r.response_bytes){f()} AS {p}avg_bytes",
            f"avg({T_EXPR}){f()} AS {p}threshold_ms",
        ]
    return ",\n  ".join(cols)


def _stats(row: dict[str, Any], p: str = "") -> dict[str, Any]:
    def g(k: str) -> Any:
        return row.get(p + k)

    checks = int(g("checks") or 0)
    up, deg, failed = int(g("up") or 0), int(g("degraded") or 0), int(g("failed") or 0)
    out: dict[str, Any] = {
        "checks": checks,
        "up_checks": up,
        "degraded_checks": deg,
        "failed_checks": failed,
        "uptime_pct": pct(up + deg, checks),
        "degraded_pct": pct(deg, checks),
        "failure_rate_pct": pct(failed, checks),
        "avg_latency_ms": rnd(g("avg_ms")),
        "apdex": round((int(g("apdex_s") or 0) + int(g("apdex_t") or 0) / 2) / checks, 3) if checks else None,
    }
    if (p + "pcts") in row:
        arr = g("pcts") or [None] * len(PCTS)
        out.update({
            "min_latency_ms": g("min_ms"),
            "max_latency_ms": g("max_ms"),
            **{f"p{n}_latency_ms": rnd(arr[i]) for i, (n, _) in enumerate(PCTS)},
            "avg_response_bytes": rnd(g("avg_bytes"), 0),
            "apdex_threshold_ms": rnd(g("threshold_ms"), 0),
        })
    return out


# ------------------------------------------------------------------ rollup helpers
RU_SUMS = ",\n  ".join([
    "sum(u.checks) AS checks", "sum(u.up) AS up", "sum(u.degraded) AS degraded", "sum(u.failed) AS failed",
    "CAST(sum(u.lat_sum) AS float8) / NULLIF(sum(u.lat_n), 0) AS avg_ms", "sum(u.lat_n) AS lat_n",
    "sum(u.apdex_s) AS apdex_s", "sum(u.apdex_t) AS apdex_t",
    "min(u.lat_min) AS min_ms", "max(u.lat_max) AS max_ms",
    "CAST(sum(u.bytes_sum) AS float8) / NULLIF(sum(u.bytes_n), 0) AS avg_bytes",
    "min(u.bytes_min) AS min_b", "max(u.bytes_max) AS max_b",
    *[f"CAST(sum(u.{c}_sum) AS float8) / NULLIF(sum(u.{c}_n), 0) AS {c}" for c in ("dns", "conn", "tls", "ttfb", "xfer")],
    *[f"sum(u.{h}) AS {h}" for h in ru.H_COLS],
])


def _hist(row: dict[str, Any]) -> list[int]:
    return [int(row.get(h) or 0) for h in ru.H_COLS]


def _ru_pcts(row: dict[str, Any], qs: tuple[float, ...] = tuple(q for _, q in PCTS)) -> list[float | None]:
    return ru.percentiles(_hist(row), qs, row.get("min_ms"), row.get("max_ms"))


def _ru_row(row: dict[str, Any]) -> dict[str, Any]:
    """Shape a rollup aggregate row like a raw aggregate row so `_stats` can read it."""
    row = dict(row)
    row["pcts"] = _ru_pcts(row) if row.get("checks") else None
    row["threshold_ms"] = None
    return row


def _ru_bounds(start: datetime, end: datetime, end_inclusive: bool) -> tuple[datetime, datetime, str]:
    """Rollup buckets covering [start, end]: whole hours from the hour containing `start`."""
    return hour_floor(start), (end if end_inclusive else hour_floor(end)), ("<=" if end_inclusive else "<")


# ------------------------------------------------------------------ buckets
def spark_step(win: Window) -> int:
    raw = math.ceil(win.seconds / SPARK_POINTS)
    return max(win.bucket_seconds, math.ceil(raw / win.bucket_seconds) * win.bucket_seconds)


def bins(start: datetime, end: datetime, step: int, origin: datetime = EPOCH) -> list[datetime]:
    k = math.floor((start - origin).total_seconds() / step)
    t = origin + timedelta(seconds=k * step)
    out = []
    while t < end:
        out.append(t)
        t += timedelta(seconds=step)
    return out


def _bin_sql(col: str, step_param: str = "step", origin_param: str = "origin") -> str:
    return f"date_bin(make_interval(secs => :{step_param}), {col}, CAST(:{origin_param} AS timestamptz))"


def _dense(rows: list[dict[str, Any]], start: datetime, end: datetime, step: int, origin: datetime,
           fmt: Callable[[dict[str, Any] | None], dict[str, Any]], tcol: str = "t") -> list[dict[str, Any]]:
    by = {_key(r[tcol]): r for r in rows}
    keys = [_key(b) for b in bins(start, end, step, origin)]
    for k in by:
        if k not in keys:
            keys.append(k)
    keys.sort()
    return [{"t": iso(datetime.fromtimestamp(k, timezone.utc)), **fmt(by.get(k))} for k in keys]


# ------------------------------------------------------------------ health score
def grade_for(score: float | None) -> str | None:
    if score is None:
        return None
    for g, lo in (("A", 90), ("B", 80), ("C", 70), ("D", 60)):
        if score >= lo:
            return g
    return "F"


def health_score(uptime_pct: float | None, latency_ratio: float | None, open_incidents: int,
                 breaking_changes: int, *, degraded_pct: float | None = 0.0,
                 incidents_opened: int = 0) -> dict[str, Any]:
    """0-100 score; null when there is no check data.

    uptime     40 pts: linear from 99.0% (0) to 100% (40)       e.g. 99.9% -> 36, 99.5% -> 20
    latency    30 pts: p95 / threshold ratio; <=0.5 -> 30, >=2.0 -> 0, linear between
               (ratio = checks-weighted mean over monitors of p95 / T, T = max_response_ms or 500 ms)
    degraded   10 pts: 10 * (1 - degraded share / 5%), floor 0  (share of checks that were 'degraded')
    incidents  10 pts: 10 - 5 per open incident - 1 per incident opened in the period, floor 0
    changes    10 pts: 10 - 5 per breaking-change event in the period, floor 0
    Grade: A >= 90, B >= 80, C >= 70, D >= 60, otherwise F.
    """
    if uptime_pct is None:
        return {"health_score": None, "health_grade": None, "health_components": None}
    up = 40 * min(1.0, max(0.0, uptime_pct - 99.0))
    lat = 0.0 if latency_ratio is None else 30 * min(1.0, max(0.0, (2.0 - latency_ratio) / 1.5))
    deg = 10 * min(1.0, max(0.0, 1 - (degraded_pct or 0.0) / 5))
    inc = max(0.0, 10 - 5 * open_incidents - 1 * incidents_opened)
    chg = max(0.0, 10 - 5 * breaking_changes)
    score = round(up + lat + deg + inc + chg, 1)
    return {
        "health_score": score,
        "health_grade": grade_for(score),
        "health_components": {
            "uptime": round(up, 1), "latency": round(lat, 1), "degraded": round(deg, 1),
            "incidents": round(inc, 1), "changes": round(chg, 1), "latency_ratio": rnd(latency_ratio, 2),
        },
    }


def rollup_status(statuses: list[str]) -> str:
    if not statuses:
        return "no_monitors"
    return max(statuses, key=lambda s: STATUS_RANK.get(s, 0))


# ------------------------------------------------------------------ core queries
def tune(db: Session) -> None:
    """Give the analytics transaction enough sort memory to keep percentile sorts in RAM."""
    db.execute(text("SET LOCAL work_mem = '64MB'"))


def window_stats(db: Session, scope: Scope, start: datetime, end: datetime, sets: list[tuple[str, ...]],
                 end_inclusive: bool = True, rollup: bool = False) -> dict[tuple[str, ...], dict[Any, dict[str, Any]]]:
    """One scan, several groupings (GROUPING SETS). Returns {set: {key: stats}}; the key of the () set is None.

    rollup=True reads hourly rollups (exact counts/sums, histogram-interpolated percentiles)."""
    dims: list[str] = []
    for s in sets:
        for d in s:
            if d not in dims:
                dims.append(d)
    out: dict[tuple[str, ...], dict[Any, dict[str, Any]]] = {s: {} for s in sets}
    if end <= start:
        return out
    a = "u" if rollup else "r"
    w, p = scope.sql(a)
    cols = ", ".join(f"{a}.{d}" for d in dims)
    grouping = f"GROUPING({cols}) AS g" if dims else "0 AS g"
    gs = ", ".join("(" + ", ".join(f"{a}.{d}" for d in s) + ")" for s in sets)
    if rollup:
        lo, hi, op = _ru_bounds(start, end, end_inclusive)
        if hi <= lo and op == "<":
            return out
        # pre-aggregate to one row per finest key (sums/min/max are associative), then apply the grouping sets
        # to that small set: the 79 histogram sums are computed once per rollup row instead of once per set
        inner = ", ".join([*(f"sum(u.{c}) AS {c}" for c in ru.SUM_COLS + ru.H_COLS),
                           *(f"min(u.{c}) AS {c}" for c in ru.MIN_COLS),
                           *(f"max(u.{c}) AS {c}" for c in ru.MAX_COLS)])
        sql = f"""
SELECT {cols + ', ' if dims else ''}{grouping},
  {RU_SUMS}
FROM (SELECT {cols + ', ' if dims else ''}{inner}
      FROM {ru.TABLE} u
      WHERE {w} AND u.bucket >= :s AND u.bucket {op} :e
      {'GROUP BY ' + cols if dims else ''}) u
GROUP BY GROUPING SETS ({gs})"""
        params = {**p, "s": lo, "e": hi}
    else:
        op = "<=" if end_inclusive else "<"
        sql = f"""
SELECT {cols + ', ' if dims else ''}{grouping},
  {_agg()}
FROM monitor_results r JOIN monitors m ON m.id = r.monitor_id
WHERE {w} AND r.checked_at >= :s AND r.checked_at {op} :e
GROUP BY GROUPING SETS ({gs})"""
        params = {**p, "s": start, "e": end}
    by_g = {sum(1 << (len(dims) - 1 - i) for i, d in enumerate(dims) if d not in s): s for s in sets}
    for r in _rows(db, sql, params):
        s = by_g.get(r["g"])
        if s is None:
            continue
        key = r[s[0]] if len(s) == 1 else (tuple(r[d] for d in s) if s else None)
        out[s][key] = _stats(_ru_row(r) if rollup else r)
    return out


EMPTY_STATS_KEYS = ("checks", "up_checks", "degraded_checks", "failed_checks")


def _empty_stats() -> dict[str, Any]:
    return {**{k: 0 for k in EMPTY_STATS_KEYS}, "uptime_pct": None, "degraded_pct": None, "failure_rate_pct": None,
            "avg_latency_ms": None, "apdex": None, "min_latency_ms": None, "max_latency_ms": None,
            **{f"p{n}_latency_ms": None for n, _ in PCTS}, "avg_response_bytes": None, "apdex_threshold_ms": None}


def period_stats(db: Session, scope: Scope, win: Window, dims: tuple[str, ...] = ()) -> dict[str, Any]:
    """Current + previous period stats for the whole scope and each requested dimension (one scan per period)."""
    sets = [()] + [(d,) for d in dims]
    ro = win.use_rollups
    cur = window_stats(db, scope, win.start, win.end, sets, rollup=ro)
    prev = (window_stats(db, scope, win.prev_start, win.prev_end, sets, end_inclusive=False, rollup=ro)
            if win.has_prev else None)
    res: dict[str, Any] = {
        "cur": cur[()].get(None) or _empty_stats(),
        "prev": ((prev[()].get(None) or _empty_stats()) if prev is not None else None),
    }
    for d in dims:
        rows = []
        for k, st in cur[(d,)].items():
            pv = prev[(d,)].get(k) if prev is not None else None
            rows.append({**st, d: k, "prev_uptime_pct": pv["uptime_pct"] if pv else None,
                         "prev_checks": pv["checks"] if pv else (0 if prev is not None else None)})
        res[d] = rows
    return res


def kpi_query(db: Session, scope: Scope, win: Window) -> tuple[dict[str, Any], dict[str, Any] | None]:
    ps = period_stats(db, scope, win)
    return ps["cur"], ps["prev"]


def series(db: Session, scope: Scope, win: Window) -> list[dict[str, Any]]:
    if win.use_rollups:
        w, p = scope.sql("u")
        rows = _rows(db, f"""
SELECT {_bin_sql('u.bucket')} AS t, {RU_SUMS}
FROM {ru.TABLE} u WHERE {w} AND u.bucket >= :s AND u.bucket <= :end GROUP BY 1""",
                     {**p, **win.params(), "s": hour_floor(win.start), "step": win.bucket_seconds, "origin": EPOCH})
        for r in rows:
            r["failures"] = r["failed"]
            r["pc"] = _ru_pcts(r, (0.5, 0.95))
    else:
        w, p = scope.sql("r")
        sql = f"""
SELECT {_bin_sql('r.checked_at')} AS t,
  count(*) AS checks,
  count(*) FILTER (WHERE r.outcome = 'down') AS failures,
  count(*) FILTER (WHERE r.outcome = 'degraded') AS degraded,
  avg(r.latency_ms) AS avg_ms,
  percentile_cont(ARRAY[0.5, 0.95]) WITHIN GROUP (ORDER BY r.latency_ms) AS pc
FROM monitor_results r
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end
GROUP BY 1"""
        rows = _rows(db, sql, {**p, **win.params(), "step": win.bucket_seconds, "origin": EPOCH})

    def fmt(r):
        if not r:
            return {"checks": 0, "failures": 0, "degraded": 0, "uptime_pct": None, "p50": None, "p95": None, "avg": None}
        pc = r["pc"] or [None, None]
        return {"checks": r["checks"], "failures": r["failures"], "degraded": r["degraded"],
                "uptime_pct": pct(r["checks"] - r["failures"], r["checks"]),
                "p50": rnd(pc[0]), "p95": rnd(pc[1]), "avg": rnd(r["avg_ms"])}

    return _dense(rows, win.start, win.end, win.bucket_seconds, EPOCH, fmt)


def sparklines(db: Session, scope: Scope, win: Window, dim: str, metric: str) -> dict[uuid.UUID, list[dict[str, Any]]]:
    """<=30 points per dimension value; metric 'uptime' or 'latency' (avg ms). Buckets start at win.start."""
    step = spark_step(win)
    origin = win.start
    if win.use_rollups:
        # first full hour; the partial hour before it is folded into the first point (keeps <= SPARK_POINTS)
        origin = hour_floor(win.start)
        if origin < win.start:
            origin += timedelta(hours=1)
        w, p = scope.sql("u")
        cols = RU_SUMS if metric == "latency" else (
            "sum(u.checks) AS checks, sum(u.failed) AS failed, CAST(sum(u.lat_sum) AS float8) / NULLIF(sum(u.lat_n), 0) AS avg_ms")
        rows = _rows(db, f"""
SELECT u.{dim} AS k, {_bin_sql('GREATEST(u.bucket, CAST(:origin AS timestamptz))')} AS t, {cols}
FROM {ru.TABLE} u WHERE {w} AND u.bucket >= :s AND u.bucket <= :end GROUP BY 1, 2""",
                     {**p, **win.params(), "s": hour_floor(win.start), "step": step, "origin": origin})
        for r in rows:
            r["n"], r["ok"] = r["checks"], r["checks"] - r["failed"]
            r["p95"] = _ru_pcts(r, (0.95,))[0] if metric == "latency" else None
    else:
        w, p = scope.sql("r")
        p95 = ("percentile_cont(0.95) WITHIN GROUP (ORDER BY r.latency_ms)" if metric == "latency" else "NULL")
        rows = _rows(db, f"""
SELECT r.{dim} AS k, {_bin_sql('r.checked_at')} AS t, count(*) AS n,
  count(*) FILTER (WHERE r.outcome <> 'down') AS ok, avg(r.latency_ms) AS avg_ms,
  {p95} AS p95
FROM monitor_results r
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end
GROUP BY 1, 2""", {**p, **win.params(), "step": step, "origin": origin})
    grouped: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for r in rows:
        grouped.setdefault(r["k"], []).append(r)

    def fmt(r):
        if metric == "uptime":
            return {"v": pct(r["ok"], r["n"]) if r else None}
        return {"v": rnd(r["avg_ms"]) if r else None, "p95": rnd(r["p95"]) if r else None}

    return {k: _dense(v, origin, win.end, step, origin, fmt) for k, v in grouped.items()}


_CAUSE_SQL = """COALESCE(r.error_type, CASE
    WHEN r.failures @> CAST(:fs_status AS jsonb) THEN 'unexpected_status'
    WHEN r.failures @> CAST(:fs_schema AS jsonb) OR r.failures @> CAST(:fs_assert AS jsonb)
      OR r.failures @> CAST(:fs_json AS jsonb) OR r.failures @> CAST(:fs_ctype AS jsonb) THEN 'validation_failed'
    WHEN r.change_severity = 'breaking' THEN 'breaking_change'
    ELSE 'failure' END)"""
_CAUSE_PARAMS = {
    "fs_status": '[{"rule": "status"}]', "fs_schema": '[{"rule": "schema"}]', "fs_assert": '[{"rule": "assertion"}]',
    "fs_json": '[{"rule": "json"}]', "fs_ctype": '[{"rule": "content_type"}]',
}


def error_breakdown(db: Session, scope: Scope, win: Window) -> list[dict[str, Any]]:
    """Failed checks by cause. Uses the partial index on failed checks; it never needs the rollups."""
    w, p = scope.sql("r")
    sql = f"""
SELECT {_CAUSE_SQL} AS error_type, count(*) AS n, max(r.checked_at) AS last_seen,
  count(DISTINCT r.monitor_id) AS monitors
FROM monitor_results r
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end AND r.outcome = 'down'
GROUP BY 1 ORDER BY n DESC"""
    rows = _rows(db, sql, {**p, **win.params(), **_CAUSE_PARAMS})
    total = sum(r["n"] for r in rows)
    return [{"error_type": r["error_type"], "count": r["n"], "pct_of_failures": pct(r["n"], total, 2),
             "monitors": r["monitors"], "last_seen": iso(r["last_seen"])} for r in rows]


def status_codes(db: Session, scope: Scope, win: Window) -> dict[str, Any]:
    if win.use_rollups:
        w, p = scope.sql("u")
        rows = _rows(db, f"""
SELECT NULLIF(u.status_code, -1) AS code, sum(u.checks) AS n FROM {ru.TABLE} u
WHERE {w} AND u.bucket >= :s AND u.bucket <= :end GROUP BY 1 ORDER BY n DESC""",
                     {**p, **win.params(), "s": hour_floor(win.start)})
    else:
        w, p = scope.sql("r")
        rows = _rows(db, f"""
SELECT r.status_code AS code, count(*) AS n FROM monitor_results r
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end
GROUP BY 1 ORDER BY n DESC""", {**p, **win.params()})
    for r in rows:
        r["n"] = int(r["n"])
    total = sum(r["n"] for r in rows)
    classes: dict[str, int] = {}
    codes = []
    for r in rows:
        cls = f"{r['code'] // 100}xx" if r["code"] is not None else "no_response"
        classes[cls] = classes.get(cls, 0) + r["n"]
        codes.append({"code": r["code"], "class": cls, "count": r["n"], "pct": pct(r["n"], total, 2)})
    order = ["2xx", "3xx", "4xx", "5xx", "no_response"]
    cls_list = sorted(({"class": k, "count": v, "pct": pct(v, total, 2)} for k, v in classes.items()),
                      key=lambda x: order.index(x["class"]) if x["class"] in order else 9)
    return {"total": total, "classes": cls_list, "codes": codes}


def change_events(db: Session, scope: Scope, start: datetime, end: datetime) -> list[dict[str, Any]]:
    """Onsets of warning/breaking change episodes (see module docstring)."""
    w, p = scope.sql("r")
    sql = f"""
WITH flagged AS (
  SELECT r.monitor_id, r.client_id, r.project_id, r.checked_at, r.change_severity AS sev, r.changes,
    m.interval_seconds AS iv,
    lag(r.checked_at) OVER win AS prev_at, lag(r.change_severity) OVER win AS prev_sev
  FROM monitor_results r JOIN monitors m ON m.id = r.monitor_id
  WHERE {w} AND r.checked_at >= :s AND r.checked_at <= :e AND r.change_severity IN ('warning', 'breaking')
  WINDOW win AS (PARTITION BY r.monitor_id ORDER BY r.checked_at)
)
SELECT monitor_id, client_id, project_id, checked_at, sev, changes FROM flagged
WHERE prev_at IS NULL OR prev_sev <> sev OR checked_at - prev_at > make_interval(secs => iv * 2.5)
ORDER BY checked_at DESC"""
    return _rows(db, sql, {**p, "s": start, "e": end})


def incident_kpis(db: Session, scope: Scope, win: Window) -> dict[str, Any]:
    w, p = scope.sql("i")
    act = ", ".join(f"'{s}'" for s in ACTIVE_INCIDENT)
    sql = f"""
SELECT
  count(*) FILTER (WHERE i.started_at >= :start AND i.started_at <= :end) AS opened,
  count(*) FILTER (WHERE i.started_at >= :pstart AND i.started_at < :start) AS p_opened,
  count(*) FILTER (WHERE i.resolved_at >= :start AND i.resolved_at <= :end) AS resolved,
  count(*) FILTER (WHERE i.resolved_at >= :pstart AND i.resolved_at < :start) AS p_resolved,
  avg(extract(epoch FROM i.resolved_at - i.started_at)) FILTER (WHERE i.resolved_at >= :start AND i.resolved_at <= :end) AS mttr,
  avg(extract(epoch FROM i.resolved_at - i.started_at)) FILTER (WHERE i.resolved_at >= :pstart AND i.resolved_at < :start) AS p_mttr,
  avg(extract(epoch FROM i.acknowledged_at - i.started_at)) FILTER (WHERE i.acknowledged_at >= :start AND i.acknowledged_at <= :end) AS mtta,
  avg(extract(epoch FROM i.acknowledged_at - i.started_at)) FILTER (WHERE i.acknowledged_at >= :pstart AND i.acknowledged_at < :start) AS p_mtta,
  count(*) FILTER (WHERE i.status IN ({act})) AS active,
  COALESCE(sum(extract(epoch FROM LEAST(COALESCE(i.resolved_at, now()), CAST(:end AS timestamptz)) - GREATEST(i.started_at, CAST(:start AS timestamptz))))
    FILTER (WHERE i.started_at <= :end AND COALESCE(i.resolved_at, now()) >= :start), 0) AS downtime
FROM incidents i WHERE {w}"""
    r = _one(db, sql, {**p, **win.params()})
    hp = win.has_prev

    def s(v):
        return int(round(float(v))) if v is not None else None

    return {
        "incidents_opened": change(r["opened"], r["p_opened"] if hp else None),
        "incidents_resolved": change(r["resolved"], r["p_resolved"] if hp else None),
        "active_incidents": change(r["active"], None),
        "mttr_seconds": change(s(r["mttr"]), s(r["p_mttr"]) if hp else None),
        "mtta_seconds": change(s(r["mtta"]), s(r["p_mtta"]) if hp else None),
        "incident_downtime_seconds": change(s(r["downtime"]), None),
    }


def monitor_status_counts(db: Session, scope: Scope) -> dict[str, Any]:
    w, p = scope.sql("m", own="monitor")
    rows = _rows(db, f"""SELECT m.status, m.is_paused, count(*) AS n FROM monitors m
WHERE {w} AND m.archived_at IS NULL GROUP BY 1, 2""", p)
    by = {"operational": 0, "degraded": 0, "down": 0, "pending": 0, "paused": 0}
    paused_checks = 0
    for r in rows:
        by[r["status"]] = by.get(r["status"], 0) + r["n"]
        if r["is_paused"]:
            paused_checks += r["n"]
    return {"total": sum(by.values()), "by_status": by, "scheduling_paused": paused_checks}


def monitor_index(db: Session, scope: Scope) -> dict[uuid.UUID, dict[str, Any]]:
    """Monitors in scope (incl. archived, which may still have results) with names for display."""
    w, p = scope.sql("m", own="monitor")
    sql = f"""
SELECT m.id, m.name, m.method, m.status, m.is_paused, m.archived_at, m.interval_seconds, m.max_response_ms,
  m.client_id, m.project_id, m.last_checked_at, c.name AS client_name, pr.name AS project_name
FROM monitors m JOIN clients c ON c.id = m.client_id JOIN projects pr ON pr.id = m.project_id
WHERE {w}"""
    return {r["id"]: r for r in _rows(db, sql, p)}


def incident_rows(db: Session, scope: Scope, start: datetime, end: datetime, limit: int | None = None,
                  order: str = "i.started_at DESC") -> list[dict[str, Any]]:
    w, p = scope.sql("i")
    sql = f"""
SELECT i.id, i.title, i.status, i.severity, i.cause, i.started_at, i.acknowledged_at, i.resolved_at,
  i.root_cause->>'headline' AS cause_headline, i.root_cause->>'code' AS cause_code,
  i.monitor_id, i.client_id, i.project_id, m.name AS monitor_name, c.name AS client_name,
  extract(epoch FROM COALESCE(i.resolved_at, now()) - i.started_at) AS dur
FROM incidents i JOIN monitors m ON m.id = i.monitor_id JOIN clients c ON c.id = i.client_id
WHERE {w} AND i.started_at <= :e AND COALESCE(i.resolved_at, now()) >= :s
ORDER BY {order}""" + (f" LIMIT {int(limit)}" if limit else "")
    return _rows(db, sql, {**p, "s": start, "e": end})


def incident_out(r: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(r["id"]),
        "title": r["title"],
        "status": r["status"],
        "severity": r["severity"],
        "cause": r["cause"],
        "monitor_id": str(r["monitor_id"]),
        "monitor_name": r["monitor_name"],
        "client_id": str(r["client_id"]),
        "client_name": r["client_name"],
        "started_at": iso(r["started_at"]),
        "acknowledged_at": iso(r["acknowledged_at"]),
        "resolved_at": iso(r["resolved_at"]),
        "duration_seconds": int(r["dur"]) if r["dur"] is not None else None,
        "ongoing": r["resolved_at"] is None,
        "cause_headline": r.get("cause_headline"),
        "cause_code": r.get("cause_code"),
    }


def incidents_by(db: Session, scope: Scope, win: Window, dim: str) -> dict[uuid.UUID, dict[str, int]]:
    w, p = scope.sql("i")
    act = ", ".join(f"'{s}'" for s in ACTIVE_INCIDENT)
    sql = f"""
SELECT i.{dim} AS k,
  count(*) FILTER (WHERE i.started_at >= :start AND i.started_at <= :end) AS opened,
  count(*) FILTER (WHERE i.status IN ({act})) AS open_now
FROM incidents i WHERE {w} GROUP BY 1"""
    return {r["k"]: {"incidents": r["opened"], "open_incidents": r["open_now"]} for r in _rows(db, sql, {**p, **win.params()})}


def latency_ratio(monitor_rows: list[dict[str, Any]], index: dict[uuid.UUID, dict[str, Any]]) -> float | None:
    """Checks-weighted mean of p95 / T over monitors."""
    num = den = 0.0
    for r in monitor_rows:
        if r["p95_latency_ms"] is None or not r["checks"]:
            continue
        m = index.get(r["monitor_id"])
        t = (m and m["max_response_ms"]) or DEFAULT_APDEX_T_MS
        num += r["checks"] * r["p95_latency_ms"] / t
        den += r["checks"]
    return num / den if den else None


# ------------------------------------------------------------------ uptime calendar & SLA
def uptime_calendar(db: Session, scope: Scope, tz: str, days: int, earliest: datetime,
                    end: datetime | None = None, rollup: bool = False) -> list[dict[str, Any]]:
    """One row per local day (workspace timezone), ending today (or on `end`).

    rollup=True assigns each hourly rollup to the local day of its start; for zones with a half-hour offset the
    hour that straddles local midnight is counted on the earlier day."""
    z = ZoneInfo(tz)
    end = end or datetime.now(timezone.utc)
    last_day = end.astimezone(z).date()
    first_day = last_day - timedelta(days=days - 1)
    start = max(datetime.combine(first_day, time.min, z).astimezone(timezone.utc), earliest)
    first_day = max(first_day, start.astimezone(z).date())
    if rollup:
        w, p = scope.sql("u")
        lr, lp = local_ts_sql("u.bucket", tz, hour_floor(start), end)
        rows = _rows(db, f"""
SELECT CAST({lr} AS date) AS d, sum(u.checks) AS n, sum(u.failed) AS failed, sum(u.degraded) AS degraded,
  CAST(sum(u.lat_sum) AS float8) / NULLIF(sum(u.lat_n), 0) AS avg_ms
FROM {ru.TABLE} u WHERE {w} AND u.bucket >= :s AND u.bucket <= :e GROUP BY 1""",
                     {**p, **lp, "s": hour_floor(start), "e": end})
        for r in rows:
            r["n"], r["failed"], r["degraded"] = int(r["n"]), int(r["failed"]), int(r["degraded"])
    else:
        w, p = scope.sql("r")
        lr, lp = local_ts_sql("r.checked_at", tz, start, end)
        rows = _rows(db, f"""
SELECT CAST({lr} AS date) AS d, count(*) AS n,
  count(*) FILTER (WHERE r.outcome = 'down') AS failed, count(*) FILTER (WHERE r.outcome = 'degraded') AS degraded,
  avg(r.latency_ms) AS avg_ms
FROM monitor_results r WHERE {w} AND r.checked_at >= :s AND r.checked_at <= :e GROUP BY 1""", {**p, **lp, "s": start, "e": end})
    wi, pi = scope.sql("i")
    li, lip = local_ts_sql("i.started_at", tz, start, end)
    inc = {r["d"]: r["n"] for r in _rows(db, f"""
SELECT CAST({li} AS date) AS d, count(*) AS n FROM incidents i
WHERE {wi} AND i.started_at >= :s AND i.started_at <= :e GROUP BY 1""", {**pi, **lip, "s": start, "e": end})}
    by = {r["d"]: r for r in rows}
    out = []
    d = first_day
    while d <= last_day:
        r = by.get(d)
        out.append({
            "date": d.isoformat(),
            "uptime_pct": pct(r["n"] - r["failed"], r["n"]) if r else None,
            "checks": r["n"] if r else 0,
            "failures": r["failed"] if r else 0,
            "degraded": r["degraded"] if r else 0,
            "avg_latency_ms": rnd(r["avg_ms"]) if r else None,
            "incident_count": inc.get(d, 0),
        })
        d += timedelta(days=1)
    return out


def downtime_spans(db: Session, scope: Scope, start: datetime, end: datetime) -> dict[uuid.UUID, dict[str, Any]]:
    """Per monitor: islands of consecutive failed checks. A new span starts when the gap to the previous
    failed check exceeds 1.5 x the check interval. Each failed check stands for one interval of downtime."""
    w, p = scope.sql("r")
    sql = f"""
WITH d AS (
  SELECT r.monitor_id, r.checked_at, m.interval_seconds AS iv,
    lag(r.checked_at) OVER (PARTITION BY r.monitor_id ORDER BY r.checked_at) AS prev
  FROM monitor_results r JOIN monitors m ON m.id = r.monitor_id
  WHERE {w} AND r.checked_at >= :s AND r.checked_at <= :e AND r.outcome = 'down'
), g AS (
  SELECT monitor_id, iv, checked_at,
    sum(CASE WHEN prev IS NULL OR checked_at - prev > make_interval(secs => iv * 1.5) THEN 1 ELSE 0 END)
      OVER (PARTITION BY monitor_id ORDER BY checked_at) AS span_id
  FROM d
)
SELECT monitor_id, span_id, count(*) AS n, max(iv) AS iv, min(checked_at) AS started FROM g GROUP BY 1, 2"""
    out: dict[uuid.UUID, dict[str, Any]] = {}
    for r in _rows(db, sql, {**p, "s": start, "e": end}):
        secs = int(r["n"]) * int(r["iv"])
        o = out.setdefault(r["monitor_id"], {"downtime_seconds": 0, "spans": 0, "longest_span_seconds": 0})
        o["downtime_seconds"] += secs
        o["spans"] += 1
        o["longest_span_seconds"] = max(o["longest_span_seconds"], secs)
    return out


def sla_block(db: Session, scope: Scope, win: Window, target: float, achieved: float | None,
              monitor_checks: dict[uuid.UUID, int], names: dict[uuid.UUID, str]) -> dict[str, Any]:
    spans = downtime_spans(db, scope, win.start, win.end)
    window_s = int(win.seconds)
    allowed = int(round(window_s * (1 - target / 100)))
    per = []
    for mid, n in monitor_checks.items():
        if not n:
            continue
        s = spans.get(mid, {"downtime_seconds": 0, "spans": 0, "longest_span_seconds": 0})
        per.append({"monitor_id": str(mid), "monitor_name": names.get(mid), **s,
                    "met": s["downtime_seconds"] <= allowed})
    per.sort(key=lambda x: -x["downtime_seconds"])
    # One source of truth (audit A-04): the downtime spans of the WORST API drive everything below:
    # downtime used, error budget, achieved % and met / missed. They can never contradict each other.
    actual = per[0]["downtime_seconds"] if per else 0
    time_pct = round(100 * (1 - actual / window_s), 3) if per and window_s else None
    return {
        "target_pct": target,
        "achieved_pct": time_pct,
        "check_uptime_pct": achieved,
        "met": (actual <= allowed) if per else None,
        "window_seconds": window_s,
        "allowed_downtime_seconds": allowed,
        "actual_downtime_seconds": actual if per else None,
        "error_budget_remaining_seconds": (allowed - actual) if per else None,
        "error_budget_used_pct": pct(actual, allowed, 1) if per and allowed else None,
        "worst_monitor_downtime_seconds": per[0]["downtime_seconds"] if per else None,
        "monitors_meeting_target": sum(1 for x in per if x["met"]),
        "monitors_total": len(per),
        "per_monitor": per,
        "method": (
            "Downtime is estimated per monitor from spans of consecutive failed checks: each failed check counts as one "
            "check interval of downtime, and a gap longer than 1.5 intervals starts a new span. actual_downtime_seconds is "
            "the downtime of the worst monitor (the SLA is met only when every API is within budget); achieved_pct = "
            "100 x (1 - actual / window); met = actual <= allowed; allowed_downtime_seconds = window x (1 - target/100). "
            "check_uptime_pct is the separate check-based uptime ((up + degraded) / all checks)."
        ),
    }


# ------------------------------------------------------------------ endpoint builders
def portfolio(db: Session, scope: Scope, win: Window, *, tz: str = "UTC",
              extra_dims: tuple[str, ...] = ()) -> dict[str, Any]:
    tune(db)
    ps = period_stats(db, scope, win, ("monitor_id", "client_id", *extra_dims))
    cur, prev = ps["cur"], ps["prev"] or {}
    events = change_events(db, scope, win.prev_start if win.has_prev else win.start, win.end)
    ev_cur = [e for e in events if e["checked_at"] >= win.start]
    ev_prev = [e for e in events if e["checked_at"] < win.start] if win.has_prev else None

    def ev_count(evs, sev):
        return None if evs is None else sum(1 for e in evs if e["sev"] == sev)

    status = monitor_status_counts(db, scope)
    kpis = {
        "uptime_pct": change(cur["uptime_pct"], prev.get("uptime_pct")),
        "degraded_pct": change(cur["degraded_pct"], prev.get("degraded_pct")),
        "checks": change(cur["checks"], prev.get("checks")),
        "failed_checks": change(cur["failed_checks"], prev.get("failed_checks")),
        "degraded_checks": change(cur["degraded_checks"], prev.get("degraded_checks")),
        "avg_latency_ms": change(cur["avg_latency_ms"], prev.get("avg_latency_ms")),
        "p50_latency_ms": change(cur["p50_latency_ms"], prev.get("p50_latency_ms")),
        "p95_latency_ms": change(cur["p95_latency_ms"], prev.get("p95_latency_ms")),
        "p99_latency_ms": change(cur["p99_latency_ms"], prev.get("p99_latency_ms")),
        "apdex": change(cur["apdex"], prev.get("apdex")),
        **incident_kpis(db, scope, win),
        "breaking_changes": change(ev_count(ev_cur, "breaking"), ev_count(ev_prev, "breaking")),
        "warning_changes": change(ev_count(ev_cur, "warning"), ev_count(ev_prev, "warning")),
        "monitors_total": change(status["total"], None),
    }

    index = monitor_index(db, scope)
    mon_rows = ps["monitor_id"]
    for r in mon_rows:
        m = index.get(r["monitor_id"])
        r["client_id"] = m["client_id"] if m else None
        r["project_id"] = m["project_id"] if m else None

    # ---- clients
    wc, pc = scope.sql("c", own="client")
    client_list = _rows(db, f"SELECT c.id, c.name FROM clients c WHERE {wc} AND c.deleted_at IS NULL ORDER BY c.name", pc)
    c_stats = {r["client_id"]: r for r in ps["client_id"]}
    c_inc = incidents_by(db, scope, win, "client_id")
    c_spark = sparklines(db, scope, win, "client_id", "uptime")
    clients = []
    for c in client_list:
        cid = c["id"]
        st = c_stats.get(cid)
        mons = [m for m in index.values() if m["client_id"] == cid and m["archived_at"] is None]
        inc = c_inc.get(cid, {"incidents": 0, "open_incidents": 0})
        brk = sum(1 for e in ev_cur if e["client_id"] == cid and e["sev"] == "breaking")
        ratio = latency_ratio([r for r in mon_rows if r["client_id"] == cid], index)
        uptime = st["uptime_pct"] if st else None
        clients.append({
            "id": str(cid),
            "name": c["name"],
            "monitors": len(mons),
            "checks": st["checks"] if st else 0,
            "failed_checks": st["failed_checks"] if st else 0,
            "uptime_pct": uptime,
            "prev_uptime_pct": st["prev_uptime_pct"] if st else None,
            "p50_latency_ms": st["p50_latency_ms"] if st else None,
            "p95": st["p95_latency_ms"] if st else None,
            "p95_latency_ms": st["p95_latency_ms"] if st else None,
            "avg_latency_ms": st["avg_latency_ms"] if st else None,
            "apdex": st["apdex"] if st else None,
            "incidents": inc["incidents"],
            "open_incidents": inc["open_incidents"],
            "breaking_changes": brk,
            "worst_status": rollup_status([m["status"] for m in mons]),
            **health_score(uptime, ratio, inc["open_incidents"], brk, degraded_pct=st["degraded_pct"] if st else None,
                            incidents_opened=inc["incidents"]),
            "sparkline": c_spark.get(cid, []),
        })

    # ---- top lists
    def mon_ref(r, metric, value):
        m = index.get(r["monitor_id"]) or {}
        return {"id": str(r["monitor_id"]), "name": m.get("name"), "client_id": str(m.get("client_id")) if m else None,
                "client_name": m.get("client_name"), "metric": metric, "value": value, "checks": r["checks"]}

    slow = sorted((r for r in mon_rows if r["p95_latency_ms"] is not None), key=lambda r: -r["p95_latency_ms"])[:5]
    failing = sorted((r for r in mon_rows if r["failed_checks"]), key=lambda r: -r["failed_checks"])[:5]

    return {
        **win.meta(),
        "timezone": tz,
        "kpis": kpis,
        "monitors_by_status": status["by_status"],
        "monitors_scheduling_paused": status["scheduling_paused"],
        "series": series(db, scope, win),
        "clients": clients,
        "top_slowest": [{**mon_ref(r, "p95_latency_ms", r["p95_latency_ms"]), "p95_latency_ms": r["p95_latency_ms"]} for r in slow],
        "top_failing": [{**mon_ref(r, "failed_checks", r["failed_checks"]), "failed_checks": r["failed_checks"],
                         "failure_rate_pct": r["failure_rate_pct"]} for r in failing],
        "error_breakdown": error_breakdown(db, scope, win),
        "status_codes": status_codes(db, scope, win),
        "recent_incidents": [incident_out(r) for r in incident_rows(db, scope, win.start, win.end, 10)],
        "_internal": {"mon_rows": mon_rows, "index": index, "ev_cur": ev_cur, "cur": cur, "ps": ps},
    }


def client_detail(db: Session, scope: Scope, win: Window, *, tz: str, target: float, client: dict[str, Any]) -> dict[str, Any]:
    out = portfolio(db, scope, win, tz=tz, extra_dims=("project_id",))
    internal = out.pop("_internal")
    mon_rows, index, ev_cur, cur = internal["mon_rows"], internal["index"], internal["ev_cur"], internal["cur"]
    health = health_score(cur["uptime_pct"], latency_ratio(mon_rows, index),
                          out["kpis"]["active_incidents"]["current"] or 0,
                          sum(1 for e in ev_cur if e["sev"] == "breaking"), degraded_pct=cur["degraded_pct"],
                          incidents_opened=out["kpis"]["incidents_opened"]["current"] or 0)

    # ---- projects
    wp, pp = scope.sql("pr", own="project")
    projects = _rows(db, f"SELECT pr.id, pr.name, pr.environment FROM projects pr WHERE {wp} AND pr.deleted_at IS NULL ORDER BY pr.name", pp)
    p_stats = {r["project_id"]: r for r in internal["ps"]["project_id"]}
    p_inc = incidents_by(db, scope, win, "project_id")
    proj_out = []
    for pr in projects:
        st = p_stats.get(pr["id"])
        mons = [m for m in index.values() if m["project_id"] == pr["id"] and m["archived_at"] is None]
        inc = p_inc.get(pr["id"], {"incidents": 0, "open_incidents": 0})
        brk = sum(1 for e in ev_cur if e["project_id"] == pr["id"] and e["sev"] == "breaking")
        uptime = st["uptime_pct"] if st else None
        proj_out.append({
            "id": str(pr["id"]), "name": pr["name"], "environment": pr["environment"], "monitors": len(mons),
            "checks": st["checks"] if st else 0, "failed_checks": st["failed_checks"] if st else 0,
            "uptime_pct": uptime, "prev_uptime_pct": st["prev_uptime_pct"] if st else None,
            "p50_latency_ms": st["p50_latency_ms"] if st else None, "p95_latency_ms": st["p95_latency_ms"] if st else None,
            "avg_latency_ms": st["avg_latency_ms"] if st else None, "apdex": st["apdex"] if st else None,
            "incidents": inc["incidents"], "open_incidents": inc["open_incidents"], "breaking_changes": brk,
            "worst_status": rollup_status([m["status"] for m in mons]),
            **health_score(uptime, latency_ratio([r for r in mon_rows if r["project_id"] == pr["id"]], index),
                           inc["open_incidents"], brk, degraded_pct=st["degraded_pct"] if st else None,
                           incidents_opened=inc["incidents"]),
        })

    # ---- monitors
    m_stats = {r["monitor_id"]: r for r in mon_rows}
    m_inc = incidents_by(db, scope, win, "monitor_id")
    m_spark = sparklines(db, scope, win, "monitor_id", "latency")
    last = last_results(db, scope)
    monitors = []
    for mid, m in sorted(index.items(), key=lambda kv: (kv[1]["project_name"], kv[1]["name"])):
        st = m_stats.get(mid)
        if m["archived_at"] is not None and not st:
            continue
        lr = last.get(mid) or {}
        monitors.append({
            "id": str(mid), "name": m["name"], "method": m["method"], "project_id": str(m["project_id"]),
            "project_name": m["project_name"], "archived": m["archived_at"] is not None, "is_paused": m["is_paused"],
            "interval_seconds": m["interval_seconds"], "apdex_threshold_ms": m["max_response_ms"] or DEFAULT_APDEX_T_MS,
            "checks": st["checks"] if st else 0, "failures": st["failed_checks"] if st else 0,
            "degraded": st["degraded_checks"] if st else 0,
            "uptime_pct": st["uptime_pct"] if st else None, "prev_uptime_pct": st["prev_uptime_pct"] if st else None,
            "p50_latency_ms": st["p50_latency_ms"] if st else None, "p95_latency_ms": st["p95_latency_ms"] if st else None,
            "avg_latency_ms": st["avg_latency_ms"] if st else None, "apdex": st["apdex"] if st else None,
            "incidents": m_inc.get(mid, {}).get("incidents", 0), "open_incidents": m_inc.get(mid, {}).get("open_incidents", 0),
            "last_status": m["status"], "last_outcome": lr.get("outcome"), "last_status_code": lr.get("status_code"),
            "last_latency_ms": lr.get("latency_ms"), "last_checked_at": iso(lr.get("checked_at") or m["last_checked_at"]),
            "sparkline": m_spark.get(mid, []),
        })

    calendar = uptime_calendar(db, scope, tz, min(90, win.history_days), win.earliest, rollup=not win.raw)
    names = {mid: m["name"] for mid, m in index.items()}
    sla = sla_block(db, scope, win, target, cur["uptime_pct"], {r["monitor_id"]: r["checks"] for r in mon_rows}, names)
    return {
        **out,
        "client": {**client, **health},
        "projects": proj_out,
        "monitors": monitors,
        "uptime_calendar": calendar,
        "sla": sla,
    }


def last_results(db: Session, scope: Scope) -> dict[uuid.UUID, dict[str, Any]]:
    w, p = scope.sql("m", own="monitor")
    sql = f"""
SELECT m.id AS monitor_id, lr.outcome, lr.status_code, lr.latency_ms, lr.checked_at
FROM monitors m CROSS JOIN LATERAL (
  SELECT r.outcome, r.status_code, r.latency_ms, r.checked_at FROM monitor_results r
  WHERE r.monitor_id = m.id ORDER BY r.checked_at DESC LIMIT 1) lr
WHERE {w}"""
    return {r["monitor_id"]: r for r in _rows(db, sql, p)}


def histogram(db: Session, scope: Scope, win: Window) -> list[dict[str, Any]]:
    if win.use_rollups:
        # rollup bin edges include every display edge, so this is exact
        w, p = scope.sql("u")
        r = _one(db, f"SELECT {RU_SUMS} FROM {ru.TABLE} u WHERE {w} AND u.bucket >= :s AND u.bucket <= :end",
                 {**p, **win.params(), "s": hour_floor(win.start)})
        hist = _hist(r)
        by: dict[int, int] = {-1: int(r["checks"] or 0) - int(r["lat_n"] or 0)}
        for k, c in enumerate(hist):
            lat = ru.BOUNDS[k]
            i = next(i for i, (_, lo, hi) in enumerate(HIST_BINS) if hi is None or lat < hi)
            by[i] = by.get(i, 0) + c
    else:
        w, p = scope.sql("r")
        cases = " ".join(f"WHEN r.latency_ms < {hi} THEN {i}" for i, (_, _, hi) in enumerate(HIST_BINS) if hi is not None)
        sql = f"""
SELECT CASE WHEN r.latency_ms IS NULL THEN -1 {cases} ELSE {len(HIST_BINS) - 1} END AS b, count(*) AS n
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end GROUP BY 1"""
        by = {r["b"]: r["n"] for r in _rows(db, sql, {**p, **win.params()})}
    total = sum(by.values())
    out = [{"bin": label, "min_ms": lo, "max_ms": hi, "count": by.get(i, 0), "pct": pct(by.get(i, 0), total, 2)}
           for i, (label, lo, hi) in enumerate(HIST_BINS)]
    out.append({"bin": "no_response", "min_ms": None, "max_ms": None, "count": by.get(-1, 0), "pct": pct(by.get(-1, 0), total, 2)})
    return out


def heatmap(db: Session, scope: Scope, win: Window, tz: str) -> dict[str, Any]:
    if win.use_rollups:
        w, p = scope.sql("u")
        lt, lp = local_ts_sql("u.bucket", tz, hour_floor(win.start), win.end)
        sql = f"""
SELECT CAST(extract(isodow FROM {lt}) AS int) - 1 AS dow, CAST(extract(hour FROM {lt}) AS int) AS h,
  CAST(sum(u.checks) AS int) AS n, CAST(sum(u.failed) AS int) AS failed,
  CAST(sum(u.lat_sum) AS float8) / NULLIF(sum(u.lat_n), 0) AS avg_ms
FROM {ru.TABLE} u WHERE {w} AND u.bucket >= :s AND u.bucket <= :end GROUP BY 1, 2"""
        params = {**p, **win.params(), **lp, "s": hour_floor(win.start)}
    else:
        w, p = scope.sql("r")
        lt, lp = local_ts_sql("r.checked_at", tz, win.start, win.end)
        sql = f"""
SELECT CAST(extract(isodow FROM {lt}) AS int) - 1 AS dow,
  CAST(extract(hour FROM {lt}) AS int) AS h,
  count(*) AS n, count(*) FILTER (WHERE r.outcome = 'down') AS failed, avg(r.latency_ms) AS avg_ms
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end GROUP BY 1, 2"""
        params = {**p, **win.params(), **lp}
    by = {(r["dow"], r["h"]): r for r in _rows(db, sql, params)}
    cells = []
    for d in range(7):
        row = []
        for h in range(24):
            r = by.get((d, h))
            row.append({"weekday": d, "hour": h, "checks": r["n"] if r else 0,
                        "avg_latency": rnd(r["avg_ms"]) if r else None,
                        "failure_rate": pct(r["failed"], r["n"], 2) if r else None})
        cells.append(row)
    return {"timezone": tz, "weekdays": WEEKDAYS, "hours": list(range(24)), "cells": cells}


def _failure_label(rule: str | None, path: str | None, op: str | None, kind: str | None, source: str | None) -> str:
    if rule == "assertion":
        target = f"header {path}" if source == "header" else (path or "$")
        return f"{target} {op}" if op else target
    if rule == "schema":
        return f"Schema {kind or 'error'} at {path or '$'}"
    return {"status": "HTTP status", "content_type": "Content type", "json": "Valid JSON body"}.get(
        rule or "", f"Request {kind}" if rule == "request" and kind else (rule or "unknown"))


def assertion_failures(db: Session, scope: Scope, win: Window, limit: int = 20) -> list[dict[str, Any]]:
    w, p = scope.sql("r")
    sql = f"""
SELECT f->>'rule' AS rule, f->>'path' AS path, f->>'operator' AS op, f->>'kind' AS kind, f->>'source' AS source,
  count(*) AS n, max(r.checked_at) AS last_seen, min(r.checked_at) AS first_seen,
  (array_agg(f->>'message' ORDER BY r.checked_at DESC))[1] AS example
FROM monitor_results r CROSS JOIN LATERAL jsonb_array_elements(r.failures) AS f
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end AND jsonb_array_length(r.failures) > 0
GROUP BY 1, 2, 3, 4, 5 ORDER BY n DESC LIMIT {int(limit)}"""
    return [{
        "label": _failure_label(r["rule"], r["path"], r["op"], r["kind"], r["source"]),
        "rule": r["rule"], "path": r["path"], "operator": r["op"], "kind": r["kind"], "source": r["source"],
        "count": r["n"], "first_seen": iso(r["first_seen"]), "last_seen": iso(r["last_seen"]),
        "example_message": (r["example"] or "")[:300],
    } for r in _rows(db, sql, {**p, **win.params()})]


def _change_summary(changes: list[dict[str, Any]]) -> str:
    msgs = [c.get("message") or f"{c.get('kind')} {c.get('path')}" for c in (changes or [])
            if c.get("severity") in ("breaking", "warning")] or [c.get("message", "") for c in (changes or [])]
    s = "; ".join(m for m in msgs[:3] if m)
    return s + (f" (+{len(msgs) - 3} more)" if len(msgs) > 3 else "")


def changes_block(db: Session, scope: Scope, win: Window) -> dict[str, Any]:
    w, p = scope.sql("r")
    counts = {r["sev"]: r["n"] for r in _rows(db, f"""
SELECT r.change_severity AS sev, count(*) AS n FROM monitor_results r
WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end AND r.change_severity IS NOT NULL GROUP BY 1""",
                                              {**p, **win.params()})}
    events = change_events(db, scope, win.start, win.end)
    return {
        "checks_by_severity": {k: counts.get(k, 0) for k in ("none", "informational", "warning", "breaking")},
        "events_by_severity": {k: sum(1 for e in events if e["sev"] == k) for k in ("warning", "breaking")},
        "recent": [{
            "checked_at": iso(e["checked_at"]), "severity": e["sev"], "summary": _change_summary(e["changes"]),
            "changes": [{"kind": c.get("kind"), "path": c.get("path"), "severity": c.get("severity")} for c in (e["changes"] or [])[:20]],
        } for e in events[:20]],
    }


def monitor_detail(db: Session, scope: Scope, win: Window, *, tz: str, target: float, monitor: Any,
                   client_name: str, project_name: str) -> dict[str, Any]:
    tune(db)
    cur, prev = kpi_query(db, scope, win)
    prev = prev or {}
    if win.use_rollups:
        wu, pu = scope.sql("u")
        params = {**pu, **win.params(), "s": hour_floor(win.start), "step": win.bucket_seconds, "origin": EPOCH}
        rows = _rows(db, f"SELECT {_bin_sql('u.bucket')} AS t, {RU_SUMS} FROM {ru.TABLE} u "
                         f"WHERE {wu} AND u.bucket >= :s AND u.bucket <= :end GROUP BY 1", params)
        for r in rows:
            r.update(n=int(r["checks"]), failed=int(r["failed"]), degraded=int(r["degraded"]), transfer=r["xfer"],
                     avg_b=r["avg_bytes"], pc=_ru_pcts(r, (0.5, 0.95, 0.99)))
        tot = _one(db, f"SELECT {RU_SUMS} FROM {ru.TABLE} u WHERE {wu} AND u.bucket >= :s AND u.bucket <= :end", params)
        tot.update(transfer=tot["xfer"], total=tot["avg_ms"])
    else:
        w, p = scope.sql("r")
        rows = _rows(db, f"""
SELECT {_bin_sql('r.checked_at')} AS t, count(*) AS n, count(*) FILTER (WHERE r.outcome = 'down') AS failed,
  count(*) FILTER (WHERE r.outcome = 'degraded') AS degraded,
  min(r.latency_ms) AS min_ms, max(r.latency_ms) AS max_ms, avg(r.latency_ms) AS avg_ms,
  percentile_cont(ARRAY[0.5, 0.95, 0.99]) WITHIN GROUP (ORDER BY r.latency_ms) AS pc,
  avg(r.dns_ms) AS dns, avg(r.connect_ms) AS conn, avg(r.tls_ms) AS tls, avg(r.ttfb_ms) AS ttfb,
  avg(GREATEST(r.latency_ms - r.ttfb_ms, 0)) AS transfer,
  avg(r.response_bytes) AS avg_b, min(r.response_bytes) AS min_b, max(r.response_bytes) AS max_b
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end GROUP BY 1""",
                     {**p, **win.params(), "step": win.bucket_seconds, "origin": EPOCH})
        tot = _one(db, f"""
SELECT avg(r.dns_ms) AS dns, avg(r.connect_ms) AS conn, avg(r.tls_ms) AS tls, avg(r.ttfb_ms) AS ttfb,
  avg(GREATEST(r.latency_ms - r.ttfb_ms, 0)) AS transfer, avg(r.latency_ms) AS total
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end""", {**p, **win.params()})
    w, p = scope.sql("r")

    def lat(r):
        if not r:
            return {k: None for k in ("p50", "p95", "p99", "min", "max", "avg")} | {"count": 0, "failures": 0, "degraded": 0}
        pc = r["pc"] or [None, None, None]
        return {"p50": rnd(pc[0]), "p95": rnd(pc[1]), "p99": rnd(pc[2]), "min": r["min_ms"], "max": r["max_ms"],
                "avg": rnd(r["avg_ms"]), "count": r["n"], "failures": r["failed"], "degraded": r["degraded"]}

    def tim(r):
        keys = (("dns_ms", "dns"), ("connect_ms", "conn"), ("tls_ms", "tls"), ("ttfb_ms", "ttfb"), ("transfer_ms", "transfer"))
        return {k: (rnd(r[c]) if r else None) for k, c in keys}

    def size(r):
        return {"avg_bytes": rnd(r["avg_b"], 0) if r else None, "min_bytes": r["min_b"] if r else None,
                "max_bytes": r["max_b"] if r else None, "count": r["n"] if r else 0}

    step = win.bucket_seconds
    events = changes_block(db, scope, win)
    inc = incident_kpis(db, scope, win)
    incidents = incident_rows(db, scope, win.start, win.end)
    recent = _rows(db, f"""
SELECT r.id, r.checked_at, r.trigger, r.outcome, r.status_code, r.latency_ms, r.dns_ms, r.connect_ms, r.tls_ms, r.ttfb_ms,
  r.response_bytes, r.error_type, r.validation_passed, r.change_severity, jsonb_array_length(r.failures) AS failure_count, r.region
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end
ORDER BY r.checked_at DESC LIMIT 50""", {**p, **win.params()})
    last = last_results(db, scope).get(monitor.id) or {}
    calendar = uptime_calendar(db, scope, tz, min(90, win.history_days), win.earliest, rollup=not win.raw)
    sla = sla_block(db, scope, win, target, cur["uptime_pct"], {monitor.id: cur["checks"]}, {monitor.id: monitor.name})

    kpis = {
        "uptime_pct": change(cur["uptime_pct"], prev.get("uptime_pct")),
        "degraded_pct": change(cur["degraded_pct"], prev.get("degraded_pct")),
        "checks": change(cur["checks"], prev.get("checks")),
        "failures": change(cur["failed_checks"], prev.get("failed_checks")),
        "degraded_checks": change(cur["degraded_checks"], prev.get("degraded_checks")),
        **{k: change(cur[k], prev.get(k)) for k in ("min_latency_ms", "avg_latency_ms", "p50_latency_ms", "p90_latency_ms",
                                                   "p95_latency_ms", "p99_latency_ms", "max_latency_ms", "apdex",
                                                   "avg_response_bytes")},
        "mttr_seconds": inc["mttr_seconds"],
        "mtta_seconds": inc["mtta_seconds"],
        "incidents": inc["incidents_opened"],
        "active_incidents": inc["active_incidents"],
    }
    return {
        **win.meta(),
        "timezone": tz,
        "monitor": {
            "id": str(monitor.id), "name": monitor.name, "method": monitor.method, "kind": monitor.kind,
            "client_id": str(monitor.client_id), "client_name": client_name,
            "project_id": str(monitor.project_id), "project_name": project_name,
            "interval_seconds": monitor.interval_seconds, "apdex_threshold_ms": monitor.max_response_ms or DEFAULT_APDEX_T_MS,
            "max_response_ms": monitor.max_response_ms, "is_paused": monitor.is_paused,
            "archived": monitor.archived_at is not None,
            "last_status": monitor.status, "last_outcome": last.get("outcome"),
            "last_checked_at": iso(last.get("checked_at") or monitor.last_checked_at),
        },
        "kpis": kpis,
        "last_status": monitor.status,
        "latency_series": _dense(rows, win.start, win.end, step, EPOCH, lat),
        "timing_breakdown": {
            "avg": {"dns_ms": rnd(tot["dns"]), "connect_ms": rnd(tot["conn"]), "tls_ms": rnd(tot["tls"]),
                    "ttfb_ms": rnd(tot["ttfb"]), "transfer_ms": rnd(tot["transfer"]), "total_ms": rnd(tot["total"])},
            "series": _dense(rows, win.start, win.end, step, EPOCH, tim),
        },
        "histogram": histogram(db, scope, win),
        "status_codes": status_codes(db, scope, win),
        "error_types": error_breakdown(db, scope, win),
        "heatmap": heatmap(db, scope, win, tz),
        "uptime_calendar": calendar,
        "sla": sla,
        "assertion_failures": assertion_failures(db, scope, win),
        "changes": events,
        "response_size_series": _dense(rows, win.start, win.end, step, EPOCH, size),
        "incidents": [{
            "id": str(r["id"]), "title": r["title"], "status": r["status"], "severity": r["severity"], "cause": r["cause"],
            "started_at": iso(r["started_at"]), "acknowledged_at": iso(r["acknowledged_at"]),
            "resolved_at": iso(r["resolved_at"]), "duration_seconds": int(r["dur"]) if r["dur"] is not None else None,
            "ongoing": r["resolved_at"] is None,
        } for r in incidents],
        "recent_checks": [{
            "id": str(r["id"]), "checked_at": iso(r["checked_at"]), "trigger": r["trigger"], "outcome": r["outcome"],
            "status_code": r["status_code"], "latency_ms": r["latency_ms"], "dns_ms": r["dns_ms"],
            "connect_ms": r["connect_ms"], "tls_ms": r["tls_ms"], "ttfb_ms": r["ttfb_ms"],
            "transfer_ms": max(0, r["latency_ms"] - r["ttfb_ms"]) if r["latency_ms"] is not None and r["ttfb_ms"] is not None else None,
            "response_bytes": r["response_bytes"], "error_type": r["error_type"], "validation_passed": r["validation_passed"],
            "failure_count": r["failure_count"], "change_severity": r["change_severity"], "region": r["region"],
        } for r in recent],
    }


def incidents_summary(db: Session, scope: Scope, win: Window) -> dict[str, Any]:
    w, p = scope.sql("i")
    params = {**p, **win.params(), "step": win.bucket_seconds, "origin": EPOCH}
    opened = {_key(r["t"]): r for r in _rows(db, f"""
SELECT {_bin_sql('i.started_at')} AS t, count(*) AS n, count(*) FILTER (WHERE i.severity = 'major') AS major
FROM incidents i WHERE {w} AND i.started_at >= :start AND i.started_at <= :end GROUP BY 1""", params)}
    resolved = {_key(r["t"]): r for r in _rows(db, f"""
SELECT {_bin_sql('i.resolved_at')} AS t, count(*) AS n, avg(extract(epoch FROM i.resolved_at - i.started_at)) AS mttr
FROM incidents i WHERE {w} AND i.resolved_at >= :start AND i.resolved_at <= :end GROUP BY 1""", params)}
    keys = sorted({_key(b) for b in bins(win.start, win.end, win.bucket_seconds)} | set(opened) | set(resolved))
    ser = []
    for k in keys:
        o, r = opened.get(k), resolved.get(k)
        ser.append({"t": iso(datetime.fromtimestamp(k, timezone.utc)), "opened": o["n"] if o else 0,
                    "major": o["major"] if o else 0, "resolved": r["n"] if r else 0,
                    "mttr_seconds": int(r["mttr"]) if r and r["mttr"] is not None else None})

    step = spark_step(win)
    trend_rows = _rows(db, f"""
SELECT {_bin_sql('i.resolved_at')} AS t, count(*) AS n, avg(extract(epoch FROM i.resolved_at - i.started_at)) AS mttr
FROM incidents i WHERE {w} AND i.resolved_at >= :start AND i.resolved_at <= :end GROUP BY 1""", {**params, "step": step, "origin": win.start})
    trend = _dense(trend_rows, win.start, win.end, step, win.start,
                   lambda r: {"resolved": r["n"] if r else 0, "mttr_seconds": int(r["mttr"]) if r and r["mttr"] is not None else None})

    longest = incident_rows(db, scope, win.start, win.end, 10, order="dur DESC")
    act = ", ".join(f"'{s}'" for s in ACTIVE_INCIDENT)
    group_sql = """
SELECT {key}, count(*) AS n, count(*) FILTER (WHERE i.status IN ({act})) AS open_now,
  count(*) FILTER (WHERE i.severity = 'major') AS major,
  avg(extract(epoch FROM i.resolved_at - i.started_at)) FILTER (WHERE i.resolved_at IS NOT NULL) AS mttr,
  sum(extract(epoch FROM LEAST(COALESCE(i.resolved_at, now()), CAST(:end AS timestamptz)) - GREATEST(i.started_at, CAST(:start AS timestamptz)))) AS downtime
FROM incidents i {join} WHERE {w} AND i.started_at >= :start AND i.started_at <= :end
GROUP BY {group} ORDER BY n DESC"""

    def grouped(key, join, group):
        return _rows(db, group_sql.format(key=key, act=act, join=join, w=w, group=group), {**p, **win.params()})

    def g_out(r):
        return {"incidents": r["n"], "open": r["open_now"], "major": r["major"],
                "mttr_seconds": int(r["mttr"]) if r["mttr"] is not None else None,
                "downtime_seconds": int(r["downtime"] or 0)}

    by_client = [{"client_id": str(r["client_id"]), "client_name": r["name"], **g_out(r)}
                 for r in grouped("i.client_id, c.name", "JOIN clients c ON c.id = i.client_id", "i.client_id, c.name")]
    by_cause = [{"cause": r["cause"], **g_out(r)} for r in grouped("i.cause", "", "i.cause")]
    by_severity = [{"severity": r["severity"], **g_out(r)} for r in grouped("i.severity", "", "i.severity")]
    by_monitor = [{"monitor_id": str(r["monitor_id"]), "monitor_name": r["name"], "client_name": r["client_name"], **g_out(r)}
                  for r in grouped("i.monitor_id, m.name, c.name AS client_name",
                                   "JOIN monitors m ON m.id = i.monitor_id JOIN clients c ON c.id = i.client_id",
                                   "i.monitor_id, m.name, c.name")][:10]
    return {
        **win.meta(),
        "kpis": incident_kpis(db, scope, win),
        "series": ser,
        "mttr_trend": trend,
        "longest": [incident_out(r) for r in longest],
        "by_client": by_client,
        "by_cause": by_cause,
        "by_severity": by_severity,
        "by_monitor": by_monitor,
    }


# ------------------------------------------------------------------ client-safe deep report section
def report_deep(db: Session, ws: Any, client_id: uuid.UUID | None, project_id: uuid.UUID | None,
                start: datetime, end: datetime, history_days: int, target: float = 99.9) -> dict[str, Any]:
    """Aggregate-only, client-safe analytics for reports and public share pages.

    Never includes URLs, headers, credentials, bodies, error messages or internal ids.
    """
    tz = safe_tz(ws.timezone)
    scope = Scope(ws_id=ws.id, client_id=client_id, project_id=project_id)
    now = datetime.now(timezone.utc)
    win = make_window(start, min(end, now), max(history_days, 1), now=now)
    win.raw = True  # reports are generated rarely: always exact, from raw checks
    tune(db)
    ps = period_stats(db, scope, win, ("monitor_id",))
    cur, prev = ps["cur"], ps["prev"] or {}
    index = monitor_index(db, scope)
    mon_rows = ps["monitor_id"]
    inc = incident_kpis(db, scope, win)
    events = change_events(db, scope, win.prev_start if win.has_prev else win.start, win.end)
    brk_cur = sum(1 for e in events if e["checked_at"] >= win.start and e["sev"] == "breaking")
    brk_prev = sum(1 for e in events if e["checked_at"] < win.start and e["sev"] == "breaking") if win.has_prev else None
    incidents = incident_rows(db, scope, win.start, win.end, order="i.started_at")
    open_at_end = sum(1 for r in incidents if r["resolved_at"] is None or r["resolved_at"] > win.end)
    health = health_score(cur["uptime_pct"], latency_ratio(mon_rows, index), open_at_end, brk_cur,
                          degraded_pct=cur["degraded_pct"], incidents_opened=inc["incidents_opened"]["current"] or 0)
    names = {mid: m["name"] for mid, m in index.items()}
    sla = sla_block(db, scope, win, target, cur["uptime_pct"], {r["monitor_id"]: r["checks"] for r in mon_rows}, names)
    for x in sla["per_monitor"]:
        x.pop("monitor_id", None)
    w, p = scope.sql("r")
    tot = _one(db, f"""
SELECT avg(r.dns_ms) AS dns, avg(r.connect_ms) AS conn, avg(r.tls_ms) AS tls, avg(r.ttfb_ms) AS ttfb,
  avg(GREATEST(r.latency_ms - r.ttfb_ms, 0)) AS transfer, avg(r.latency_ms) AS total
FROM monitor_results r WHERE {w} AND r.checked_at >= :start AND r.checked_at <= :end""", {**p, **win.params()})
    days = max(1, min(92, (end.astimezone(ZoneInfo(tz)).date() - start.astimezone(ZoneInfo(tz)).date()).days + 1))
    calendar = uptime_calendar(db, scope, tz, days, win.earliest, end=win.end)
    sc = status_codes(db, scope, win)
    resolved = [r for r in incidents if r["resolved_at"] is not None]

    def k(name, c, pv):
        return {"current": c, "previous": pv, "change": round(c - pv, 3) if isinstance(c, (int, float)) and isinstance(pv, (int, float)) else None}

    return {
        "version": 1,
        "timezone": tz,
        "period": {"from": iso(win.start), "to": iso(win.end)},
        "previous_period": {"from": iso(win.prev_start), "to": iso(win.prev_end), "available": win.has_prev},
        "health": {"score": health["health_score"], "grade": health["health_grade"], "components": health["health_components"]},
        "kpis": {
            "uptime_pct": k("uptime", cur["uptime_pct"], prev.get("uptime_pct")),
            "checks": k("checks", cur["checks"], prev.get("checks")),
            "failed_checks": k("failed", cur["failed_checks"], prev.get("failed_checks")),
            "degraded_checks": k("degraded", cur["degraded_checks"], prev.get("degraded_checks")),
            "avg_latency_ms": k("avg", cur["avg_latency_ms"], prev.get("avg_latency_ms")),
            "p50_latency_ms": k("p50", cur["p50_latency_ms"], prev.get("p50_latency_ms")),
            "p95_latency_ms": k("p95", cur["p95_latency_ms"], prev.get("p95_latency_ms")),
            "p99_latency_ms": k("p99", cur["p99_latency_ms"], prev.get("p99_latency_ms")),
            "apdex": k("apdex", cur["apdex"], prev.get("apdex")),
            "incidents": k("incidents", inc["incidents_opened"]["current"], inc["incidents_opened"]["previous"]),
            "mttr_seconds": k("mttr", inc["mttr_seconds"]["current"], inc["mttr_seconds"]["previous"]),
            "breaking_changes": k("breaking", brk_cur, brk_prev),
        },
        "sla": {kk: v for kk, v in sla.items()},
        "uptime_calendar": calendar,
        "monitors": sorted([{
            "name": (index.get(r["monitor_id"]) or {}).get("name"),
            "project": (index.get(r["monitor_id"]) or {}).get("project_name"),
            "method": (index.get(r["monitor_id"]) or {}).get("method"),
            "checks": r["checks"], "failed_checks": r["failed_checks"], "uptime_pct": r["uptime_pct"],
            "avg_latency_ms": r["avg_latency_ms"], "p50_latency_ms": r["p50_latency_ms"],
            "p95_latency_ms": r["p95_latency_ms"], "p99_latency_ms": r["p99_latency_ms"], "apdex": r["apdex"],
        } for r in mon_rows], key=lambda x: (x["project"] or "", x["name"] or "")),
        "timing_breakdown": {"dns_ms": rnd(tot["dns"]), "connect_ms": rnd(tot["conn"]), "tls_ms": rnd(tot["tls"]),
                             "ttfb_ms": rnd(tot["ttfb"]), "transfer_ms": rnd(tot["transfer"]), "total_ms": rnd(tot["total"])},
        "status_codes": {"total": sc["total"], "classes": sc["classes"],
                         "codes": [{kk: c[kk] for kk in ("code", "class", "count", "pct")} for c in sc["codes"]]},
        "incidents": [{
            "title": r["title"], "monitor": r["monitor_name"], "cause": (r["cause"] or "").replace("_", " "),
            "severity": r["severity"], "status": r["status"], "started_at": iso(r["started_at"]),
            "resolved_at": iso(r["resolved_at"]), "duration_seconds": int(r["dur"]) if r["dur"] is not None else None,
            # client-safe diagnosis: headline + code only (never evidence, headers, bodies or IPs)
            "headline": client_headline(r.get("cause_headline")), "code": r.get("cause_code"),
        } for r in incidents],
        "mttr_seconds": int(sum(float(r["dur"]) for r in resolved) / len(resolved)) if resolved else None,
        "breaking_changes": brk_cur,
    }
