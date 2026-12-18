"""Scheduled, branded client reliability reports, emailed by the worker.

Each client can have one schedule (weekly or monthly, at 09:00 in the client's time zone). On each run
the worker generates a normal Report with `report_generator.build_snapshot`, creates a public share link
(if the plan includes shareable links) and emails a plain-English summary to the client's contacts.

Everything in the email is client-safe: aggregate numbers and the agency's own names only.
"""
from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_token, new_token
from app.models import Client, ClientReportSchedule, Report, ReportShare, Workspace
from app.services.entitlements import has_feature
from app.services.mailer import send_email
from app.services.report_generator import build_snapshot
from app.services.status_pages import branded_html

log = logging.getLogger("app.report_schedules")
SEND_HOUR = 9
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def _tz(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def next_run(frequency: str, day: int, tz_name: str, after: datetime) -> datetime:
    tz = _tz(tz_name)
    local = after.astimezone(tz)
    if frequency == "weekly":
        d = local.date()
        for i in range(0, 8):
            cand_d = d + timedelta(days=i)
            if cand_d.weekday() == day % 7:
                cand = datetime.combine(cand_d, time(SEND_HOUR), tzinfo=tz)
                if cand > local:
                    return cand.astimezone(timezone.utc)
        return datetime.combine(d + timedelta(days=7), time(SEND_HOUR), tzinfo=tz).astimezone(timezone.utc)
    dom = max(1, min(28, day))
    y, m = local.year, local.month
    for _ in range(3):
        cand = datetime(y, m, dom, SEND_HOUR, tzinfo=tz)
        if cand > local:
            return cand.astimezone(timezone.utc)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return datetime(y, m, dom, SEND_HOUR, tzinfo=tz).astimezone(timezone.utc)


def period_for(frequency: str, tz_name: str, at: datetime) -> tuple[datetime, datetime, str]:
    """weekly: the 7 days before the run; monthly: the previous calendar month (client time zone)."""
    tz = _tz(tz_name)
    local = at.astimezone(tz)
    if frequency == "weekly":
        end = datetime.combine(local.date(), time(0), tzinfo=tz)
        return (end - timedelta(days=7)).astimezone(timezone.utc), end.astimezone(timezone.utc), "this week"
    first = date(local.year, local.month, 1)
    prev = date(first.year - 1, 12, 1) if first.month == 1 else date(first.year, first.month - 1, 1)
    start = datetime.combine(prev, time(0), tzinfo=tz)
    end = datetime.combine(first, time(0), tzinfo=tz)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc), f"in {prev:%B}"


def _dur(secs: int) -> str:
    mins = max(1, round(secs / 60))
    if mins < 60:
        return f"{mins} minute{'s' if mins != 1 else ''}"
    h = mins / 60
    return f"{h:.0f} hour{'s' if round(h) != 1 else ''}" if h < 48 else f"{h / 24:.0f} days"


def plain_summary(data: dict[str, Any], when: str) -> str:
    """e.g. "Your APIs worked 99.7% of the time this month; 2 short problems, both fixed within 15 minutes." """
    s = data.get("summary") or {}
    up = s.get("uptime_pct")
    if up is None or not s.get("total_checks"):
        return f"We didn't record any checks {when}."
    up_txt = f"{up:.2f}".rstrip("0").rstrip(".") if up < 100 else "100"
    head = f"Your APIs worked {up_txt}% of the time {when}"
    incs = data.get("incidents") or []
    if not incs:
        return head + ", with no problems."
    n = len(incs)
    fixed = [i for i in incs if i.get("resolved_at")]
    longest = max((i.get("duration_seconds") or 0) for i in incs)
    short = longest <= 30 * 60
    word = f"{n} {'short ' if short else ''}problem{'s' if n != 1 else ''}"
    if len(fixed) == n:
        both = "it was" if n == 1 else ("both" if n == 2 else "all")
        tail = f"{both} fixed within {_dur(longest)}" if n > 1 else f"fixed within {_dur(longest)}"
    else:
        open_n = n - len(fixed)
        tail = f"{open_n} {'is' if open_n == 1 else 'are'} still being worked on"
    return f"{head}; {word}, {tail}."


def _share(db: Session, report: Report) -> str | None:
    if not has_feature(db, report.workspace_id, "report_sharing"):
        return None
    token = new_token(24)
    db.add(ReportShare(workspace_id=report.workspace_id, report_id=report.id, token_hash=hash_token(token),
                       token_prefix=token[:8], expires_at=datetime.now(timezone.utc) + timedelta(days=90)))
    return token


