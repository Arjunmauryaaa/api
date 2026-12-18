"""A tiny local API you can deliberately break, for demonstrating monitoring end to end.

    python scripts/sample_api.py            # http://127.0.0.1:8099

Endpoints:
    GET  /v1/users/1    JSON user (shape changes in "changed" mode)
    GET  /v1/orders     JSON list
    GET  /health        {"status": "ok"}
    GET  /v1/health     {"status": "ok", ...}
    GET  /v1/orders/<id>        one order (404 for unknown ids)
    POST /v1/orders             create an order (201)
    GET  /v1/products?limit=n   needs header X-API-Key: demo-key
    GET  /v1/account            needs header Authorization: Bearer demo-token
    GET  /openapi.json          OpenAPI 3.1 description of the /v1 endpoints (for imports)
    GET  /              control panel (switch modes in the browser)
    POST /__mode/<ok|fail|slow|changed|down>

To monitor it from the app, SSRF_DEV_ALLOWLIST must contain 127.0.0.1:8099 (it does in the
generated development .env). This allowlist is refused when APP_ENV=production.
"""
from __future__ import annotations

import json
import secrets
import os
import re
import time
from urllib.parse import parse_qs, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

STATE = {"mode": "ok"}
PORT = 8099
ORDERS = [
    {"id": 1, "total": 1299.0, "status": "paid", "customer": "Acme Retail"},
    {"id": 2, "total": 349.5, "status": "pending", "customer": "Northwind"},
]
PRODUCTS = [{"sku": f"SKU-{i:03d}", "name": n, "price": p, "in_stock": i % 3 != 0}
            for i, (n, p) in enumerate([("Desk lamp", 39.0), ("Notebook", 4.5), ("Monitor arm", 89.0),
                                        ("Headphones", 129.0), ("Keyboard", 79.0), ("Webcam", 59.0)], 1)]

OPENAPI = {
    "openapi": "3.1.0",
    "info": {"title": "Sample Shop API", "version": "1.2.0", "description": "Local demo API used for imports."},
    "servers": [{"url": "http://127.0.0.1:8099"}],
    "tags": [{"name": "Orders"}, {"name": "Catalog"}, {"name": "Account"}, {"name": "Status"}],
    "components": {
        "securitySchemes": {
            "bearerAuth": {"type": "http", "scheme": "bearer"},
            "apiKey": {"type": "apiKey", "in": "header", "name": "X-API-Key"},
        },
        "schemas": {
            "Order": {"type": "object", "required": ["id", "total", "status"],
                      "properties": {"id": {"type": "integer", "example": 1}, "total": {"type": "number"},
                                     "status": {"type": "string", "enum": ["paid", "pending", "refunded"]},
                                     "customer": {"type": "string"}}},
            "OrderList": {"type": "object", "required": ["data", "count"],
                          "properties": {"data": {"type": "array", "items": {"$ref": "#/components/schemas/Order"}},
                                         "count": {"type": "integer"}}},
            "Product": {"type": "object", "required": ["sku", "name", "price"],
                        "properties": {"sku": {"type": "string"}, "name": {"type": "string"}, "price": {"type": "number"},
                                       "in_stock": {"type": "boolean"}}},
        },
    },
    "paths": {
        "/v1/health": {"get": {"tags": ["Status"], "summary": "Health check", "operationId": "health",
                               "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {
                                   "type": "object", "required": ["status"], "properties": {"status": {"type": "string"}}}}}}}}},
        "/v1/orders": {
            "get": {"tags": ["Orders"], "summary": "List orders", "operationId": "listOrders",
                    "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/OrderList"}}}}}},
            "post": {"tags": ["Orders"], "summary": "Create order", "operationId": "createOrder",
                     "requestBody": {"content": {"application/json": {"example": {"total": 10.5, "customer": "Demo"}}}},
                     "responses": {"201": {"description": "Created", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Order"}}}}}},
        },
        "/v1/orders/{orderId}": {"get": {"tags": ["Orders"], "summary": "Get one order", "operationId": "getOrder",
                                         "parameters": [{"name": "orderId", "in": "path", "required": True, "schema": {"type": "integer"}, "example": 1}],
                                         "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Order"}}}},
                                                       "404": {"description": "Not found"}}}},
        "/v1/products": {"get": {"tags": ["Catalog"], "summary": "List products", "operationId": "listProducts",
                                 "security": [{"apiKey": []}],
                                 "parameters": [{"name": "limit", "in": "query", "schema": {"type": "integer", "default": 5}}],
                                 "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {
                                     "type": "object", "required": ["items"],
                                     "properties": {"items": {"type": "array", "items": {"$ref": "#/components/schemas/Product"}}}}}}}}}},
        "/v1/account": {"get": {"tags": ["Account"], "summary": "My account", "operationId": "getAccount",
                                "security": [{"bearerAuth": []}],
                                "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": {
                                    "type": "object", "required": ["id", "email", "plan"],
                                    "properties": {"id": {"type": "integer"}, "email": {"type": "string"}, "plan": {"type": "string"}}}}}},
                                              "401": {"description": "Missing or wrong token"}}}},
    },
}

