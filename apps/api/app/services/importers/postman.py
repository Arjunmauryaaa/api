"""Postman Collection v2.0 / v2.1, with optional environment file."""
from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import quote, urlencode

from app.services.importers.base import (
    VAR_RE,
    AuthScheme,
    EndpointCandidate,
    ParseResult,
    origin_of,
    slug,
    split_headers,
    substitute,
)
from app.services.importers.chaining import infer_from_url, postman_events

_DYNAMIC = re.compile(r"\{\{\s*\$([A-Za-z]+)\s*\}\}")


def _auth_params(auth: dict[str, Any], kind: str) -> dict[str, str]:
    """Postman v2.1 stores [{key, value}], v2.0 stores {key: value}."""
    raw = auth.get(kind)
    out: dict[str, str] = {}
    if isinstance(raw, list):
        for p in raw:
            if isinstance(p, dict) and "key" in p:
                out[str(p["key"])] = "" if p.get("value") is None else str(p.get("value"))
    elif isinstance(raw, dict):
        out = {str(k): "" if v is None else str(v) for k, v in raw.items()}
    return out


def _url_of(url: Any) -> tuple[str, list[dict[str, str]]]:
    if isinstance(url, str):
        return url.strip(), []
    if not isinstance(url, dict):
        return "", []
    query = [
        {"name": str(q.get("key") or ""), "value": "" if q.get("value") is None else str(q.get("value"))}
        for q in url.get("query") or []
        if isinstance(q, dict) and q.get("key") and not q.get("disabled")
    ]
    raw = url.get("raw")
    if isinstance(raw, str) and raw.strip():
        base = raw.split("?", 1)[0].strip()
        return base, query
    host = url.get("host") or []
    host = ".".join(host) if isinstance(host, list) else str(host)
    path = url.get("path") or []
    path = "/".join(str(p) for p in path) if isinstance(path, list) else str(path)
    protocol = url.get("protocol")
    built = (f"{protocol}://" if protocol else "") + host + ("/" + path if path else "")
    return built, query


def _postman_path_vars(url: str, url_obj: Any) -> str:
    """`/orders/:id` style path variables -> values or {{id}}."""
    values = {}
    if isinstance(url_obj, dict):
        for v in url_obj.get("variable") or []:
            if isinstance(v, dict) and v.get("key"):
                values[str(v["key"])] = v.get("value")

    def rep(m: re.Match) -> str:
        name = m.group(1)
        val = values.get(name)
        return str(val) if val not in (None, "") else "{{" + name + "}}"

    return re.sub(r"(?<=/):([A-Za-z_][A-Za-z0-9_]*)", rep, url)


def _scheme(auth: dict[str, Any] | None, sid: str, source: str) -> tuple[AuthScheme, dict[str, str]] | None:
    if not isinstance(auth, dict):
        return None
    t = (auth.get("type") or "").lower()
    if t == "bearer":
        p = _auth_params(auth, "bearer")
        return AuthScheme(id=f"postman:{sid}", type="bearer", source=source), {"token": p.get("token", "")}
    if t == "basic":
        p = _auth_params(auth, "basic")
        return AuthScheme(id=f"postman:{sid}", type="basic", source=source), {
            "username": p.get("username", ""),
            "password": p.get("password", ""),
        }
    if t == "apikey":
        p = _auth_params(auth, "apikey")
        if (p.get("in") or "header").lower() != "header":
            return None
        header = p.get("key") or "X-API-Key"
        return AuthScheme(id=f"postman:{sid}", type="api_key", header_name=header, source=source), {
            "header_name": header,
            "api_key": p.get("value", ""),
        }
    if t in ("oauth2", "jwt"):
        p = _auth_params(auth, t)
        return AuthScheme(id=f"postman:{sid}", type="bearer", label="Access token (OAuth 2)", source=source), {
            "token": p.get("accessToken") or p.get("token") or ""
        }
    return None


