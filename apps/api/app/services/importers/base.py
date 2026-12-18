"""Shared shapes and helpers for API importers.

Every parser turns its input into a list of `EndpointCandidate`s plus the auth schemes and
variables it found. Secret values (tokens, passwords, API keys, secret-looking variables) never
stay on a candidate: they are moved into `ParseResult.secrets`, which the caller encrypts.
"""
from __future__ import annotations

import base64
import hashlib
import re
from dataclasses import asdict, dataclass, field
from typing import Any
from urllib.parse import urlsplit

from app.core.security import mask_secret

MAX_BYTES = 5 * 1024 * 1024
MAX_ENDPOINTS = 500
METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD")


class ImportFailed(Exception):
    """A friendly, user-facing parse error."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------- secret detection
_SECRET_NAME = re.compile(
    r"(?i)(authorization|api[-_ ]?key|apikey|access[-_]?key|token|secret|passw(or)?d|\bpwd\b|cookie|session|signature|"
    r"private[-_]?key|credential|client[-_]?secret|bearer)"
)
_NOT_SECRET_NAME = re.compile(r"(?i)(idempotency|token[-_]?type|token[-_]?url|auth[-_]?url|_url$|url$|expires)")
_JWT = re.compile(r"^eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$")
_OPAQUE = re.compile(r"^(sk|pk|rk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}$")
SECRET_HEADERS = re.compile(r"(?i)^(authorization|proxy-authorization)$")
COOKIE_HEADERS = re.compile(r"(?i)^(cookie|set-cookie)$")
DROP_HEADERS = re.compile(
    r"(?i)^(host|content-length|transfer-encoding|connection|upgrade|te|trailer|accept-encoding|user-agent|referer|origin|"
    r"sec-.*|pragma|cache-control|accept-language|dnt|priority|if-none-match|if-modified-since|:.*)$"
)


def is_secret_name(name: str) -> bool:
    return bool(name) and bool(_SECRET_NAME.search(name)) and not _NOT_SECRET_NAME.search(name)


def looks_secret_value(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    v = value.strip()
    if v.lower().startswith(("bearer ", "basic ")):
        return True
    return bool(_JWT.match(v) or _OPAQUE.match(v))


def mask(value: str) -> str:
    return mask_secret(value or "")


# ---------------------------------------------------------------- variables
VAR_RE = re.compile(r"\{\{\s*([^{}\s]+?)\s*\}\}")
PATH_PARAM_RE = re.compile(r"\{([A-Za-z_][A-Za-z0-9_.-]*)\}")


def find_vars(*texts: str | None) -> list[str]:
    out: list[str] = []
    for t in texts:
        if not t:
            continue
        for m in VAR_RE.finditer(t):
            if m.group(1) not in out:
                out.append(m.group(1))
    return out


def substitute(text: str | None, values: dict[str, str], depth: int = 0) -> str | None:
    """Replace {{name}} with known values (nested up to 5 levels). Unknown names stay as-is."""
    if text is None:
        return None
    if depth > 5:
        return text

    def rep(m: re.Match) -> str:
        name = m.group(1)
        if name in values and values[name] is not None and values[name] != "":
            return str(values[name])
        return m.group(0)

    out = VAR_RE.sub(rep, text)
    if out != text and VAR_RE.search(out):
        return substitute(out, values, depth + 1)
    return out


def slug(text: str, n: int = 48) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s[:n] or "endpoint"


def short_hash(*parts: Any) -> str:
    return hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:8]


# ---------------------------------------------------------------- shapes
@dataclass
class AuthScheme:
    id: str
    type: str  # bearer | basic | api_key
    header_name: str | None = None
    label: str = ""
    source: str = ""  # where it was declared, in plain words
    value_found: bool = False

    def public(self, applies_to: list[str]) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "header_name": self.header_name,
            "label": self.label or default_auth_label(self.type, self.header_name),
            "source": self.source,
            "value_found": self.value_found,
            "applies_to": applies_to,
            "count": len(applies_to),
        }


def default_auth_label(t: str, header: str | None) -> str:
    if t == "bearer":
        return "Access token (Bearer)"
    if t == "basic":
        return "Username and password"
    return f"API key in the {header or 'X-API-Key'} header"


@dataclass
class EndpointCandidate:
    key: str
    name: str
    method: str
    url_template: str
    folder: list[str] = field(default_factory=list)
    resolved_url: str = ""
    base_url: str | None = None
    headers: list[dict[str, str]] = field(default_factory=list)
    query: list[dict[str, str]] = field(default_factory=list)
    body: str | None = None
    content_type: str | None = None
    auth_scheme_id: str | None = None
    auth_type: str = "none"
    auth_source: str | None = None
    expected_status: int = 200
    max_latency_ms: int | None = None
    response_schema: dict[str, Any] | None = None
    example_response: str | None = None
    description: str | None = None
    warnings: list[str] = field(default_factory=list)
    # request chaining: variables this request sets from its response ({var, source, path|header, scope})
    produces: list[dict[str, Any]] = field(default_factory=list)
    # pure {{var}} templates used by the sign-in (never literal secrets)
    auth_templates: list[str] = field(default_factory=list)
    # values inferred from saved examples: {var: value}
    inferred: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class ParseResult:
    format: str
    title: str
    candidates: list[EndpointCandidate] = field(default_factory=list)
    auth_schemes: dict[str, AuthScheme] = field(default_factory=dict)
    # name -> {"value": str|None, "secret": bool, "source": str}
    variables: dict[str, dict[str, Any]] = field(default_factory=dict)
    base_urls: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    # encrypted later: {"auth": {scheme_id: {...}}}
    secrets: dict[str, Any] = field(default_factory=lambda: {"auth": {}})
    skipped: int = 0

    # ---- helpers used by parsers
    def add_var(self, name: str, value: Any = None, *, secret: bool | None = None, source: str = "") -> None:
        if not name:
            return
        v = None if value is None else str(value)
        sec = secret if secret is not None else (is_secret_name(name) or looks_secret_value(v))
        cur = self.variables.get(name)
        if cur is None:
            self.variables[name] = {"value": v, "secret": sec, "source": source}
        else:
            if v not in (None, ""):
                cur["value"] = v
            cur["secret"] = cur["secret"] or sec

    def add_scheme(self, scheme: AuthScheme, secret: dict[str, str] | None) -> str:
        existing = self.auth_schemes.get(scheme.id)
        if existing is None:
            self.auth_schemes[scheme.id] = scheme
        if secret and any(v for v in secret.values()):
            self.secrets["auth"][scheme.id] = secret
            self.auth_schemes[scheme.id].value_found = True
        return scheme.id

    def add_base(self, url: str | None) -> None:
        if url and url not in self.base_urls:
            self.base_urls.append(url)


def scheme_from_header(name: str, value: str, source: str, id_hint: str) -> tuple[AuthScheme, dict[str, str]] | None:
    """Turn a secret-looking header into an auth scheme + secret. Returns None for cookies."""
    if COOKIE_HEADERS.match(name):
        return None
    v = (value or "").strip()
    if SECRET_HEADERS.match(name):
        low = v.lower()
        if low.startswith("bearer "):
            return AuthScheme(id=f"bearer:{id_hint}", type="bearer", source=source), {"token": v[7:].strip()}
        if low.startswith("basic "):
            try:
                raw = base64.b64decode(v[6:].strip() + "==").decode("utf-8", "replace")
                user, _, pw = raw.partition(":")
            except ValueError:
                user, pw = "", ""
            return AuthScheme(id=f"basic:{id_hint}", type="basic", source=source), {"username": user, "password": pw}
        # Unknown Authorization scheme (e.g. "Token abc"): send verbatim as a header-style key.
        return AuthScheme(id=f"api_key:{name.lower()}:{id_hint}", type="api_key", header_name=name, source=source), {
            "header_name": name,
            "api_key": v,
        }
    return AuthScheme(id=f"api_key:{name.lower()}:{id_hint}", type="api_key", header_name=name, source=source), {
        "header_name": name,
        "api_key": v,
    }


def split_headers(
    headers: list[tuple[str, str]], result: ParseResult, cand: EndpointCandidate, source: str, id_hint: str
) -> None:
    """Keep ordinary headers on the candidate; move credentials into secrets; drop cookies and browser noise."""
    dropped_cookie = False
    for name, value in headers:
        name = (name or "").strip()
        if not name:
            continue
        if COOKIE_HEADERS.match(name):
            dropped_cookie = True
            continue
        if DROP_HEADERS.match(name):
            if name.lower() == "content-type" and value:
                cand.content_type = cand.content_type or value
            continue
        if name.lower() == "content-type":
            cand.content_type = value or cand.content_type
            continue
        if SECRET_HEADERS.match(name) or (is_secret_name(name) and name.lower() != "content-type") or looks_secret_value(value):
            if cand.auth_scheme_id is None:
                found = scheme_from_header(name, value, source, id_hint)
                if found:
                    scheme, secret = found
                    # A {{variable}} token is a template, resolved at commit time.
                    sid = result.add_scheme(scheme, secret)
                    cand.auth_scheme_id, cand.auth_type, cand.auth_source = sid, scheme.type, source
                    continue
            cand.warnings.append(f"Left out the {name} header because it looks like a password. Add it later in the monitor's settings.")
            continue
        if len(cand.headers) < 50:
            cand.headers.append({"name": name, "value": str(value or "")})
    if dropped_cookie:
        cand.warnings.append("Browser cookies were removed for safety.")


def origin_of(url: str) -> str | None:
    try:
        p = urlsplit(url)
    except ValueError:
        return None
    if p.scheme in ("http", "https") and p.netloc:
        return f"{p.scheme}://{p.netloc}"
    return None


_ID_SEG = re.compile(r"^(\d+|[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{24}|\{\{.*\}\}|\{.*\}|:.+)$", re.I)
_VERSION_SEG = re.compile(r"^(v\d+(\.\d+)?|api|rest)$", re.I)
_SPECIAL = {"health": "Health check", "healthz": "Health check", "ping": "Ping", "status": "Status check", "version": "Version",
            "me": "My account", "openapi": "API description", "swagger": "API description", "login": "Sign in", "signin": "Sign in", "logout": "Sign out", "token": "Get access token"}


def _singular(word: str) -> str:
    w = word
    if w.endswith("ies") and len(w) > 4:
        return w[:-3] + "y"
    if w.endswith(("ses", "xes", "ches", "shes")):
        return w[:-2]
    if w.endswith("s") and not w.endswith("ss") and len(w) > 3:
        return w[:-1]
    return w


def name_from_url(method: str, url: str) -> str:
    """Readable names for endpoints without one: 'GET /v1/orders' -> 'List orders', 'GET /orders/{id}' -> 'Get order'."""
    try:
        path = urlsplit(url).path or "/"
    except ValueError:
        path = url
    parts = [p for p in path.split("/") if p]
    method = (method or "GET").upper()
    if not parts:
        return "Home page" if method == "GET" else f"{method.title()} home"
    has_id = bool(_ID_SEG.match(parts[-1]))
    words = [p for p in parts if not _ID_SEG.match(p) and not _VERSION_SEG.match(p)]
    if not words:
        return f"{method} {path}"[:160]
    res = re.sub(r"[-_.]+", " ", re.sub(r"\.(json|xml|yaml|yml)$", "", words[-1], flags=re.I)).strip()
    parent = re.sub(r"[-_]+", " ", words[-2]).strip() if len(words) > 1 else ""
    low = res.lower()
    if low in _SPECIAL and not has_id:
        base = _SPECIAL[low]
        return (base if method in ("GET", "HEAD") or low in ("login", "signin", "logout", "token") else f"{method.title()} {low}")[:160]
    if parent and low in ("search", "count", "export", "summary", "stats"):
        res, low = f"{parent} {res}", f"{parent} {res}".lower()
    one = " ".join(res.split()[:-1] + [_singular(res.split()[-1])]) if res.split() else res
    if method in ("GET", "HEAD"):
        name = f"Get {one}" if has_id else f"List {res}" if low.endswith("s") else f"Get {res}"
    elif method == "POST":
        name = f"Create {_singular(one)}" if not has_id else f"Send {one}"
    elif method in ("PUT", "PATCH"):
        name = f"Update {one}"
    elif method == "DELETE":
        name = f"Delete {one}"
    else:
        name = f"{method.title()} {res}"
    return name[:160]


def mask_json_text(text: str | None, limit: int = 8000) -> str | None:
    """Mask secret-looking values inside a JSON (or form) text sample, for previews."""
    if not text:
        return text
    import json as _json

    try:
        doc = _json.loads(text)
    except ValueError:
        out = re.sub(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*", "••••••", text)
        return out[:limit]

    def walk(v: Any, key: str = "") -> Any:
        if isinstance(v, dict):
            return {k: walk(x, k) for k, x in v.items()}
        if isinstance(v, list):
            return [walk(x, key) for x in v[:50]]
        if isinstance(v, str) and (is_secret_name(key) or looks_secret_value(v)):
            return mask(v)
        return v

    return _json.dumps(walk(doc), indent=2)[:limit]


def _var_name(prefix: str, name: str) -> str:
    return f"{prefix}_{re.sub(r'[^A-Za-z0-9_]', '_', name)}"[:60]


def _lift_secrets(result: ParseResult, c: EndpointCandidate) -> None:
    """Move secret query values and secret body fields into secret variables."""
    for q in c.query:
        v = q.get("value") or ""
        if v and not VAR_RE.fullmatch(v.strip()) and (is_secret_name(q["name"]) or looks_secret_value(v)):
            var = _var_name("query", q["name"])
            result.add_var(var, v, secret=True, source=f"{q['name']} in the address")
            q["value"] = "{{" + var + "}}"
    if not c.body:
        return
    import json as _json

    try:
        doc = _json.loads(c.body)
    except ValueError:
        doc = None
    if isinstance(doc, dict):
        changed = False

        def walk(d: dict[str, Any]) -> None:
            nonlocal changed
            for k, v in list(d.items()):
                if isinstance(v, dict):
                    walk(v)
                elif isinstance(v, str) and v and not VAR_RE.fullmatch(v.strip()) and (is_secret_name(k) or looks_secret_value(v)):
                    var = _var_name("body", k)
                    result.add_var(var, v, secret=True, source=f"{k} in the request body")
                    d[k] = "{{" + var + "}}"
                    changed = True

        walk(doc)
        if changed:
            c.body = _json.dumps(doc, indent=2)
    elif "=" in c.body and "\n" not in c.body and (c.content_type or "").startswith("application/x-www-form-urlencoded"):
        from urllib.parse import parse_qsl, quote, urlencode

        pairs = []
        changed = False
        for k, v in parse_qsl(c.body, keep_blank_values=True):
            if v and not VAR_RE.fullmatch(v) and (is_secret_name(k) or looks_secret_value(v)):
                var = _var_name("body", k)
                result.add_var(var, v, secret=True, source=f"{k} in the request body")
                v = "{{" + var + "}}"
                changed = True
            pairs.append((k, v))
        if changed:
            c.body = urlencode(pairs, quote_via=quote, safe="{}")


def finalize(result: ParseResult) -> ParseResult:
    """Resolve display URLs, unique keys, limits, and sanity warnings. Called by the dispatcher."""
    if not result.candidates:
        raise ImportFailed(
            "NO_ENDPOINTS",
            "We couldn't find any API addresses in this file. Check that it's an export from Postman, Insomnia, "
            "an OpenAPI/Swagger file, a HAR file, cURL commands, a CSV, or a list of links.",
        )
    if len(result.candidates) > MAX_ENDPOINTS:
        raise ImportFailed(
            "TOO_MANY_ENDPOINTS",
            f"This file describes {len(result.candidates)} endpoints. Pulseboard imports up to {MAX_ENDPOINTS} at a time: "
            "split the file, or export one folder or tag at a time.",
        )
    for c in result.candidates:
        _lift_secrets(result, c)
        c.example_response = mask_json_text(c.example_response)
    public_values = {k: v["value"] for k, v in result.variables.items() if v.get("value") and not v.get("secret")}
    secret_masks = {k: mask(v["value"]) for k, v in result.variables.items() if v.get("value") and v.get("secret")}
    seen: set[str] = set()
    for c in result.candidates:
        c.method = (c.method or "GET").upper()
        if c.method not in METHODS:
            c.warnings.append(f"{c.method} requests can't be monitored; it will be checked with GET instead.")
            c.method = "GET"
        key = c.key or slug(f"{c.method}-{c.name}")
        base, i = key, 2
        while key in seen:
            key, i = f"{base}-{i}", i + 1
        seen.add(key)
        c.key = key
        resolved = substitute(c.url_template, public_values) or ""
        resolved = substitute(resolved, secret_masks) or resolved
        c.resolved_url = resolved
        for name in find_vars(c.url_template, *(q["value"] for q in c.query), *(h["value"] for h in c.headers), c.body):
            if name not in result.variables:
                result.add_var(name, None, source="used in a request")
        c.name = (c.name or name_from_url(c.method, resolved))[:160]
    return result
