"""Invoice / receipt PDF (reportlab).

Prices in the plan catalogue are tax-inclusive; the PDF shows the amount charged and the buyer's
GSTIN / VAT id from the billing profile snapshot. Where Stripe hosts its own tax invoice, the
invoice row also carries that `receipt_url`.
"""
from __future__ import annotations

import io

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from app.core.config import get_settings
from app.core.plans import PLANS
from app.models import Invoice

_SYMBOL = {"INR": "Rs. ", "USD": "$", "EUR": "EUR ", "GBP": "GBP "}


def money(amount_minor: int, currency: str) -> str:
    return f"{_SYMBOL.get(currency.upper(), currency.upper() + ' ')}{amount_minor / 100:,.2f}"


def render_invoice_pdf(inv: Invoice, workspace_name: str) -> bytes:
    s = get_settings()
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    x, y = 20 * mm, h - 25 * mm
    ink, muted = colors.HexColor("#14161b"), colors.HexColor("#6b7280")

    c.setFillColor(ink)
    c.setFont("Helvetica-Bold", 18)
    c.drawString(x, y, "Invoice" if inv.status == "paid" else "Payment failed")
    c.setFont("Helvetica", 10)
    c.drawRightString(w - x, y, inv.number)
    y -= 6 * mm
    c.setFillColor(muted)
    c.drawRightString(w - x, y, f"Issued {inv.created_at:%d %b %Y}")

    # seller / buyer
    y -= 14 * mm
    seller = [s.invoice_seller_name] + [ln for ln in s.invoice_seller_address.replace("\\n", "\n").splitlines() if ln.strip()]
    if s.invoice_seller_tax_id:
        seller.append(f"Tax ID: {s.invoice_seller_tax_id}")
    b = inv.billing_details or {}
    buyer = [b.get("name") or workspace_name]
    buyer += [ln for ln in str(b.get("address") or "").splitlines() if ln.strip()]
    if b.get("country"):
        buyer.append(str(b["country"]))
    if b.get("email"):
        buyer.append(str(b["email"]))
    if b.get("tax_id"):
        buyer.append(f"GSTIN / VAT: {b['tax_id']}")
    for col, title, lines in ((x, "From", seller), (w / 2, "Billed to", buyer)):
        yy = y
        c.setFillColor(muted)
        c.setFont("Helvetica-Bold", 9)
        c.drawString(col, yy, title.upper())
        c.setFillColor(ink)
        c.setFont("Helvetica", 10)
        for ln in lines[:7]:
            yy -= 5 * mm
            c.drawString(col, yy, ln[:60])
    y -= 48 * mm

    # line item
    c.setStrokeColor(colors.HexColor("#e5e7eb"))
    c.line(x, y, w - x, y)
    y -= 6 * mm
    c.setFont("Helvetica-Bold", 9)
    c.setFillColor(muted)
    c.drawString(x, y, "DESCRIPTION")
    c.drawString(x + 95 * mm, y, "PERIOD")
    c.drawRightString(w - x, y, "AMOUNT")
    y -= 7 * mm
    c.setFont("Helvetica", 10)
    c.setFillColor(ink)
    plan = PLANS.get(inv.plan_code, {}).get("name", inv.plan_code)
    c.drawString(x, y, f"Pulseboard {plan} plan subscription")
    c.drawString(x + 95 * mm, y, f"{inv.period_start:%d %b %Y} - {inv.period_end:%d %b %Y}")
    c.drawRightString(w - x, y, money(inv.amount, inv.currency))
    y -= 5 * mm
    c.line(x, y, w - x, y)
    y -= 8 * mm
    c.setFont("Helvetica-Bold", 11)
    c.drawString(x + 95 * mm, y, "Total" + (" paid" if inv.status == "paid" else " due"))
    c.drawRightString(w - x, y, money(inv.amount, inv.currency))
    y -= 6 * mm
    c.setFont("Helvetica", 9)
    c.setFillColor(muted)
    c.drawString(x + 95 * mm, y, "Amount includes applicable taxes.")

    c.setFont("Helvetica", 8.5)
    foot = f"Workspace: {workspace_name}"
    if s.support_email:
        foot += f"   ·   Questions: {s.support_email}"
    c.drawString(x, 18 * mm, foot)
    if inv.receipt_url:
        c.drawString(x, 13 * mm, "The payment provider's tax invoice is available from your billing page.")
    c.showPage()
    c.save()
    return buf.getvalue()
