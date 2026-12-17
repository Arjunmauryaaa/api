"""Email delivery. Every message is written to email_outbox; SMTP is used when configured.

Without SMTP (local development) messages are marked `logged` and can be read in the
development mailbox (GET /api/v1/dev/mailbox, only when APP_ENV=development).
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from datetime import datetime, timezone
from email.message import EmailMessage

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import EmailOutbox

log = logging.getLogger("app.mailer")


def _smtp_send(to: str, subject: str, text: str, html: str | None) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["From"] = s.email_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
        if s.smtp_starttls:
            smtp.starttls(context=ssl.create_default_context())
        if s.smtp_user:
            smtp.login(s.smtp_user, s.smtp_password)
        smtp.send_message(msg)


def send_email(
    db: Session, to: str, subject: str, text: str, html: str | None = None, category: str = "system"
) -> EmailOutbox:
    row = EmailOutbox(to_address=to, subject=subject, body_text=text, body_html=html, category=category)
    db.add(row)
    db.flush()
    s = get_settings()
    if s.smtp_host:
        try:
            _smtp_send(to, subject, text, html)
            row.status = "sent"
            row.sent_at = datetime.now(timezone.utc)
        except Exception as exc:  # noqa: BLE001
            row.status = "failed"
            row.error = str(exc)[:500]
            log.warning("SMTP delivery to %s failed: %s", to, exc)
            raise
    else:
        row.status = "logged"
        row.sent_at = datetime.now(timezone.utc)
        log.info("[dev-mailbox] to=%s subject=%s", to, subject)
    return row


def simple_html(title: str, lines: list[str], cta: tuple[str, str] | None = None) -> str:
    from html import escape

    body = "".join(f'<p style="margin:0 0 12px;color:#171a22">{escape(line)}</p>' for line in lines)
    button = ""
    if cta:
        button = (
            f'<p style="margin:20px 0"><a href="{escape(cta[1])}" style="background:#3859d6;color:#fff;'
            f'padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:600">{escape(cta[0])}</a></p>'
        )
    return (
        '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;'
        'border:1px solid #e5e8ee;border-radius:10px">'
        f'<h2 style="margin:0 0 16px;font-size:18px;color:#171a22">{escape(title)}</h2>{body}{button}'
        f'<p style="margin-top:24px;font-size:12px;color:#687080">Sent by {escape(get_settings().app_name)}</p></div>'
    )
