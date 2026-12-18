"""Builds reliability report snapshots and renders them as PDF."""
from __future__ import annotations

import io
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.models import Client, Incident, Monitor, MonitorResult, Project, Report, Workspace
from app.services.analytics import Scope, downtime_spans, report_deep
from app.services.entitlements import entitlements, has_feature
from app.services.status_pages import public_reason


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


def build_snapshot(db: Session, report: Report) -> dict[str, Any]:
    ws = db.get(Workspace, report.workspace_id)
    start, end = report.period_start, report.period_end
    mon_stmt = select(Monitor).where(Monitor.workspace_id == ws.id)
    if report.client_id:
        mon_stmt = mon_stmt.where(Monitor.client_id == report.client_id)
    if report.project_id:
        mon_stmt = mon_stmt.where(Monitor.project_id == report.project_id)
    # archived monitors are left out (they were removed from monitoring); only one archived after the
    # period ended was still a live monitor for the whole period, so it stays in a historical report
    monitors = [m for m in db.execute(mon_stmt).scalars() if m.archived_at is None or m.archived_at > end]
    ids = [m.id for m in monitors]
    projects = dict(db.execute(select(Project.id, Project.name).where(Project.workspace_id == ws.id)).all())
    clients = dict(db.execute(select(Client.id, Client.name).where(Client.workspace_id == ws.id)).all())

    per: dict = {}
    if ids:
        for mid, total, upish, avg, p95, vf in db.execute(
            select(
                MonitorResult.monitor_id,
                func.count(),
                func.count().filter(MonitorResult.outcome != "down"),
                func.avg(MonitorResult.latency_ms),
                func.percentile_cont(0.95).within_group(MonitorResult.latency_ms),
                func.count().filter(MonitorResult.validation_passed.is_(False)),
            )
            .where(MonitorResult.monitor_id.in_(ids), MonitorResult.checked_at >= start, MonitorResult.checked_at <= end)
            .group_by(MonitorResult.monitor_id)
        ):
            per[mid] = (total, upish, avg, p95, vf)

    inc_stmt = select(Incident).where(
        Incident.workspace_id == ws.id,
        Incident.started_at <= end,
        (Incident.resolved_at.is_(None)) | (Incident.resolved_at >= start),
    )
    if ids:
        inc_stmt = inc_stmt.where(Incident.monitor_id.in_(ids))
    incidents = list(db.execute(inc_stmt.order_by(Incident.started_at)).scalars()) if ids else []
    now = datetime.now(timezone.utc)
    downtime = 0
    inc_by_mon: dict = {}
    inc_rows = []
    for i in incidents:
        s = max(i.started_at, start)
        e = min(i.resolved_at or now, end)
        secs = max(0, int((e - s).total_seconds()))
        downtime += secs
        inc_by_mon[i.monitor_id] = inc_by_mon.get(i.monitor_id, 0) + 1
        inc_rows.append(
            {
                "title": i.title,
                "monitor": next((m.name for m in monitors if m.id == i.monitor_id), ""),
                "cause": i.cause.replace("_", " "),
                "status": i.status,
                "started_at": _iso(i.started_at),
                "resolved_at": _iso(i.resolved_at),
                "duration_seconds": secs,
                # client-safe: generic wording only (never hostnames or quoted API messages)
                "reason": public_reason(i),
            }
        )

    mon_rows = []
    tot_checks = tot_up = tot_vf = 0
    lat_weighted = 0.0
    for m in monitors:
        total, upish, avg, p95, vf = per.get(m.id, (0, 0, None, None, 0))
        tot_checks += total
        tot_up += upish
        tot_vf += vf
        if avg is not None:
            lat_weighted += float(avg) * total
        mon_rows.append(
            {
                "name": m.name,
                "client": clients.get(m.client_id),
                "project": projects.get(m.project_id),
                "method": m.method,
                "checks": total,
                "uptime_pct": round(100 * upish / total, 3) if total else None,
                "avg_latency_ms": round(avg) if avg is not None else None,
                "p95_latency_ms": round(p95) if p95 is not None else None,
                "incidents": inc_by_mon.get(m.id, 0),
                "validation_failures": vf,
            }
        )
    with_lat = [r for r in mon_rows if r["avg_latency_ms"] is not None]
    slowest = max(with_lat, key=lambda r: r["avg_latency_ms"]) if with_lat else None

    daily = []
    if ids:
        day = func.date_trunc("day", MonitorResult.checked_at).label("d")
        for d, total, upish, avg in db.execute(
            select(day, func.count(), func.count().filter(MonitorResult.outcome != "down"), func.avg(MonitorResult.latency_ms))
            .where(MonitorResult.monitor_id.in_(ids), MonitorResult.checked_at >= start, MonitorResult.checked_at <= end)
            .group_by(day)
            .order_by(day)
        ):
            daily.append(
                {
                    "date": d.date().isoformat(),
                    "uptime_pct": round(100 * upish / total, 3) if total else None,
                    "avg_latency_ms": round(avg) if avg is not None else None,
                    "checks": total,
                }
            )

    spans = downtime_spans(db, Scope(ws_id=ws.id, client_id=report.client_id, project_id=report.project_id), start, end)
    worst_down = max((v["downtime_seconds"] for k, v in spans.items() if k in set(ids)), default=0)
    for row, m in zip(mon_rows, monitors):
        row["downtime_seconds"] = spans.get(m.id, {}).get("downtime_seconds", 0)

    branded = has_feature(db, ws.id, "branded_reports")
    # Deep, client-safe analytics (aggregates only: no URLs, headers, credentials, bodies or error messages).
    try:
        history = entitlements(db, ws.id)["limits"]["history_days"]
        deep = report_deep(db, ws, report.client_id, report.project_id, start, end, history)
    except AppError:  # e.g. the whole period is outside the plan's history
        deep = None
    return {
        "agency": {
            "name": ws.name,
            "brand_color": ws.brand_color if branded else None,
            "logo_url": ws.logo_url if branded else None,
        },
        "client": {"name": clients.get(report.client_id)} if report.client_id else None,
        "project": {"name": projects.get(report.project_id)} if report.project_id else None,
        "kind": report.kind,
        "title": report.title,
        "period": {"start": _iso(start), "end": _iso(end)},
        "summary": {
            "uptime_pct": round(100 * tot_up / tot_checks, 3) if tot_checks else None,
            "monitors": len(monitors),
            "total_checks": tot_checks,
            "incidents": len(incidents),
            "resolved_incidents": sum(1 for i in incidents if i.status in ("resolved", "closed")),
            # A-04: ONE downtime figure for the whole report: the worst API's downtime from spans of failed
            # checks, the same number the SLA block uses. Incident durations are reported separately.
            "downtime_seconds": worst_down,
            "incident_time_seconds": downtime,
            "avg_latency_ms": round(lat_weighted / tot_checks) if tot_checks and with_lat else None,
            "validation_failures": tot_vf,
            "slowest_api": {"name": slowest["name"], "avg_latency_ms": slowest["avg_latency_ms"]} if slowest else None,
        },
        "monitors": mon_rows,
        "incidents": inc_rows,
        "daily": daily,
        "deep": deep,
        "generated_at": _iso(now),
        "methodology": (
            "Uptime is the share of scheduled and manual checks that did not fail during the period. "
            f"Checks run from: {get_settings().monitoring_region}. Downtime is the duration of incidents within the period."
        ),
    }


