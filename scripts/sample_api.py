"""A tiny local API you can deliberately break, for demonstrating monitoring end to end.

    python scripts/sample_api.py            # http://127.0.0.1:8099

Endpoints:
    GET  /v1/users/1    JSON user (shape changes in "changed" mode)
    GET  /v1/orders     JSON list
    GET  /health        {"status": "ok"}
    GET  /              control panel (switch modes in the browser)
    POST /__mode/<ok|fail|slow|changed|down>

To monitor it from the app, SSRF_DEV_ALLOWLIST must contain 127.0.0.1:8099 (it does in the
generated development .env). This allowlist is refused when APP_ENV=production.
"""
from __future__ import annotations

import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

STATE = {"mode": "ok"}
PORT = 8099

PANEL = """<!doctype html><html><head><meta charset=utf-8><title>Sample API control</title>
<style>body{font:14px system-ui;margin:40px;color:#171a22}button{font:inherit;padding:8px 14px;margin:4px;border:1px solid #d4d8e1;
border-radius:8px;background:#fff;cursor:pointer}button.on{background:#171a22;color:#fff}code{background:#f2f3f6;padding:2px 6px;border-radius:4px}</style>
</head><body><h2>Sample API: control panel</h2><p>Current mode: <b id=m>%s</b></p>
<p>%s</p><p>Monitor <code>http://127.0.0.1:8099/v1/users/1</code> with an assertion <code>userId exists</code>.</p>
<ul><li><b>ok</b>: healthy JSON</li><li><b>fail</b>: HTTP 500</li><li><b>slow</b>: 2.5 s responses</li>
<li><b>changed</b>: <code>userId</code> renamed to <code>id</code> (breaking change)</li><li><b>down</b>: connection closed</li></ul>
<script>async function s(m){await fetch('/__mode/'+m,{method:'POST'});location.reload()}</script></body></html>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print(f"[sample-api] {self.command} {self.path} -> mode={STATE['mode']}")

    def _json(self, code: int, body):
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):  # noqa: N802
        mode = STATE["mode"]
        if self.path == "/":
            buttons = "".join(
                f'<button class="{"on" if m == mode else ""}" onclick="s(\'{m}\')">{m}</button>'
                for m in ("ok", "fail", "slow", "changed", "down")
            )
            raw = (PANEL % (mode, buttons)).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        if mode == "down" and self.path != "/":
            self.close_connection = True
            self.connection.close()
            return
        if mode == "slow":
            time.sleep(2.5)
        if mode == "fail" and self.path.startswith("/v1/"):
            return self._json(500, {"error": "internal_error", "message": "Database connection failed"})
        if self.path.startswith("/v1/users/1"):
            if mode == "changed":
                return self._json(200, {"id": 101, "name": "Arjun", "email": "arjun@example.com", "active": True, "plan": "pro"})
            return self._json(200, {"userId": 101, "name": "Arjun", "email": "arjun@example.com", "active": True})
        if self.path.startswith("/v1/orders"):
            return self._json(200, {"data": [{"id": 1, "total": 1299.0, "status": "paid"}, {"id": 2, "total": 349.5, "status": "pending"}], "count": 2})
        if self.path.startswith("/health"):
            return self._json(200, {"status": "ok"})
        return self._json(404, {"error": "not_found"})

    def do_POST(self):  # noqa: N802
        if self.path.startswith("/__mode/"):
            mode = self.path.rsplit("/", 1)[1]
            if mode in ("ok", "fail", "slow", "changed", "down"):
                STATE["mode"] = mode
                return self._json(200, {"mode": mode})
        return self._json(404, {"error": "not_found"})


if __name__ == "__main__":
    print(f"Sample API on http://127.0.0.1:{PORT}  (control panel at /)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