PANEL = """<!doctype html><html><head><meta charset=utf-8><title>Sample API control</title>
<style>body{font:14px system-ui;margin:40px;color:#171a22}button{font:inherit;padding:8px 14px;margin:4px;border:1px solid #d4d8e1;
border-radius:8px;background:#fff;cursor:pointer}button.on{background:#171a22;color:#fff}code{background:#f2f3f6;padding:2px 6px;border-radius:4px}</style>
</head><body><h2>Sample API: control panel</h2><p>Current mode: <b id=m>%s</b></p>
<p>%s</p><p>Monitor <code>http://127.0.0.1:8099/v1/users/1</code> with an assertion <code>userId exists</code>.</p>
<ul><li><b>ok</b>: healthy JSON</li><li><b>fail</b>: HTTP 500</li><li><b>slow</b>: 2.5 s responses</li>
<li><b>changed</b>: <code>userId</code> renamed to <code>id</code> (breaking change)</li><li><b>down</b>: connection closed</li></ul>
<script>async function s(m){await fetch('/__mode/'+m,{method:'POST'});location.reload()}</script></body></html>"""


# ---------------------------------------------------------------- org-management API (chained Postman fixture)
# POST /v1/auth/login -> short-lived bearer token; groups and roles need it. In-memory storage.
TOKEN_TTL_S = int(os.environ.get("SAMPLE_TOKEN_TTL", "45"))
ORG = {"tokens": {}, "groups": {}, "roles": {}, "next": 1}