def _body(req: dict[str, Any], cand: EndpointCandidate) -> None:
    body = req.get("body")
    if not isinstance(body, dict) or body.get("disabled"):
        return
    mode = body.get("mode")
    if mode == "raw":
        raw = body.get("raw") or ""
        if not raw:
            return
        cand.body = str(raw)[:100_000]
        lang = ((body.get("options") or {}).get("raw") or {}).get("language", "")
        if not cand.content_type:
            stripped = cand.body.lstrip()
            if lang == "json" or stripped.startswith(("{", "[")):
                cand.content_type = "application/json"
            elif lang == "xml":
                cand.content_type = "application/xml"
            else:
                cand.content_type = "text/plain"
    elif mode in ("urlencoded", "formdata"):
        pairs = []
        skipped_files = False
        for p in body.get(mode) or []:
            if not isinstance(p, dict) or p.get("disabled") or not p.get("key"):
                continue
            if p.get("type") == "file":
                skipped_files = True
                continue
            pairs.append((str(p["key"]), "" if p.get("value") is None else str(p.get("value"))))
        if pairs:
            cand.body = urlencode(pairs, quote_via=quote, safe="{}")
            cand.content_type = "application/x-www-form-urlencoded"
        if mode == "formdata":
            cand.warnings.append("Form fields are sent as a simple form" + (" (file uploads were skipped)." if skipped_files else "."))
    elif mode == "graphql":
        g = body.get("graphql") or {}
        payload: dict[str, Any] = {"query": g.get("query", "")}
        if g.get("variables"):
            try:
                payload["variables"] = json.loads(g["variables"]) if isinstance(g["variables"], str) else g["variables"]
            except ValueError:
                pass
        cand.body = json.dumps(payload)
        cand.content_type = "application/json"


def _dynamic_vars(text: str | None, cand: EndpointCandidate) -> str | None:
    if not text or "{{$" not in text.replace(" ", ""):
        return text
    import time
    import uuid

    def rep(m: re.Match) -> str:
        n = m.group(1).lower()
        cand.warnings.append(f"Used a random value ({{{{${m.group(1)}}}}}); a fixed example value is used instead.")
        if n in ("guid", "randomuuid"):
            return str(uuid.uuid4())
        if n == "timestamp":
            return str(int(time.time()))
        if n.startswith("randomint"):
            return "42"
        return "example"

    return _DYNAMIC.sub(rep, text)


