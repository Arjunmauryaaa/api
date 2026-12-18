"""Email delivery. Every message is written to email_outbox, then sent through EMAIL_PROVIDER.

Providers: smtp (any SMTP relay: SES, Mailgun, Brevo, Gmail Workspace...), resend (HTTP API),
postmark (HTTP API) or dev. With `dev` (the default when SMTP_HOST is empty) messages are marked
`logged` and can be read in the development mailbox (GET /api/v1/dev/mailbox, APP_ENV=development only).
Production refuses to start with the dev provider (see app.core.config.production_problems).
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from datetime import datetime, timezone
from email.message import EmailMessage

import httpx
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import EmailOutbox

log = logging.getLogger("app.mailer")

RESEND_URL = "https://api.resend.com/emails"
POSTMARK_URL = "https://api.postmarkapp.com/email"


class EmailDeliveryError(RuntimeError):
    pass


def _smtp_send(to: str, subject: str, text: str, html: str | None) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["From"] = s.email_from
    msg["To"] = to
    msg["Subject"] = subject
    if s.email_reply_to:
        msg["Reply-To"] = s.email_reply_to
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")
    if s.smtp_port == 465:  # implicit TLS
        with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=15, context=ssl.create_default_context()) as smtp:
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
        return
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
        if s.smtp_starttls:
            smtp.starttls(context=ssl.create_default_context())
        if s.smtp_user:
            smtp.login(s.smtp_user, s.smtp_password)
        smtp.send_message(msg)


def _http_error(provider: str, resp: httpx.Response) -> EmailDeliveryError:
    # Never include request headers (API keys) in the error; the body is the provider's error message.
    return EmailDeliveryError(f"{provider} API returned HTTP {resp.status_code}: {resp.text[:300]}")


def _resend_send(to: str, subject: str, text: str, html: str | None) -> None:
    s = get_settings()
    payload: dict = {"from": s.email_from, "to": [to], "subject": subject, "text": text}
    if html:
        payload["html"] = html
    if s.email_reply_to:
        payload["reply_to"] = s.email_reply_to
    resp = httpx.post(RESEND_URL, json=payload, headers={"Authorization": f"Bearer {s.resend_api_key}"}, timeout=15)
    if resp.status_code >= 300:
        raise _http_error("Resend", resp)


def _postmark_send(to: str, subject: str, text: str, html: str | None) -> None:
    s = get_settings()
    payload: dict = {
        "From": s.email_from,
        "To": to,
        "Subject": subject,
        "TextBody": text,
        "MessageStream": s.postmark_message_stream,
    }
    if html:
        payload["HtmlBody"] = html
    if s.email_reply_to:
        payload["ReplyTo"] = s.email_reply_to
    resp = httpx.post(
        POSTMARK_URL,
        json=payload,
        headers={"X-Postmark-Server-Token": s.postmark_server_token, "Accept": "application/json"},
        timeout=15,
    )
    if resp.status_code >= 300:
        raise _http_error("Postmark", resp)


SENDERS = {"smtp": _smtp_send, "resend": _resend_send, "postmark": _postmark_send}


def send_email(
    db: Session, to: str, subject: str, text: str, html: str | None = None, category: str = "system"
) -> EmailOutbox:
    row = EmailOutbox(to_address=to, subject=subject, body_text=text, body_html=html, category=category)
    db.add(row)
    db.flush()
    provider = get_settings().resolved_email_provider
    sender = SENDERS.get(provider)
    if sender is not None:
        try:
            sender(to, subject, text, html)
            row.status = "sent"
            row.sent_at = datetime.now(timezone.utc)
        except Exception as exc:  # noqa: BLE001
            row.status = "failed"
            row.error = str(exc)[:500]
            log.warning("%s delivery to %s failed: %s", provider, to, exc)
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
