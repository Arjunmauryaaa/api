"""White-label client status pages: public view, safe public wording, subscriptions, custom domains.

The public view is built ONLY from:
- names the agency typed for the page (page title, component names / descriptions, posted updates),
- aggregate numbers (daily uptime from the hourly rollups),
- incident timestamps / states, and a fixed, generic sentence per failure category.

It never reads monitor URLs, headers, bodies, response samples, IPs, hostnames, diagnosis headlines,
evidence or `last_failure_reason`. tests/test_status_pages.py asserts nothing of that kind leaks.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from html import escape
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import (
    Client,
    Incident,
    Monitor,
    StatusPage,
    StatusPageNotice,
    StatusPageSubscriber,
    StatusPageUpdate,
    Workspace,
)
from app.services.entitlements import has_feature
from app.services.mailer import send_email

log = logging.getLogger("app.status_pages")

ACTIVE = ("open", "acknowledged", "investigating")
UPDATE_STATUSES = ("investigating", "identified", "monitoring", "resolved")
UPDATE_LABEL = {
    "detected": "Problem detected",
    "investigating": "Investigating",
    "identified": "Identified",
    "monitoring": "Monitoring",
    "resolved": "Resolved",
}
RESERVED_SLUGS = {"subscription", "confirm", "unsubscribe", "api", "app", "admin", "status", "www", "new", "s", "r"}
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$")
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
HISTORY_DAYS = 90
CONFIRM_TTL = timedelta(days=7)
VERIFY_PREFIX = "_pulseboard"

# ---------------------------------------------------------------- safe public wording
_NOT_RESPONDING = {
    "dns_not_found", "dns_failure", "connect_refused", "connect_timeout", "tls_expired", "tls_hostname_mismatch",
    "tls_untrusted", "tls_handshake", "read_timeout", "write_timeout", "redirect_loop", "too_many_redirects",
    "blocked_destination", "http_unavailable", "http_gateway_timeout", "http_bad_gateway", "timeout", "dns_error",
    "connection_error", "connection_refused", "tls_error", "network_error",
}
_ERRORS = {"http_server_error", "http_client_error", "unexpected_status", "http_auth", "http_forbidden", "http_not_found",
           "http_rate_limited"}
_UNEXPECTED = {"invalid_json", "assertion_failed", "schema_failed", "breaking_change", "response_too_large",
               "validation_failed", "setup_step_failed"}
_SLOW = {"slow_response", "degraded"}


def problem_kind(incident: Incident) -> str:
    code = ((incident.root_cause or incident.latest_cause or {}).get("code")) or incident.cause or ""
    if code in _SLOW or incident.severity == "minor":
        return "slow"
    if code in _NOT_RESPONDING:
        return "not_responding"
    if code in _ERRORS:
        return "errors"
    if code in _UNEXPECTED:
        return "unexpected"
    return "problem"


_KIND_TEXT = {
    "not_responding": ("not responding", "is not responding"),
    "errors": ("errors", "is returning errors"),
    "unexpected": ("unexpected responses", "is returning unexpected responses"),
    "slow": ("slow responses", "is responding slowly"),
    "problem": ("problem", "is having problems"),
}


def public_problem(component: str, kind: str) -> tuple[str, str]:
    """(short title, sentence): generic wording only, never anything from the failed response."""
    short, verb = _KIND_TEXT.get(kind, _KIND_TEXT["problem"])
    return f"{component}: {short}", f"{component} {verb}."


def public_reason(incident: Incident) -> str:
    """Client-safe one-line reason for reports (no hostnames, no quoted API messages)."""
    return {
        "not_responding": "The API was not responding.",
        "errors": "The API returned errors.",
        "unexpected": "The API returned unexpected responses.",
        "slow": "The API was responding slowly.",
        "problem": "The API had a problem.",
    }[problem_kind(incident)]


# ---------------------------------------------------------------- helpers
def utc() -> datetime:
    return datetime.now(timezone.utc)


def slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:50].strip("-")
    return s if len(s) >= 3 else (s + "-status").strip("-")


def valid_slug(slug: str) -> bool:
    return bool(SLUG_RE.match(slug)) and slug not in RESERVED_SLUGS and "--" not in slug


def unique_slug(db: Session, base: str, exclude: uuid.UUID | None = None) -> str:
    base = slugify(base)
    if base in RESERVED_SLUGS:
        base = f"{base}-status"
    cand, n = base, 1
    while True:
        row = db.execute(select(StatusPage.id).where(StatusPage.slug == cand)).scalar_one_or_none()
        if row is None or row == exclude:
            return cand
        n += 1
        cand = f"{base[:55]}-{n}"


def normalize_domain(v: str) -> str:
    v = (v or "").strip().lower()
    v = re.sub(r"^https?://", "", v).split("/")[0].split(":")[0].rstrip(".")
    return v


def app_host() -> str:
    from urllib.parse import urlsplit

    return (urlsplit(get_settings().public_web_url).hostname or "localhost").lower()


def cname_target() -> str:
    return getattr(get_settings(), "status_cname_target", "") or app_host()


def _tz(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def public_url(page: StatusPage) -> str:
    if page.custom_domain and page.domain_verified_at:
        return f"https://{page.custom_domain}"
    return f"{get_settings().public_web_url}/s/{page.slug}"


def branding(db: Session, page: StatusPage) -> dict[str, Any]:
    """Page branding: the page's own colour/logo, else the client's logo, else the agency's."""
    client = db.get(Client, page.client_id)
    ws = db.get(Workspace, page.workspace_id)
    return {
        "name": page.title or (client.name if client else "Status"),
        "client_name": client.name if client else None,
        "brand_color": page.brand_color or (ws.brand_color if ws else None),
        "logo_url": page.logo_url or (client.logo_url if client else None) or (ws.logo_url if ws else None),
        "agency_name": ws.name if ws else None,
        "timezone": client.timezone if client else "UTC",
    }


