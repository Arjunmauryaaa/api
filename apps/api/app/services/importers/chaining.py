"""Request chaining: which request produces which variable, and in what order to run them.

Postman collections set variables at runtime from test scripts, e.g.

    var jsonData = pm.response.json();
    pm.environment.set("group_id", jsonData.data.id);

We never execute scripts. We read the common patterns with a small parser and turn each setter
into an extraction rule: ``{"var": "group_id", "source": "body", "path": "data.id"}`` (or
``"source": "header", "header": "X-Request-Id"``). Paths use the same syntax as assertions
(``data.items[0].id``).
"""
from __future__ import annotations

import base64
import re
from typing import Any
from urllib.parse import unquote, urlsplit

from app.services.importers.base import VAR_RE

_SETTER = re.compile(
    r"(?:pm\.(?:environment|collectionVariables|globals|variables|iterationData)\.set"
    r"|postman\.set(?:Environment|Global)Variable)\s*\(",
)
_ALIAS = re.compile(r"(?:\b(?:var|let|const)\s+)?\b([A-Za-z_$][\w$]*)\s*=(?!=)\s*([^;\n]+)")
_RESP_JSON = re.compile(r"^(?:pm\.response\.json\(\s*\)|JSON\.parse\(\s*(?:responseBody|pm\.response\.text\(\s*\))\s*\))")
_HEADER = re.compile(
    r"""^(?:pm\.response\.headers\.get\(\s*|postman\.getResponseHeader\(\s*|responseHeaders\[\s*)(['"])([^'"]+)\1\s*[\)\]]"""
)
_STRING = re.compile(r"""^(['"`])(.*)\1$""", re.S)
_ACCESS = re.compile(r"""\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*(\d+)\s*\]|\[\s*(['"])([^'"]+)\3\s*\])""")
TOKEN_NAME = re.compile(r"(?i)(token|jwt|bearer|session|auth|access|refresh|sid$|cookie)")
LOGIN_NAME = re.compile(r"(?i)(log[\s_-]?in|sign[\s_-]?in|auth|token|session|oauth)")
SAFE_METHODS = ("GET", "HEAD", "OPTIONS")


def _args(text: str, start: int) -> tuple[list[str], int]:
    """Split a call's arguments starting right after '(' -> (args, end index). Handles nesting and strings."""
    depth, i, cur, args, quote = 0, start, [], [], ""
    while i < len(text):
        ch = text[i]
        if quote:
            cur.append(ch)
            if ch == "\\" and i + 1 < len(text):
                cur.append(text[i + 1])
                i += 2
                continue
            if ch == quote:
                quote = ""
        elif ch in "'\"`":
            quote = ch
            cur.append(ch)
        elif ch in "([{":
            depth += 1
            cur.append(ch)
        elif ch in ")]}":
            if depth == 0:
                args.append("".join(cur).strip())
                return args, i
            depth -= 1
            cur.append(ch)
        elif ch == "," and depth == 0:
            args.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
        i += 1
    return args, i


def _accessors(rest: str) -> str | None:
    """'.data.items[0]["id"]' -> 'data.items[0].id' (None when it isn't a plain property chain)."""
    out: list[str] = []
    pos = 0
    rest = rest.strip()
    while pos < len(rest):
        m = _ACCESS.match(rest, pos)
        if not m:
            return None
        if m.group(1):
            out.append(m.group(1))
        elif m.group(2):
            if not out:
                out.append(f"[{m.group(2)}]")
            else:
                out[-1] += f"[{m.group(2)}]"
        else:
            out.append(m.group(4))
        pos = m.end()
    return ".".join(out)


def _join(base: str, rest: str) -> str:
    if not base:
        return rest
    if not rest:
        return base
    return base + rest if rest.startswith("[") else f"{base}.{rest}"


