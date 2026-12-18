"use client";
import { useState } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/cn";

const PAYLOAD = `{
  "version": "2026-12-01",
  "event": "incident.opened",
  "incident_id": "6f1c2b9e-…",
  "monitor_id": "b0a4…",
  "monitor_name": "Checkout API",
  "client_id": "41de…",
  "client_name": "Acme Retail",
  "project_id": "9c7a…",
  "project_name": "Mobile app API",
  "status": "down",
  "severity": "major",
  "reason": "Expected status 200, got 503",
  "started_at": "2026-12-17T09:41:07+00:00",
  "resolved_at": null,
  "duration_seconds": null,
  "timestamp": "2026-12-17T09:42:10+00:00",
  "url": "https://your-app/app/incidents/6f1c2b9e-…"
}`;

const HEADERS = `Content-Type: application/json
X-Pulseboard-Event: incident.opened
X-Pulseboard-Delivery: <delivery id>
X-Pulseboard-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256>`;

const NODE = `import crypto from "node:crypto";
import express from "express";

const app = express();
const SECRET = process.env.PULSEBOARD_WEBHOOK_SECRET; // whsec_…

// Use the RAW body: re-serialised JSON will not match the signature.
app.post("/hooks/pulseboard", express.raw({ type: "application/json" }), (req, res) => {
  const header = req.get("X-Pulseboard-Signature") ?? "";
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2)));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return res.status(400).send("stale");

  const expected = crypto
    .createHmac("sha256", SECRET)
    .update(\`\${t}.\`)
    .update(req.body) // Buffer
    .digest("hex");
  const ok =
    typeof parts.v1 === "string" &&
    parts.v1.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));
  if (!ok) return res.status(400).send("bad signature");

  const event = JSON.parse(req.body.toString("utf8"));
  console.log(event.event, event.incident_id);
  res.sendStatus(204);
});`;

const PYTHON = `import hashlib, hmac, json, os, time
from flask import Flask, request, abort

app = Flask(__name__)
SECRET = os.environ["PULSEBOARD_WEBHOOK_SECRET"].encode()  # whsec_…

@app.post("/hooks/pulseboard")
def pulseboard():
    raw = request.get_data()  # raw bytes, before any JSON parsing
    header = request.headers.get("X-Pulseboard-Signature", "")
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    try:
        t = int(parts["t"])
    except (KeyError, ValueError):
        abort(400)
    if abs(time.time() - t) > 300:
        abort(400)  # replay protection

    expected = hmac.new(SECRET, f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, parts.get("v1", "")):
        abort(400)

    event = json.loads(raw)
    print(event["event"], event.get("incident_id"))
    return "", 204`;

function Code({ code, label }: { code: string; label: string }) {
  return (
    <div className="relative min-w-0 max-w-full overflow-hidden rounded-[8px] border border-line bg-[#fbfbfc]">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="text-[11.5px] font-medium text-muted">{label}</span>
        <CopyButton value={code} className="h-7 text-[12px]" />
      </div>
      <pre className="code-area max-h-[360px] max-w-full overflow-auto px-3 py-2.5 text-[12px] leading-relaxed text-ink" tabIndex={0} aria-label={label}>
        {code}
      </pre>
    </div>
  );
}

export function WebhookDocs() {
  const [lang, setLang] = useState<"node" | "python">("node");
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
        <p className="text-[13px] leading-relaxed text-muted">
          We send a <span className="font-mono text-ink">POST</span> with a JSON body for <span className="font-mono text-ink">incident.opened</span>,{" "}
          <span className="font-mono text-ink">incident.resolved</span> and <span className="font-mono text-ink">incident.updated</span> (plus{" "}
          <span className="font-mono text-ink">test</span>). Respond with any 2xx within 10 seconds. Failed deliveries retry with exponential backoff, up to 6 attempts.
        </p>
        <Code code={HEADERS} label="Request headers" />
        <Code code={PAYLOAD} label="Payload" />
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3">
        <p className="break-words text-[13px] leading-relaxed text-muted">
          Verify every request: compute <span className="font-mono text-ink">HMAC-SHA256(secret, &quot;&lt;t&gt;.&lt;raw body&gt;&quot;)</span>, compare it in constant time with{" "}
          <span className="font-mono text-ink">v1</span>, and reject timestamps older than 5 minutes.
        </p>
        <div role="tablist" aria-label="Language" className="inline-flex w-fit rounded-[8px] border border-line bg-surface p-0.5">
          {(["node", "python"] as const).map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={lang === l}
              onClick={() => setLang(l)}
              className={cn("h-7 rounded-[6px] px-3 text-[12.5px] font-medium", lang === l ? "bg-ink text-white" : "text-muted hover:text-ink")}
            >
              {l === "node" ? "Node.js" : "Python"}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="min-w-0">{lang === "node" ? <Code code={NODE} label="Node.js (Express)" /> : <Code code={PYTHON} label="Python (Flask)" />}</div>
      </div>
    </div>
  );
}