def powered_by(db: Session, page: StatusPage) -> bool:
    """The badge shows unless the agency turned it off AND its plan allows removing it."""
    if page.show_powered_by:
        return True
    return not has_feature(db, page.workspace_id, "remove_powered_by")


def visible_components(db: Session, page: StatusPage) -> list[tuple[dict[str, Any], Monitor]]:
    comps = [c for c in (page.components or []) if c.get("visible", True) and c.get("monitor_id")]
    if not comps:
        return []
    ids = []
    for c in comps:
        try:
            ids.append(uuid.UUID(str(c["monitor_id"])))
        except ValueError:
            continue
    mons = {
        m.id: m
        for m in db.execute(
            select(Monitor).where(Monitor.id.in_(ids), Monitor.client_id == page.client_id, Monitor.archived_at.is_(None))
        ).scalars()
    }
    out = []
    for c in sorted(comps, key=lambda c: c.get("position", 0)):
        try:
            m = mons.get(uuid.UUID(str(c["monitor_id"])))
        except ValueError:
            m = None
        if m is not None:
            out.append((c, m))
    return out


def _opaque(kind: str, value: Any) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, f"{kind}:{value}".encode(), hashlib.sha256).hexdigest()[:12]


# ---------------------------------------------------------------- public view
STATE_TEXT = {
    "operational": "Working normally",
    "degraded": "Slow or partly working",
    "outage": "Not working",
    "unknown": "Status not available",
}


def _component_state(m: Monitor, active: Incident | None) -> str:
    if active is not None:
        return "degraded" if active.severity == "minor" else "outage"
    if m.status == "down":
        return "outage"
    if m.status == "degraded":
        return "degraded"
    if m.status == "operational":
        return "operational"
    return "unknown"


def _daily(db: Session, monitor_ids: list[uuid.UUID], tz: str, days: int, today: date) -> dict[uuid.UUID, dict[date, tuple[int, int, int]]]:
    out: dict[uuid.UUID, dict[date, tuple[int, int, int]]] = {}
    if not monitor_ids:
        return out
    since = datetime.combine(today - timedelta(days=days - 1), datetime.min.time(), tzinfo=_tz(tz)).astimezone(timezone.utc)
    rows = db.execute(
        text(
            "SELECT monitor_id, (bucket AT TIME ZONE :tz)::date AS d, SUM(checks), SUM(failed), SUM(degraded) "
            "FROM monitor_rollups_hourly WHERE monitor_id = ANY(:ids) AND bucket >= :since GROUP BY 1, 2"
        ),
        {"tz": str(_tz(tz)), "ids": monitor_ids, "since": since},
    )
    for mid, d, checks, failed, degraded in rows:
        out.setdefault(mid, {})[d] = (int(checks or 0), int(failed or 0), int(degraded or 0))
    return out