# ---------------------------------------------------------------- PDF
def _fmt_dur(secs: int) -> str:
    if secs < 60:
        return f"{secs}s"
    m, s = divmod(secs, 60)
    if m < 60:
        return f"{m}m {s}s"
    h, m = divmod(m, 60)
    return f"{h}h {m}m"


def render_pdf(data: dict[str, Any]) -> bytes:
    from reportlab.graphics.charts.barcharts import VerticalBarChart
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    accent = colors.HexColor(data["agency"].get("brand_color") or "#3859D6")
    ink = colors.HexColor("#171A22")
    muted = colors.HexColor("#687080")
    line = colors.HexColor("#E5E8EE")
    soft = colors.HexColor("#F7F8FA")

    h1 = ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=ink)
    h2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=ink, spaceBefore=14, spaceAfter=6)
    body = ParagraphStyle("b", fontName="Helvetica", fontSize=9.5, leading=13, textColor=ink)
    small = ParagraphStyle("s", fontName="Helvetica", fontSize=8, leading=11, textColor=muted)
    kpi_v = ParagraphStyle("kv", fontName="Helvetica-Bold", fontSize=16, leading=19, textColor=ink)
    kpi_l = ParagraphStyle("kl", fontName="Helvetica", fontSize=8, leading=10, textColor=muted)

    from html import escape as e

    buf = io.BytesIO()
    generated = data.get("generated_at", "")[:16].replace("T", " ")

    def on_page(canvas, doc):
        canvas.saveState()
        canvas.setFillColor(accent)
        canvas.rect(0, A4[1] - 6, A4[0], 6, fill=1, stroke=0)
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(muted)
        canvas.drawString(18 * mm, 10 * mm, f"{data['agency']['name']} · Reliability report · Generated {generated} UTC")
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=18 * mm, bottomMargin=18 * mm,
                            title=data["title"], author=data["agency"]["name"])
    story: list = []
    s = data["summary"]
    period = f"{data['period']['start'][:10]} – {data['period']['end'][:10]}"
    scope = " · ".join(x for x in [
        (data.get("client") or {}).get("name"), (data.get("project") or {}).get("name")
    ] if x) or "All clients"
    story.append(Paragraph(e(data["agency"]["name"]).upper(), ParagraphStyle("ag", parent=small, textColor=accent, fontName="Helvetica-Bold")))
    story.append(Spacer(1, 4))
    story.append(Paragraph(e(data["title"]), h1))
    story.append(Spacer(1, 4))
    story.append(Paragraph(f"{e(scope)} &nbsp;·&nbsp; {period}", body))
    story.append(Spacer(1, 14))

    def kpi(label: str, value: str):
        return [Paragraph(value, kpi_v), Paragraph(label, kpi_l)]

    up = f"{s['uptime_pct']:.2f}%" if s["uptime_pct"] is not None else "No data"
    lat = f"{s['avg_latency_ms']} ms" if s["avg_latency_ms"] is not None else "—"
    kpis = [
        kpi("Overall uptime", up),
        kpi("Monitored APIs", str(s["monitors"])),
        kpi("Incidents", f"{s['incidents']} ({s['resolved_incidents']} resolved)"),
        kpi("Downtime (worst API)", _fmt_dur(s["downtime_seconds"])),
        kpi("Average response", lat),
    ]
    t = Table([kpis], colWidths=[(A4[0] - 36 * mm) / 5] * 5)
    t.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.6, line), ("INNERGRID", (0, 0), (-1, -1), 0.6, line),
        ("BACKGROUND", (0, 0), (-1, -1), soft), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(t)

    summary_lines = [
        f"Across {s['monitors']} monitored API(s) and {s['total_checks']:,} checks, availability was {up}.",
    ]
    if s.get("slowest_api"):
        summary_lines.append(f"The slowest endpoint was {e(s['slowest_api']['name'])} at {s['slowest_api']['avg_latency_ms']} ms on average.")
    summary_lines.append(f"Response validation failed on {s['validation_failures']} check(s).")
    story.append(Paragraph("Summary", h2))
    story.append(Paragraph(" ".join(summary_lines), body))

    deep = data.get("deep") or None
    w = A4[0] - 36 * mm
    table_style = [
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8), ("TEXTCOLOR", (0, 0), (-1, 0), muted),
        ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5), ("LINEBELOW", (0, 0), (-1, -1), 0.5, line),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]

    def ms(v):
        return f"{v:.0f} ms" if v is not None else "—"

    if deep:
        sla = deep.get("sla") or {}
        health = deep.get("health") or {}
        story.append(Paragraph("Service level", h2))
        if sla.get("achieved_pct") is not None:
            verdict = "met" if sla.get("met") else "not met"
            sla_line = (
                f"<b>SLA target {sla['target_pct']:.2f}% · achieved {sla['achieved_pct']:.3f}% · {verdict}.</b> "
                f"Allowed downtime for the period: {_fmt_dur(int(sla['allowed_downtime_seconds']))}; "
                f"downtime used (worst API): {_fmt_dur(int(sla.get('actual_downtime_seconds') or 0))} "
                f"({sla.get('monitors_meeting_target', 0)} of {sla.get('monitors_total', 0)} APIs within budget)."
            )
        else:
            sla_line = f"SLA target {sla.get('target_pct', 99.9):.2f}%: no checks were recorded in this period."
        story.append(Paragraph(sla_line, body))
        if health.get("grade"):
            story.append(Spacer(1, 4))
            story.append(Paragraph(f"Health grade <b>{health['grade']}</b> ({health['score']:.0f}/100), combining uptime, "
                                   "p95 latency against each API's threshold, open incidents and breaking changes.", body))
        k = deep.get("kpis") or {}
        deltas = []
        for key, label, fmt in (("uptime_pct", "uptime", "{:+.3f} pts"), ("p95_latency_ms", "p95 latency", "{:+.0f} ms"),
                                ("incidents", "incidents", "{:+.0f}"), ("mttr_seconds", "MTTR", None)):
            ch = (k.get(key) or {}).get("change")
            if ch is None:
                continue
            deltas.append(f"{label} {(_fmt_dur(abs(int(ch))) if fmt is None else fmt.format(ch))}"
                          + (" (longer)" if fmt is None and ch > 0 else " (shorter)" if fmt is None and ch < 0 else ""))
        if deltas:
            story.append(Spacer(1, 4))
            story.append(Paragraph("Versus the previous period: " + "; ".join(deltas) + ".", small))
        tb = deep.get("timing_breakdown") or {}
        if tb.get("total_ms") is not None:
            story.append(Spacer(1, 4))
            story.append(Paragraph(
                f"Average response time breakdown: DNS {ms(tb.get('dns_ms'))}, connect {ms(tb.get('connect_ms'))}, "
                f"TLS {ms(tb.get('tls_ms'))}, server time to first byte {ms(tb.get('ttfb_ms'))}, "
                f"download {ms(tb.get('transfer_ms'))}.", small))

        if deep.get("monitors"):
            story.append(Paragraph("Latency percentiles", h2))
            prow = [["API", "Uptime", "p50", "p95", "p99", "Apdex"]]
            for m in deep["monitors"]:
                prow.append([Paragraph(e(m["name"] or ""), body),
                             f"{m['uptime_pct']:.2f}%" if m["uptime_pct"] is not None else "—",
                             ms(m["p50_latency_ms"]), ms(m["p95_latency_ms"]), ms(m["p99_latency_ms"]),
                             f"{m['apdex']:.2f}" if m.get("apdex") is not None else "—"])
            pt = Table(prow, colWidths=[w * 0.36, w * 0.13, w * 0.12, w * 0.13, w * 0.13, w * 0.13], repeatRows=1)
            pt.setStyle(TableStyle(table_style + [("ALIGN", (1, 0), (-1, -1), "RIGHT")]))
            story.append(pt)

    if data["daily"]:
        story.append(Paragraph("Daily uptime", h2))
        d = Drawing(A4[0] - 36 * mm, 120)
        bc = VerticalBarChart()
        bc.x, bc.y, bc.height, bc.width = 30, 20, 90, A4[0] - 36 * mm - 40
        vals = [x["uptime_pct"] if x["uptime_pct"] is not None else 0 for x in data["daily"]]
        bc.data = [vals]
        # A-13: the axis must include the lowest day, with steps aligned to the minimum
        low = min(vals) if vals else 100
        span = 100 - low
        step = 1 if span < 4 else 2 if span < 8 else 5 if span < 20 else 10 if span < 50 else 20
        bc.valueAxis.valueMin = max(0, int(low // step) * step - (step if low % step == 0 and low > 0 else 0))
        bc.valueAxis.valueStep = step
        bc.valueAxis.valueMax = 100
        bc.valueAxis.labels.fontSize = 7
        bc.categoryAxis.categoryNames = [x["date"][5:] for x in data["daily"]]
        bc.categoryAxis.labels.fontSize = 6.5
        bc.categoryAxis.labels.angle = 45 if len(vals) > 14 else 0
        bc.categoryAxis.labels.dy = -6 if len(vals) > 14 else -2
        bc.bars[0].fillColor = accent
        bc.bars[0].strokeColor = None
        d.add(bc)
        story.append(d)

    story.append(Paragraph("Monitored APIs", h2))
    rows = [["API", "Project", "Checks", "Uptime", "Avg", "p95", "Incidents"]]
    for m in data["monitors"]:
        rows.append([
            Paragraph(e(m["name"]), body), Paragraph(e(m["project"] or ""), small), f"{m['checks']:,}",
            f"{m['uptime_pct']:.2f}%" if m["uptime_pct"] is not None else "—",
            f"{m['avg_latency_ms']} ms" if m["avg_latency_ms"] is not None else "—",
            f"{m['p95_latency_ms']} ms" if m["p95_latency_ms"] is not None else "—",
            str(m["incidents"]),
        ])
    if len(rows) == 1:
        rows.append(["No monitors in scope", "", "", "", "", "", ""])
    w = A4[0] - 36 * mm
    mt = Table(rows, colWidths=[w * 0.28, w * 0.2, w * 0.1, w * 0.11, w * 0.1, w * 0.1, w * 0.11], repeatRows=1)
    mt.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8), ("TEXTCOLOR", (0, 0), (-1, 0), muted),
        ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5), ("LINEBELOW", (0, 0), (-1, -1), 0.5, line),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(mt)

    story.append(Paragraph("Incidents", h2))
    if data["incidents"]:
        irows = [["Incident", "Started (UTC)", "Duration", "Cause", "Status"]]
        for i in data["incidents"]:
            irows.append([
                Paragraph(e(i["title"]), body), i["started_at"][:16].replace("T", " "), _fmt_dur(i["duration_seconds"]),
                Paragraph(e(i["cause"]), small), i["status"].capitalize(),
            ])
        it = Table(irows, colWidths=[w * 0.36, w * 0.2, w * 0.12, w * 0.18, w * 0.14], repeatRows=1)
        it.setStyle(TableStyle([
            ("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8), ("TEXTCOLOR", (0, 0), (-1, 0), muted),
            ("FONT", (0, 1), (-1, -1), "Helvetica", 8.5), ("LINEBELOW", (0, 0), (-1, -1), 0.5, line),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(it)
    else:
        story.append(Paragraph("No incidents were recorded during this period.", body))
    if deep and deep.get("incidents"):
        mttr = deep.get("mttr_seconds")
        story.append(Spacer(1, 4))
        story.append(Paragraph(
            f"Mean time to resolve: {_fmt_dur(int(mttr)) if mttr is not None else '—'} across "
            f"{sum(1 for i in deep['incidents'] if i.get('resolved_at'))} resolved incident(s). "
            f"Breaking API changes detected: {deep.get('breaking_changes', 0)}.", small))

    story.append(Spacer(1, 16))
    story.append(Paragraph(e(data["methodology"]), small))
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()