def _resolve(expr: str, aliases: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    """A JS value expression -> {"source": "body", "path"} | {"source": "header", "header"} | {"source": "literal", "value"}."""
    e = expr.strip().rstrip(";").strip()
    e = re.sub(r"^(?:String|Number|parseInt|parseFloat)\((.*)\)$", r"\1", e).strip()
    e = re.sub(r"\.toString\(\s*\)$", "", e)
    m = _STRING.match(e)
    if m and "${" not in m.group(2):
        return {"source": "literal", "value": m.group(2)}
    m = _HEADER.match(e)
    if m:
        return {"source": "header", "header": m.group(2)}
    m = _RESP_JSON.match(e)
    if m:
        path = _accessors(e[m.end():])
        return None if path is None else {"source": "body", "path": path}
    m = re.match(r"^([A-Za-z_$][\w$]*)", e)
    if m and m.group(1) in aliases:
        base = aliases[m.group(1)]
        path = _accessors(e[m.end():])
        if path is None:
            return None
        if base["source"] == "body":
            return {"source": "body", "path": _join(base["path"], path)}
        if not path:
            return dict(base)
    return None


def parse_script(script: Any) -> list[dict[str, Any]]:
    """Postman `exec` (list of lines or a string) -> extraction rules, in order of appearance."""
    if isinstance(script, list):
        text = "\n".join(str(x) for x in script)
    else:
        text = str(script or "")
    if not text.strip():
        return []
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    text = re.sub(r"(^|[^:])//[^\n]*", r"\1", text)
    aliases: dict[str, dict[str, Any]] = {}
    events: list[tuple[int, str, Any]] = []
    for m in _ALIAS.finditer(text):
        events.append((m.start(), "alias", m))
    for m in _SETTER.finditer(text):
        events.append((m.start(), "set", m))
    events.sort(key=lambda x: x[0])
    rules: list[dict[str, Any]] = []
    for _, kind, m in events:
        if kind == "alias":
            r = _resolve(m.group(2), aliases)
            if r and r["source"] in ("body", "header"):
                aliases[m.group(1)] = r
            continue
        args, _end = _args(text, m.end())
        if len(args) < 2:
            continue
        nm = _STRING.match(args[0].strip())
        if not nm:
            continue
        var = nm.group(2).strip()
        r = _resolve(args[1], aliases)
        if var and r:
            rules = [x for x in rules if x["var"] != var]
            rules.append({"var": var, **r})
    return rules


def postman_events(events: Any) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """-> (test-script rules, pre-request rules)."""
    tests: list[dict[str, Any]] = []
    pre: list[dict[str, Any]] = []
    for ev in events or []:
        if not isinstance(ev, dict) or ev.get("disabled"):
            continue
        exec_ = (ev.get("script") or {}).get("exec") if isinstance(ev.get("script"), dict) else None
        rules = parse_script(exec_)
        if ev.get("listen") == "test":
            tests.extend(rules)
        elif ev.get("listen") == "prerequest":
            pre.extend(rules)
    return tests, pre


# ---------------------------------------------------------------- Insomnia response tags
_INSOMNIA_RESP = re.compile(r"\{%\s*response\s+'(body|header)'\s*,\s*'([^']+)'\s*,\s*'([^']*)'[^%]*%\}")


def insomnia_response_tags(text: str | None) -> list[tuple[str, str, str, str]]:
    """-> [(whole tag, source body|header, request id, path or header name)]."""
    out = []
    for m in _INSOMNIA_RESP.finditer(text or ""):
        arg = m.group(3)
        if arg.startswith("b64::"):
            try:
                arg = base64.b64decode(arg.split("::")[1] + "==").decode("utf-8", "replace")
            except ValueError:
                continue
        out.append((m.group(0), m.group(1), m.group(2), jsonpath_to_path(arg) if m.group(1) == "body" else arg))
    return out


def jsonpath_to_path(jp: str) -> str:
    """'$.data.items[0].id' -> 'data.items[0].id'."""
    jp = jp.strip()
    if jp.startswith("$"):
        jp = jp[1:]
    jp = jp.lstrip(".")
    jp = re.sub(r"\[\s*['\"]([^'\"]+)['\"]\s*\]", r".\1", jp)
    return jp.lstrip(".")


# ---------------------------------------------------------------- inference
def infer_from_url(template: str, example_url: str) -> dict[str, str]:
    """'{{baseUrl}}/groups/{{group_id}}' vs 'https://x/groups/42' -> {'group_id': '42'} (path segments only)."""
    try:
        t_path = template.split("?", 1)[0]
        if t_path.startswith("{{"):
            t_path = re.sub(r"^\{\{[^}]+\}\}", "", t_path)
        else:
            t_path = urlsplit(t_path).path
        e_path = urlsplit(example_url).path if "://" in example_url else re.sub(r"^\{\{[^}]+\}\}", "", example_url.split("?", 1)[0])
    except ValueError:
        return {}
    t_parts = [p for p in t_path.split("/") if p]
    e_parts = [p for p in e_path.split("/") if p]
    if len(t_parts) != len(e_parts):
        return {}
    out: dict[str, str] = {}
    for t, e in zip(t_parts, e_parts):
        m = VAR_RE.fullmatch(t)
        if m:
            if VAR_RE.search(e) or not e:
                continue
            out[m.group(1)] = unquote(e)
        elif t != e:
            return {}
    return out


def extract_value(rule: dict[str, Any], body_json: Any, headers: dict[str, str]) -> str | None:
    from app.services.response_validator import _MISSING, get_path

    if rule.get("source") == "header":
        want = (rule.get("header") or "").lower()
        for k, v in (headers or {}).items():
            if k.lower() == want:
                return str(v)
        return None
    if rule.get("source") == "literal":
        return str(rule.get("value") or "")
    if body_json is None:
        return None
    v = get_path(body_json, rule.get("path") or "") if rule.get("path") else body_json
    if v is _MISSING or v is None or isinstance(v, (dict, list)):
        return None
    if isinstance(v, bool):
        return "true" if v else "false"
    return str(v)


def is_token_var(name: str) -> bool:
    return bool(TOKEN_NAME.search(name or ""))


def is_login_like(cand: dict[str, Any]) -> bool:
    return bool(LOGIN_NAME.search(cand.get("name") or "") or LOGIN_NAME.search(urlsplit_path(cand.get("url_template") or "")))


def urlsplit_path(url: str) -> str:
    return re.sub(r"^\{\{[^}]+\}\}", "", url.split("?", 1)[0])


# ---------------------------------------------------------------- dependency graph
def cand_vars(c: dict[str, Any]) -> list[str]:
    out: list[str] = []
    texts = [c.get("url_template"), *(q.get("value") for q in c.get("query") or []), *(h.get("value") for h in c.get("headers") or []), c.get("body")]
    texts += c.get("auth_templates") or []
    for t in texts:
        for m in VAR_RE.finditer(t or ""):
            if m.group(1) not in out:
                out.append(m.group(1))
    return out


def producers_index(cands: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """var -> [{key, name, method, source, path|header}] in collection order (request-level rules first)."""
    idx: dict[str, list[dict[str, Any]]] = {}
    for c in cands:
        for r in c.get("produces") or []:
            if r.get("source") == "literal":
                continue
            idx.setdefault(r["var"], []).append({"key": c["key"], "name": c["name"], "method": c["method"], **r})
    for v, lst in idx.items():
        lst.sort(key=lambda p: 0 if p.get("scope", "request") == "request" else 1)
    return idx


def producer_for(var: str, consumer_key: str | None, cands: list[dict[str, Any]], idx: dict[str, list[dict[str, Any]]]) -> dict[str, Any] | None:
    """The best producer of `var` for a consumer: prefer request-level rules, then the nearest one before the consumer."""
    lst = [p for p in idx.get(var, []) if p["key"] != consumer_key]
    if not lst:
        return None
    order = {c["key"]: i for i, c in enumerate(cands)}
    pos = order.get(consumer_key, len(cands)) if consumer_key else len(cands)
    req_level = [p for p in lst if p.get("scope", "request") == "request"] or lst
    before = [p for p in req_level if order.get(p["key"], 0) < pos]
    if before:
        return before[-1]
    return req_level[0]


def run_order(selected: list[str], cands: list[dict[str, Any]], known: set[str]) -> tuple[list[str], dict[str, list[tuple[str, str]]]]:
    """Topologically order the selected requests (plus any producers they need).

    -> (ordered keys, deps: key -> [(var, producer key)]). Ties keep collection order. Cycles fall
    back to collection order.
    """
    by = {c["key"]: c for c in cands}
    order_idx = {c["key"]: i for i, c in enumerate(cands)}
    idx = producers_index(cands)
    include = [k for k in selected if k in by]
    deps: dict[str, list[tuple[str, str]]] = {}
    queue = list(include)
    seen = set(include)
    while queue:
        k = queue.pop(0)
        for v in cand_vars(by[k]):
            if v in known:
                continue
            p = producer_for(v, k, cands, idx)
            if not p:
                continue
            deps.setdefault(k, []).append((v, p["key"]))
            if p["key"] not in seen:
                seen.add(p["key"])
                include.append(p["key"])
                queue.append(p["key"])
    # Kahn's algorithm, stable by collection order
    remaining = set(include)
    out: list[str] = []
    while remaining:
        ready = sorted((k for k in remaining if all(pk not in remaining or pk == k for _, pk in deps.get(k, []))), key=lambda k: order_idx[k])
        if not ready:  # cycle: take the earliest
            ready = [min(remaining, key=lambda k: order_idx[k])]
        k = ready[0]
        out.append(k)
        remaining.discard(k)
    return out, deps