def _day_state(checks: int, failed: int, degraded: int, had_incident: bool) -> str:
    if checks == 0:
        return "none"
    up = 100 * (checks - failed) / checks
    if failed == 0 and not had_incident:
        return "minor" if degraded / checks > 0.1 else "ok"
    return "minor" if up >= 99 else "major"


def _problem(inc: Incident, comp_name: str, updates: list[StatusPageUpdate], now: datetime) -> dict[str, Any]:
    kind = problem_kind(inc)
    title, sentence = public_problem(comp_name, kind)
    active = inc.status in ACTIVE
    timeline: list[dict[str, Any]] = [{"status": "detected", "label": UPDATE_LABEL["detected"],
                                       "body": f"We detected a problem. {sentence}", "at": inc.started_at.isoformat()}]
    if inc.acknowledged_at:
        timeline.append({"status": "investigating", "label": UPDATE_LABEL["investigating"],
                         "body": "Our team is investigating.", "at": inc.acknowledged_at.isoformat()})
    for u in updates:
        timeline.append({"status": u.status, "label": UPDATE_LABEL.get(u.status, u.status.title()), "body": u.body,
                         "at": u.created_at.isoformat()})
    if inc.resolved_at and not any(u.status == "resolved" for u in updates):
        timeline.append({"status": "resolved", "label": UPDATE_LABEL["resolved"],
                         "body": f"This problem is fixed. {comp_name} is working normally again.", "at": inc.resolved_at.isoformat()})
    timeline.sort(key=lambda x: x["at"], reverse=True)
    if active:
        manual = [u for u in updates if u.status != "resolved"]
        if manual:
            state = manual[-1].status
        elif inc.status in ("acknowledged", "investigating"):
            state = "investigating"
        else:
            state = "detected"
    else:
        state = "resolved"
    manual_title = next((u.title for u in reversed(updates) if u.title), None)
    end = inc.resolved_at or now
    return {
        "id": "p" + _opaque("incident", inc.id),
        "title": manual_title or title,
        "state": state,
        "state_label": "Our team is investigating" if state == "investigating" and active else UPDATE_LABEL.get(state, state.title()),
        "impact": "degraded" if kind == "slow" else "outage",
        "components": [comp_name],
        "started_at": inc.started_at.isoformat(),
        "resolved_at": inc.resolved_at.isoformat() if inc.resolved_at else None,
        "duration_minutes": max(1, round((end - inc.started_at).total_seconds() / 60)),
        "updates": timeline,
    }


def _notice(thread: list[StatusPageUpdate]) -> dict[str, Any]:
    first, last = thread[0], thread[-1]
    resolved = last.status == "resolved"
    return {
        "id": "n" + _opaque("notice", first.thread_id),
        "title": last.title or first.title,
        "state": last.status,
        "state_label": UPDATE_LABEL.get(last.status, last.status.title()),
        "impact": "notice",
        "components": [],
        "started_at": first.created_at.isoformat(),
        "resolved_at": last.created_at.isoformat() if resolved else None,
        "duration_minutes": max(1, round((last.created_at - first.created_at).total_seconds() / 60)) if resolved else None,
        "updates": [{"status": u.status, "label": UPDATE_LABEL.get(u.status, u.status.title()), "body": u.body,
                     "at": u.created_at.isoformat()} for u in reversed(thread)],
    }