def run_schedule(db: Session, sched: ClientReportSchedule, *, test_to: str | None = None, now: datetime | None = None) -> Report:
    """Generate + email one report. `test_to` sends only to that address (the "Send a test now" button)."""
    from app.modules.reports import default_title

    now = now or datetime.now(timezone.utc)
    client = db.get(Client, sched.client_id)
    ws = db.get(Workspace, sched.workspace_id)
    if client is None or ws is None:
        raise ValueError("Client not found")
    if test_to:  # a test shows the latest data: the last 7 / 30 days up to now
        days = 7 if sched.frequency == "weekly" else 30
        start, end, when = now - timedelta(days=days), now, f"in the last {days} days"
    else:
        start, end, when = period_for(sched.frequency, client.timezone, now)
    report = Report(workspace_id=ws.id, client_id=client.id, kind=sched.frequency,
                    title=f"{client.name}: {default_title(sched.frequency, start, end)}"[:200],
                    period_start=start, period_end=end, created_by=sched.created_by)
    db.add(report)
    db.flush()
    report.data = build_snapshot(db, report)
    report.status = "ready"
    report.generated_at = now
    token = _share(db, report)
    data = report.data
    web = get_settings().public_web_url
    agency = data.get("agency") or {}
    brand = {"name": agency.get("name") or ws.name, "brand_color": agency.get("brand_color"), "logo_url": agency.get("logo_url")}
    sentence = plain_summary(data, when)
    s = data.get("summary") or {}
    period = f"{start.astimezone(_tz(client.timezone)):%d %b} – {(end - timedelta(seconds=1)).astimezone(_tz(client.timezone)):%d %b %Y}"
    lines = [f"Hello{(' ' + client.contact_name) if client.contact_name else ''},",
             f"Here is the reliability report for {client.name} ({period}).", sentence]
    if s.get("monitors"):
        lines.append(f"We checked {s['monitors']} API{'s' if s['monitors'] != 1 else ''} {s.get('total_checks', 0):,} times.")
    if s.get("avg_latency_ms") is not None:
        lines.append(f"Average response time: {s['avg_latency_ms']} ms.")
    link = f"{web}/r/{token}" if token else None
    pdf = f"{web}/api/v1/public/reports/{token}/pdf" if token else None
    footer = [f"Sent by {brand['name']} on behalf of the team that looks after your APIs."]
    if pdf:
        footer.insert(0, f'<a href="{pdf}" style="color:#687080">Download the PDF</a>')
    subject = f"{'[Test] ' if test_to else ''}{client.name}: reliability report ({period})"
    text_body = "\n\n".join(lines) + (f"\n\nFull report: {link}\nPDF: {pdf}" if link else "") + f"\n\n{footer[-1]}\n"
    html = branded_html(brand, f"Reliability report · {period}", lines, ("View the full report", link) if link else None, footer)
    to_list = [test_to] if test_to else list(sched.recipients or [])
    errors = []
    for to in to_list:
        try:
            send_email(db, to, subject, text_body, html, category="report")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{to}: {str(exc)[:120]}")
    if not test_to:
        sched.last_sent_at = now
        sched.last_report_id = report.id
        sched.last_error = "; ".join(errors) or None
        sched.next_run_at = next_run(sched.frequency, sched.day, client.timezone, now)
    return report


def run_due(db: Session, now: datetime | None = None) -> int:
    """Worker pass: send every enabled schedule that is due. Idempotent: next_run_at moves forward first."""
    now = now or datetime.now(timezone.utc)
    ids = list(
        db.execute(
            select(ClientReportSchedule.id).where(
                ClientReportSchedule.enabled.is_(True), ClientReportSchedule.next_run_at <= now
            ).limit(20)
        ).scalars()
    )
    n = 0
    for sid in ids:
        sched = db.execute(
            select(ClientReportSchedule).where(ClientReportSchedule.id == sid).with_for_update(skip_locked=True)
        ).scalar_one_or_none()
        if sched is None or not sched.enabled or not sched.next_run_at or sched.next_run_at > now:
            db.rollback()
            continue
        client = db.get(Client, sched.client_id)
        try:
            if client is None or client.deleted_at is not None or client.status != "active":
                sched.enabled = False
                sched.last_error = "The client was archived or deleted, so the schedule was turned off."
            elif not has_feature(db, sched.workspace_id, "client_reports"):
                sched.last_error = "Client reports are not included in the current plan."
                sched.next_run_at = next_run(sched.frequency, sched.day, client.timezone, now)
            elif not sched.recipients:
                sched.last_error = "No recipients."
                sched.next_run_at = next_run(sched.frequency, sched.day, client.timezone, now)
            else:
                run_schedule(db, sched, now=now)
                n += 1
            db.commit()
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            log.exception("Scheduled report %s failed", sid)
            sched = db.get(ClientReportSchedule, sid)
            if sched is not None:
                sched.last_error = f"Report generation failed: {exc.__class__.__name__}"[:300]
                sched.next_run_at = now + timedelta(hours=1)
                db.commit()
    return n


def describe(sched: ClientReportSchedule) -> str:
    if sched.frequency == "weekly":
        return f"Every {WEEKDAYS[sched.day % 7]} at {SEND_HOUR}:00"
    suffix = "th" if 11 <= sched.day <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(sched.day % 10, "th")
    return f"On the {sched.day}{suffix} of every month at {SEND_HOUR}:00"