def _org_route(handler, method: str) -> bool:
    url = urlsplit(handler.path)
    path = url.path
    if not (path.startswith("/v1/auth/") or path.startswith("/v1/groups") or path.startswith("/v1/roles")):
        return False
    length = int(handler.headers.get("Content-Length") or 0)
    try:
        payload = json.loads(handler.rfile.read(length) or b"{}") if length else {}
    except ValueError:
        payload = {}
    if path == "/v1/auth/login" and method == "POST":
        if payload.get("email") == "admin@sample.test" and payload.get("password") == "demo-pass":
            tok = "tok_" + secrets.token_hex(12)
            ORG["tokens"][tok] = time.time() + TOKEN_TTL_S
            handler._json(200, {"data": {"token": tok, "expires_in": TOKEN_TTL_S, "user": {"id": 1, "email": "admin@sample.test"}}})
        else:
            handler._json(401, {"error": "invalid_credentials"})
        return True
    auth = handler.headers.get("Authorization") or ""
    tok = auth[7:] if auth.startswith("Bearer ") else ""
    exp = ORG["tokens"].get(tok)
    if not exp or exp < time.time():
        handler._json(401, {"error": "token_expired" if exp else "invalid_token"})
        return True

    def new_id() -> int:
        ORG["next"] += 1
        return ORG["next"] - 1

    m = re.fullmatch(r"/v1/(groups|roles)(?:/([^/]+))?", path)
    if not m:
        handler._json(404, {"error": "not_found"})
        return True
    kind, ident = m.group(1), m.group(2)
    store = ORG[kind]
    if ident is None:
        if method == "GET":
            handler._json(200, {"data": list(store.values()), "count": len(store)})
        elif method == "POST":
            if not payload.get("name"):
                handler._json(422, {"error": "name_required"})
                return True
            item = {"id": new_id(), "name": payload["name"]}
            if kind == "roles":
                item["group_id"] = payload.get("group_id")
            store[str(item["id"])] = item
            handler.send_response(201)
            raw = json.dumps({"data": item}).encode()
            handler.send_header("Content-Type", "application/json")
            handler.send_header("X-Request-Id", "req_" + secrets.token_hex(6))
            handler.send_header("Content-Length", str(len(raw)))
            handler.end_headers()
            handler.wfile.write(raw)
        else:
            handler._json(405, {"error": "method_not_allowed"})
        return True
    item = store.get(ident)
    if item is None:
        handler._json(404, {"error": "not_found", "id": ident})
        return True
    if method == "GET":
        handler._json(200, {"data": item})
    elif method in ("PATCH", "PUT"):
        item.update({k: v for k, v in payload.items() if k in ("name", "group_id")})
        handler._json(200, {"data": item})
    elif method == "DELETE":
        store.pop(ident, None)
        handler._json(200, {"data": {"id": item["id"], "deleted": True}})
    else:
        handler._json(405, {"error": "method_not_allowed"})
    return True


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
        if _org_route(self, "GET"):
            return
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
        if self.path == "/openapi.json":
            return self._json(200, OPENAPI)
        url = urlsplit(self.path)
        m = re.fullmatch(r"/v1/orders/(\d+)", url.path)
        if m:
            order = next((o for o in ORDERS if o["id"] == int(m.group(1))), None)
            return self._json(200, order) if order else self._json(404, {"error": "not_found"})
        if url.path == "/v1/health":
            return self._json(200, {"status": "ok", "version": "1.2.0", "uptime_s": int(time.time()) % 100000})
        if url.path == "/v1/products":
            if self.headers.get("X-API-Key") != "demo-key":
                return self._json(401, {"error": "invalid_api_key"})
            try:
                limit = max(1, min(50, int(parse_qs(url.query).get("limit", ["5"])[0])))
            except ValueError:
                limit = 5
            return self._json(200, {"items": PRODUCTS[:limit]})
        if url.path == "/v1/account":
            if self.headers.get("Authorization") != "Bearer demo-token":
                return self._json(401, {"error": "invalid_token"})
            return self._json(200, {"id": 7, "email": "owner@sample-shop.test", "plan": "pro"})
        if self.path.startswith("/v1/orders"):
            return self._json(200, {"data": [{"id": 1, "total": 1299.0, "status": "paid"}, {"id": 2, "total": 349.5, "status": "pending"}], "count": 2})
        if self.path.startswith("/health"):
            return self._json(200, {"status": "ok"})
        return self._json(404, {"error": "not_found"})

    def do_PATCH(self):  # noqa: N802
        if not _org_route(self, "PATCH"):
            self._json(404, {"error": "not_found"})

    def do_PUT(self):  # noqa: N802
        if not _org_route(self, "PUT"):
            self._json(404, {"error": "not_found"})

    def do_DELETE(self):  # noqa: N802
        if not _org_route(self, "DELETE"):
            self._json(404, {"error": "not_found"})

    def do_POST(self):  # noqa: N802
        if _org_route(self, "POST"):
            return
        if self.path.startswith("/v1/orders"):
            length = int(self.headers.get("Content-Length") or 0)
            try:
                payload = json.loads(self.rfile.read(length) or b"{}")
            except ValueError:
                payload = {}
            if STATE["mode"] == "fail":
                return self._json(500, {"error": "internal_error"})
            return self._json(201, {"id": 3, "total": payload.get("total", 0), "status": "pending", "customer": payload.get("customer", "")})
        if self.path.startswith("/__mode/"):
            mode = self.path.rsplit("/", 1)[1]
            if mode in ("ok", "fail", "slow", "changed", "down"):
                STATE["mode"] = mode
                return self._json(200, {"mode": mode})
        return self._json(404, {"error": "not_found"})


if __name__ == "__main__":
    print(f"Sample API on http://127.0.0.1:{PORT}  (control panel at /)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