def public_view(db: Session, page: StatusPage) -> dict[str, Any]:
    now = utc()
    brand = branding(db, page)
    tz = brand["timezone"]
    today = now.astimezone(_tz(tz)).date()
    comps = visible_components(db, page)
    mids = [m.id for _, m in comps]
    name_of = {m.id: (c.get("name") or "Service")[:120] for c, m in comps}
    since = now - timedelta(days=HISTORY_DAYS)
    incidents = list(
        db.execute(
            select(Incident)
            .where(Incident.monitor_id.in_(mids or [uuid.UUID(int=0)]),
                   (Incident.status.in_(ACTIVE)) | (Incident.started_at >= since))
            .order_by(Incident.started_at.desc())
            .limit(200)
        ).scalars()
    )
    updates = list(
        db.execute(
            select(StatusPageUpdate).where(StatusPageUpdate.status_page_id == page.id, StatusPageUpdate.created_at >= since)
            .order_by(StatusPageUpdate.created_at)
        ).scalars()
    )
    by_thread: dict[uuid.UUID, list[StatusPageUpdate]] = {}
    for u in updates:
        by_thread.setdefault(u.thread_id, []).append(u)

    active_by_mon = {i.monitor_id: i for i in incidents if i.status in ACTIVE}
    daily = _daily(db, mids, tz, HISTORY_DAYS, today)
    inc_days: dict[uuid.UUID, set[date]] = {}
    for i in incidents:
        d0 = i.started_at.astimezone(_tz(tz)).date()
        d1 = (i.resolved_at or now).astimezone(_tz(tz)).date()
        d = d0
        while d <= d1 and (d1 - d0).days < 120:
            inc_days.setdefault(i.monitor_id, set()).add(d)
            d += timedelta(days=1)

    components = []
    for c, m in comps:
        per = daily.get(m.id, {})
        days = []
        tot_c = tot_f = 0
        for k in range(HISTORY_DAYS - 1, -1, -1):
            d = today - timedelta(days=k)
            checks, failed, degraded = per.get(d, (0, 0, 0))
            tot_c += checks
            tot_f += failed
            had = d in inc_days.get(m.id, set())
            days.append({"date": d.isoformat(), "state": _day_state(checks, failed, degraded, had),
                         "uptime_pct": round(100 * (checks - failed) / checks, 2) if checks else None})
        state = _component_state(m, active_by_mon.get(m.id))
        components.append({
            "id": "c" + _opaque("component", m.id),
            "name": name_of[m.id],
            "description": (c.get("description") or None),
            "state": state,
            "state_label": STATE_TEXT[state],
            "uptime_pct": round(100 * (tot_c - tot_f) / tot_c, 3) if tot_c else None,
            "days": days,
        })

    active, past = [], []
    for i in incidents:
        p = _problem(i, name_of.get(i.monitor_id, "Service"), by_thread.pop(i.id, []), now)
        (active if i.status in ACTIVE else past).append(p)
    for thread in by_thread.values():  # standalone notices (not tied to an incident)
        if thread[0].incident_id is not None:
            continue  # incident outside the visible components / window
        n = _notice(thread)
        (past if n["state"] == "resolved" else active).append(n)
    active.sort(key=lambda x: x["started_at"], reverse=True)
    past.sort(key=lambda x: x["started_at"], reverse=True)

    states = [c["state"] for c in components]
    if not components:
        overall = ("unknown", "No services are listed on this page yet.")
    elif "outage" in states:
        n = states.count("outage")
        if n == len(states):
            overall = ("outage", "All services are having problems right now.")
        else:
            overall = ("partial", f"{n} of {len(states)} services {'is' if n == 1 else 'are'} having problems right now.")
    elif "degraded" in states:
        overall = ("degraded", "Some services are slower than usual.")
    elif any(a["impact"] == "notice" for a in active):
        overall = ("notice", "All services are working. Please see the notice below.")
    else:
        overall = ("operational", "All services are working normally.")
    if overall[0] in ("outage", "partial", "degraded") and active and any(a["state"] != "detected" for a in active):
        overall = (overall[0], overall[1] + " Our team is investigating.")

    return {
        "name": brand["name"],
        "intro": page.intro,
        "logo_url": brand["logo_url"],
        "brand_color": brand["brand_color"],
        "timezone": str(_tz(tz)),
        "overall": {"state": overall[0], "text": overall[1]},
        "components": components,
        "active": active,
        "past": past[:30],
        "history_days": HISTORY_DAYS,
        "powered_by": powered_by(db, page),
        "subscribe": True,
        "updated_at": now.isoformat(),
    }


# ---------------------------------------------------------------- subscriptions
def sub_token(kind: str, sub_id: uuid.UUID) -> str:
    mac = hmac.new(get_settings().secret_key.encode(), f"status-sub:{kind}:{sub_id}".encode(), hashlib.sha256).hexdigest()[:32]
    return f"{sub_id.hex}-{mac}"


def parse_sub_token(kind: str, token: str) -> uuid.UUID | None:
    try:
        raw, _mac = token.split("-", 1)
        sid = uuid.UUID(hex=raw)
    except (ValueError, AttributeError):
        return None
    return sid if hmac.compare_digest(sub_token(kind, sid), token) else None


def _link_base(page: StatusPage) -> str:
    return public_url(page) if page.custom_domain and page.domain_verified_at else get_settings().public_web_url


def subscription_link(page: StatusPage, kind: str, sub: StatusPageSubscriber) -> str:
    return f"{_link_base(page)}/s/subscription?action={kind}&token={sub_token(kind, sub.id)}"