def parse(doc: dict[str, Any], environment: dict[str, Any] | None = None) -> ParseResult:
    info = doc.get("info") or {}
    result = ParseResult(format="postman", title=str(info.get("name") or "Postman collection")[:200])
    for v in doc.get("variable") or []:
        if isinstance(v, dict) and v.get("key") and not v.get("disabled"):
            result.add_var(str(v["key"]), _val(v), secret=True if v.get("type") == "secret" else None, source="collection")
    if environment:
        env_name = environment.get("name") or "environment"
        for v in environment.get("values") or []:
            if isinstance(v, dict) and v.get("key") and v.get("enabled", True) is not False:
                result.add_var(str(v["key"]), _val(v), secret=True if v.get("type") == "secret" else None,
                               source=f"environment “{env_name}”")
    values = {k: v["value"] for k, v in result.variables.items() if v.get("value")}

    def walk(items: list[Any], folder: list[str], inherited: tuple[dict | None, str, str], outer_rules: list[dict[str, Any]]) -> None:
        for it in items or []:
            if not isinstance(it, dict):
                continue
            auth = it.get("auth")
            if isinstance(it.get("item"), list):  # folder
                name = str(it.get("name") or "Folder")
                path = folder + [name]
                f_tests, f_pre = postman_events(it.get("event"))
                _pre_literals(f_pre, result, f"folder “{name}”")
                walk(it["item"], path, _resolve_inherit(auth, inherited, f"folder:{'/'.join(path)}", f"folder “{' / '.join(path)}”"),
                     outer_rules + [{**r, "scope": "folder"} for r in f_tests])
                continue
            req = it.get("request")
            if req is None:
                result.skipped += 1
                continue
            if isinstance(req, str):
                req = {"url": req, "method": "GET"}
            name = str(it.get("name") or "")
            url, query = _url_of(req.get("url"))
            url = _postman_path_vars(url, req.get("url"))
            method = str(req.get("method") or "GET").upper()
            cand = EndpointCandidate(key=slug(f"{'-'.join(folder)}-{name}" if folder else name), name=name, method=method,
                                     url_template="", folder=list(folder), description=_desc(req.get("description")))
            url = _dynamic_vars(url, cand) or ""
            if url and not re.match(r"^(https?://|\{\{)", url, re.I):
                url = "https://" + url
            cand.url_template = url
            cand.query = [{"name": q["name"], "value": _dynamic_vars(q["value"], cand) or ""} for q in query]
            headers = [
                (str(h.get("key") or ""), "" if h.get("value") is None else str(h.get("value")))
                for h in (req.get("header") or [])
                if isinstance(h, dict) and not h.get("disabled")
            ]
            _body(req, cand)
            cand.body = _dynamic_vars(cand.body, cand)
            # auth: request-level overrides inherited; "inherit"/missing means inherit; "noauth" means none
            eff = _resolve_inherit(req.get("auth"), inherited, f"request:{cand.key}", "this request")
            found = _scheme(eff[0], eff[1], eff[2]) if eff[0] else None
            if found:
                scheme, secret = found
                for tmpl in secret.values():
                    for var in re.findall(r"\{\{\s*([^{}\s]+?)\s*\}\}", tmpl or ""):
                        result.add_var(var, None, secret=True, source="sign-in")
                        result.variables[var]["auth_only"] = True
                filled = {k: substitute(v, values) or "" for k, v in secret.items()}
                has = any(filled.get(k) and "{{" not in filled[k] for k in ("token", "api_key", "password"))
                sid = result.add_scheme(scheme, secret if has else None)
                if not has and any(VAR_RE.search(v or "") for v in secret.values()):
                    result.secrets.setdefault("auth_templates", {})[sid] = secret
                cand.auth_scheme_id, cand.auth_type, cand.auth_source = sid, scheme.type, scheme.source
            elif eff[0] and (eff[0].get("type") or "").lower() not in ("noauth", ""):
                cand.warnings.append(f"Uses a sign-in method ({eff[0].get('type')}) Pulseboard can't send automatically.")
            split_headers(headers, result, cand, "request header", cand.key)
            # chaining: test scripts that set variables from the response
            r_tests, r_pre = postman_events(it.get("event"))
            _pre_literals(r_pre, result, f"“{name}” pre-request script")
            cand.produces = [{**r, "scope": "request"} for r in r_tests if r.get("source") != "literal"] + [
                r for r in outer_rules if r.get("source") != "literal" and r["var"] not in {x["var"] for x in r_tests}
            ]
            if found:
                cand.auth_templates = [t for t in found[1].values() if isinstance(t, str) and VAR_RE.fullmatch(t.strip())]
            # saved examples
            for ex in it.get("response") or []:
                if not isinstance(ex, dict):
                    continue
                orig = ex.get("originalRequest")
                if isinstance(orig, dict):
                    ex_url, _q = _url_of(orig.get("url"))
                    ex_url = _postman_path_vars(ex_url, orig.get("url"))
                    for k, v in infer_from_url(url, ex_url).items():
                        cand.inferred.setdefault(k, v)
                code = ex.get("code")
                if isinstance(code, int) and 200 <= code < 300 and not cand.example_response:
                    cand.expected_status = code
                    if ex.get("body"):
                        cand.example_response = str(ex["body"])[:8000]
            res_url = substitute(cand.url_template, values) or ""
            origin = origin_of(res_url)
            if origin:
                cand.base_url = origin
                result.add_base(origin)
            result.candidates.append(cand)

    root_auth = doc.get("auth")
    c_tests, c_pre = postman_events(doc.get("event"))
    _pre_literals(c_pre, result, "collection pre-request script")
    walk(doc.get("item") or [], [], _resolve_inherit(root_auth, (None, "", ""), "collection", "the whole collection"),
         [{**r, "scope": "collection"} for r in c_tests])
    return result


def _val(v: dict[str, Any]) -> Any:
    for k in ("value", "currentValue", "current", "initialValue", "initial"):
        if v.get(k) not in (None, ""):
            return v.get(k)
    return v.get("value")


def _pre_literals(rules: list[dict[str, Any]], result: ParseResult, where: str) -> None:
    for r in rules:
        if r.get("source") == "literal" and r.get("value"):
            result.add_var(r["var"], r["value"], source=where)


def _resolve_inherit(auth: Any, inherited: tuple[dict | None, str, str], sid: str, source: str) -> tuple[dict | None, str, str]:
    if not isinstance(auth, dict) or not auth.get("type") or auth.get("type") == "inherit":
        return inherited
    if auth.get("type") == "noauth":
        return (None, sid, source)
    return (auth, sid, source)


def _desc(d: Any) -> str | None:
    if isinstance(d, dict):
        d = d.get("content")
    return str(d)[:500] if d else None
