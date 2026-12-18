"""Insomnia v4 export (JSON or YAML)."""
from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import quote, urlencode

from app.services.importers.base import VAR_RE, AuthScheme, EndpointCandidate, ParseResult, origin_of, slug, split_headers, substitute
from app.services.importers.chaining import insomnia_response_tags

_INSOMNIA_VAR = re.compile(r"\{\{\s*_\.([A-Za-z0-9_.-]+)\s*\}\}")
_TAG = re.compile(r"\{%.*?%\}")


def _norm(text: Any) -> str:
    """{{ _.base_url }} -> {{base_url}}; template tags ({% ... %}) are not supported."""
    if text is None:
        return ""
    s = _INSOMNIA_VAR.sub(lambda m: "{{" + m.group(1) + "}}", str(text))
    return s


def _flatten(data: dict[str, Any], prefix: str = "") -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in (data or {}).items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(_flatten(v, key + "."))
        else:
            out[key] = v
    return out


def _scheme(auth: Any, sid: str, source: str) -> tuple[AuthScheme, dict[str, str]] | None:
    if not isinstance(auth, dict) or auth.get("disabled"):
        return None
    t = (auth.get("type") or "").lower()
    if t == "bearer":
        return AuthScheme(id=f"insomnia:{sid}", type="bearer", source=source), {"token": _norm(auth.get("token"))}
    if t == "basic":
        return AuthScheme(id=f"insomnia:{sid}", type="basic", source=source), {
            "username": _norm(auth.get("username")),
            "password": _norm(auth.get("password")),
        }
    if t == "apikey" and (auth.get("addTo") or "header") == "header":
        h = auth.get("key") or "X-API-Key"
        return AuthScheme(id=f"insomnia:{sid}", type="api_key", header_name=h, source=source), {
            "header_name": h,
            "api_key": _norm(auth.get("value")),
        }
    return None