def branded_html(brand: dict[str, Any], heading: str, lines: list[str], cta: tuple[str, str] | None, footer: list[str]) -> str:
    color = brand.get("brand_color") or "#3859d6"
    if not re.match(r"^#[0-9a-fA-F]{6}$", color):
        color = "#3859d6"
    logo = brand.get("logo_url")
    head = (f'<img src="{escape(logo, quote=True)}" alt="" height="32" style="height:32px;margin:0 0 12px">'
            if logo and logo.startswith("https://") else "")
    body = "".join(f'<p style="margin:0 0 12px;color:#171a22;line-height:1.5">{escape(x)}</p>' for x in lines if x)
    button = (f'<p style="margin:20px 0"><a href="{escape(cta[1], quote=True)}" style="background:{color};color:#fff;padding:10px 16px;'
              f'border-radius:8px;text-decoration:none;font-weight:600">{escape(cta[0])}</a></p>') if cta else ""
    foot = "".join(f'<p style="margin:4px 0;font-size:12px;color:#687080">{x}</p>' for x in footer)
    return ('<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;'
            f'border:1px solid #e5e8ee;border-top:4px solid {color};border-radius:10px">{head}'
            f'<p style="margin:0 0 4px;font-size:12px;font-weight:700;color:{color};text-transform:uppercase;letter-spacing:.04em">'
            f'{escape(brand.get("name") or "")}</p>'
            f'<h2 style="margin:0 0 16px;font-size:18px;color:#171a22">{escape(heading)}</h2>{body}{button}{foot}</div>')


def send_confirmation(db: Session, page: StatusPage, sub: StatusPageSubscriber) -> None:
    brand = branding(db, page)
    link = subscription_link(page, "confirm", sub)
    subject = f"Confirm status updates for {brand['name']}"
    lines = [f"Someone (hopefully you) asked to get email updates when {brand['name']} has a problem.",
             "Click the button to confirm. If it wasn't you, ignore this email and you won't hear from us."]
    text_body = "\n".join(lines) + f"\n\nConfirm: {link}\n"
    html = branded_html(brand, "Confirm your subscription", lines, ("Confirm subscription", link), ["This link works for 7 days."])
    send_email(db, sub.email, subject, text_body, html, category="status_page")
    sub.confirm_sent_at = utc()


def _send_update(db: Session, page: StatusPage, brand: dict[str, Any], subject: str, heading: str, lines: list[str]) -> int:
    subs = list(
        db.execute(
            select(StatusPageSubscriber).where(
                StatusPageSubscriber.status_page_id == page.id,
                StatusPageSubscriber.confirmed_at.is_not(None),
                StatusPageSubscriber.unsubscribed_at.is_(None),
            ).limit(5000)
        ).scalars()
    )
    url = public_url(page)
    n = 0
    for sub in subs:
        unsub = subscription_link(page, "unsubscribe", sub)
        text_body = "\n".join(lines) + f"\n\nSee the status page: {url}\n\nUnsubscribe: {unsub}\n"
        html = branded_html(brand, heading, lines, ("View status page", url),
                            [f'You get this because you subscribed to {escape(brand["name"])} status updates. '
                             f'<a href="{escape(unsub, quote=True)}" style="color:#687080">Unsubscribe</a>'])
        try:
            send_email(db, sub.email, subject, text_body, html, category="status_page")
            n += 1
        except Exception:  # noqa: BLE001 - one bad address must not stop the rest
            log.warning("Status update email to subscriber %s failed", sub.id)
    return n