def parse(doc: dict[str, Any]) -> ParseResult:
    resources = [r for r in doc.get("resources") or [] if isinstance(r, dict)]
    # Response chaining tags ({% response 'body', 'req_x', '$.data.id' %}) -> {{resp_var}} + a producer rule.
    raw = json.dumps(resources)
    chained: dict[str, list[dict[str, Any]]] = {}
    for tag, source, req_id, path in insomnia_response_tags(raw):
        last = re.sub(r"[^A-Za-z0-9]+", "_", (path.split(".")[-1] if source == "body" else path)).strip("_").lower() or "value"
        var = f"{last}_from_{re.sub(r'[^A-Za-z0-9]', '', req_id)[-6:]}"
        rule = {"var": var, "source": source, "scope": "request", **({"path": path} if source == "body" else {"header": path})}
        if rule not in chained.setdefault(req_id, []):
            chained[req_id].append(rule)
        raw = raw.replace(tag, "{{" + var + "}}")
    resources = json.loads(raw)
    by_id = {r.get("_id"): r for r in resources}
    ws = next((r for r in resources if r.get("_type") == "workspace"), None)
    result = ParseResult(format="insomnia", title=str((ws or {}).get("name") or "Insomnia export")[:200])

    envs = [r for r in resources if r.get("_type") == "environment"]
    base_env = next((e for e in envs if e.get("parentId") == (ws or {}).get("_id")), envs[0] if envs else None)
    sub_envs = [e for e in envs if base_env and e.get("parentId") == base_env.get("_id")]
    for e in [base_env] + sub_envs[:1] if base_env else []:
        for k, v in _flatten(e.get("data") or {}).items():
            result.add_var(k, v, source=f"environment “{e.get('name') or 'Base'}”")
    if len(sub_envs) > 1:
        result.warnings.append(
            f"Found {len(sub_envs)} environments; using “{sub_envs[0].get('name')}”. You can change any value in the next step."
        )
    values = {k: v["value"] for k, v in result.variables.items() if v.get("value")}

    def folder_path(parent: str | None) -> tuple[list[str], tuple[Any, str, str]]:
        names: list[str] = []
        auth: tuple[Any, str, str] = (None, "", "")
        cur = by_id.get(parent)
        chain = []
        guard = 0
        while cur and cur.get("_type") == "request_group" and guard < 50:
            chain.append(cur)
            cur = by_id.get(cur.get("parentId"))
            guard += 1
        for g in reversed(chain):
            names.append(str(g.get("name") or "Folder"))
            a = g.get("authentication")
            if isinstance(a, dict) and a.get("type"):
                auth = (a, f"folder:{'/'.join(names)}", f"folder “{' / '.join(names)}”")
        return names, auth

    for r in resources:
        if r.get("_type") != "request":
            continue
        folder, inherited = folder_path(r.get("parentId"))
        name = str(r.get("name") or "")
        url = _norm(r.get("url")).strip()
        if _TAG.search(url):
            url = _TAG.sub("", url)
        cand = EndpointCandidate(key=slug(f"{'-'.join(folder)}-{name}"), name=name, method=str(r.get("method") or "GET").upper(),
                                 url_template="", folder=folder, description=(r.get("description") or None))
        if "?" in url:
            url, _, qs = url.partition("?")
            for pair in qs.split("&"):
                if pair:
                    k, _, v = pair.partition("=")
                    cand.query.append({"name": k, "value": v})
        if url and not re.match(r"^(https?://|\{\{)", url, re.I):
            url = "https://" + url
        cand.url_template = url
        for p in r.get("parameters") or []:
            if isinstance(p, dict) and p.get("name") and not p.get("disabled"):
                cand.query.append({"name": str(p["name"]), "value": _norm(p.get("value"))})
        body = r.get("body") or {}
        if isinstance(body, dict):
            if body.get("text"):
                cand.body = _norm(body["text"])[:100_000]
                cand.content_type = body.get("mimeType") or "application/json"
            elif body.get("params"):
                pairs = [(str(p.get("name")), _norm(p.get("value"))) for p in body["params"] if isinstance(p, dict) and p.get("name") and not p.get("disabled") and p.get("type") != "file"]
                if pairs:
                    cand.body = urlencode(pairs, quote_via=quote, safe="{}")
                    cand.content_type = "application/x-www-form-urlencoded"
        auth = r.get("authentication")
        eff = (auth, f"request:{cand.key}", "this request") if isinstance(auth, dict) and auth.get("type") else inherited
        found = _scheme(eff[0], eff[1], eff[2]) if eff[0] else None
        if found:
            scheme, secret = found
            filled = {k: substitute(v, values) or "" for k, v in secret.items()}
            has = any(filled.get(k) and "{{" not in filled[k] for k in ("token", "api_key", "password"))
            sid = result.add_scheme(scheme, secret if has else None)
            if not has and any(VAR_RE.search(v or "") for v in secret.values()):
                result.secrets.setdefault("auth_templates", {})[sid] = secret
            cand.auth_scheme_id, cand.auth_type, cand.auth_source = sid, scheme.type, scheme.source
            cand.auth_templates = [t for t in secret.values() if isinstance(t, str) and VAR_RE.fullmatch(t.strip())]
            for tmpl in secret.values():
                for var in re.findall(r"\{\{\s*([^{}\s]+?)\s*\}\}", tmpl or ""):
                    result.add_var(var, None, secret=True, source="sign-in")
                    result.variables[var]["auth_only"] = True
        elif eff[0] and (eff[0].get("type") or "") not in ("none", ""):
            cand.warnings.append(f"Uses a sign-in method ({eff[0].get('type')}) Pulseboard can't send automatically.")
        headers = [(str(h.get("name") or ""), _norm(h.get("value"))) for h in r.get("headers") or [] if isinstance(h, dict) and not h.get("disabled")]
        split_headers(headers, result, cand, "request header", cand.key)
        cand.produces = list(chained.get(r.get("_id"), []))
        origin = origin_of(substitute(url, values) or "")
        if origin:
            cand.base_url = origin
            result.add_base(origin)
        result.candidates.append(cand)
    return result