def notify_subscribers(db: Session, now: datetime | None = None) -> int:
    """Worker pass: email confirmed subscribers about new problems, fixes and posted updates (idempotent)."""
    now = now or utc()
    sent = 0
    # 1) updates the agency posted
    pending = list(db.execute(select(StatusPageUpdate).where(StatusPageUpdate.notified_at.is_(None)).limit(100)).scalars())
    for u in pending:
        u.notified_at = now
        page = db.get(StatusPage, u.status_page_id)
        if page is None or not page.enabled or u.created_at < now - timedelta(hours=6):
            continue
        brand = branding(db, page)
        label = UPDATE_LABEL.get(u.status, u.status.title())
        sent += _send_update(db, page, brand, f"[{brand['name']}] {label}: {u.title}", u.title, [f"{label}: {u.body}"])
    db.commit()
    # 2) problems that started / were fixed on visible components
    pages = list(
        db.execute(
            select(StatusPage).where(
                StatusPage.enabled.is_(True),
                select(StatusPageSubscriber.id).where(
                    StatusPageSubscriber.status_page_id == StatusPage.id, StatusPageSubscriber.confirmed_at.is_not(None),
                    StatusPageSubscriber.unsubscribed_at.is_(None),
                ).exists(),
            )
        ).scalars()
    )
    window = now - timedelta(hours=6)
    for page in pages:
        comps = visible_components(db, page)
        if not comps:
            continue
        names = {m.id: (c.get("name") or "Service") for c, m in comps}
        floor = max(window, page.enabled_at or window)
        incs = list(db.execute(
            select(Incident).where(
                Incident.monitor_id.in_(list(names)),
                (Incident.started_at >= floor) | (Incident.resolved_at >= floor),
            )
        ).scalars())
        brand = None
        for inc in incs:
            for key, due in ((f"{inc.id}:opened", inc.started_at >= floor),
                             (f"{inc.id}:resolved", inc.resolved_at is not None and inc.resolved_at >= floor)):
                if not due:
                    continue
                ins = db.execute(
                    insert(StatusPageNotice)
                    .values(id=uuid.uuid4(), workspace_id=page.workspace_id, status_page_id=page.id, key=key, created_at=now)
                    .on_conflict_do_nothing(constraint="uq_status_notice_page_key")
                )
                if not ins.rowcount:
                    continue
                brand = brand or branding(db, page)
                comp = names[inc.monitor_id]
                title, sentence = public_problem(comp, problem_kind(inc))
                if key.endswith(":opened"):
                    sent += _send_update(db, page, brand, f"[{brand['name']}] Problem: {title}", title,
                                         [f"We detected a problem. {sentence}", "We'll email you again when it's fixed."])
                else:
                    mins = max(1, round(((inc.resolved_at or now) - inc.started_at).total_seconds() / 60))
                    sent += _send_update(db, page, brand, f"[{brand['name']}] Fixed: {title}", f"{comp} is working again",
                                         [f"This problem is fixed. {comp} is working normally again after {mins} min."])
        db.commit()
    return sent


# ---------------------------------------------------------------- custom domains
def verification_record(page: StatusPage) -> dict[str, str]:
    return {"type": "TXT", "name": f"{VERIFY_PREFIX}.{page.custom_domain}", "value": f"pulseboard-verify={page.domain_token}"}


def lookup_txt(name: str) -> list[str]:
    import dns.exception
    import dns.resolver

    try:
        ans = dns.resolver.resolve(name, "TXT", lifetime=5)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers):
        return []
    except dns.exception.Timeout as exc:
        raise RuntimeError("The DNS lookup timed out. Try again in a minute.") from exc
    return [b"".join(r.strings).decode(errors="replace") for r in ans]


def lookup_cname(name: str) -> str | None:
    import dns.exception
    import dns.resolver

    try:
        ans = dns.resolver.resolve(name, "CNAME", lifetime=5)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers, dns.exception.Timeout):
        return None
    for r in ans:
        return str(r.target).rstrip(".").lower()
    return None


def verify_domain(page: StatusPage) -> tuple[bool, str | None]:
    """TXT ownership check (required) + CNAME check (informational: proxies like Cloudflare flatten it)."""
    rec = verification_record(page)
    page.domain_checked_at = utc()
    try:
        values = lookup_txt(rec["name"])
    except RuntimeError as e:
        page.domain_error = str(e)
        return False, page.domain_error
    if rec["value"] not in [v.strip() for v in values]:
        page.domain_error = (f"We couldn't find the TXT record {rec['name']} with the value {rec['value']} yet. "
                             "DNS changes can take up to an hour to appear.")
        page.domain_verified_at = None
        return False, page.domain_error
    page.domain_verified_at = page.domain_verified_at or utc()
    target = lookup_cname(page.custom_domain or "")
    page.domain_error = None if target in (None, cname_target()) else (
        f"Verified. Note: {page.custom_domain} points to {target}, not {cname_target()}. "
        "Update the CNAME so visitors reach the page.")
    return True, page.domain_error


def page_for_host(db: Session, host: str) -> StatusPage | None:
    host = normalize_domain(host)
    if not host:
        return None
    return db.execute(
        select(StatusPage).where(func.lower(StatusPage.custom_domain) == host, StatusPage.domain_verified_at.is_not(None),
                                 StatusPage.enabled.is_(True))
    ).scalar_one_or_none()
