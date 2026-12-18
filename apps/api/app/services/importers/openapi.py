"""OpenAPI 3.0 / 3.1 and Swagger 2.0 (JSON or YAML)."""
from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import urljoin, urlsplit

from app.services.importers.base import (
    AuthScheme,
    EndpointCandidate,
    ImportFailed,
    ParseResult,
    is_secret_name,
    slug,
)

HTTP_METHODS = ("get", "post", "put", "patch", "delete", "head")
_DROP_KEYS = {"discriminator", "xml", "externalDocs", "example", "examples", "x-examples"}
_MAX_NODES = 5000


class _Resolver:
    """Resolves local `#/...` references only. Remote refs are never fetched; cycles are cut."""

    def __init__(self, doc: dict[str, Any]):
        self.doc = doc
        self.remote_skipped = 0
        self.cycles = 0
        self.nodes = 0

    def lookup(self, ref: str) -> Any:
        if not isinstance(ref, str) or not ref.startswith("#"):
            self.remote_skipped += 1
            return None
        cur: Any = self.doc
        for raw in ref[1:].lstrip("/").split("/"):
            if raw == "":
                continue
            part = raw.replace("~1", "/").replace("~0", "~")
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
                cur = cur[int(part)]
            else:
                return None
        return cur

    def deref(self, node: Any, stack: tuple[str, ...] = ()) -> Any:
        """Shallow: follow $ref chains on this node only."""
        seen = set(stack)
        while isinstance(node, dict) and "$ref" in node:
            ref = node["$ref"]
            if ref in seen:
                self.cycles += 1
                return {}
            seen.add(ref)
            target = self.lookup(ref)
            if target is None:
                return {}
            node = target
        return node

    def inline(self, node: Any) -> Any:
        """Deep-inline local refs. A ref that points back into its own chain becomes {} (cycle guard)."""
        self.nodes = 0
        return self._inline(node)

    def _inline(self, node: Any, stack: tuple[str, ...] = (), depth: int = 0) -> Any:
        self.nodes += 1
        if self.nodes > _MAX_NODES or depth > 40:
            return {}
        if isinstance(node, dict):
            if "$ref" in node:
                ref = node["$ref"]
                if not isinstance(ref, str) or not ref.startswith("#"):
                    self.remote_skipped += 1
                    return {}
                if ref in stack:
                    self.cycles += 1
                    return {}
                target = self.lookup(ref)
                if target is None:
                    return {}
                return self._inline(target, stack + (ref,), depth + 1)
            return {k: self._inline(v, stack, depth + 1) for k, v in node.items()}
        if isinstance(node, list):
            return [self._inline(v, stack, depth + 1) for v in node]
        return node


def to_json_schema(schema: Any, v3_0: bool) -> Any:
    """OpenAPI schema object -> JSON Schema 2020-12 (drops doc-only keywords, maps `nullable`)."""
    if isinstance(schema, list):
        return [to_json_schema(s, v3_0) for s in schema]
    if not isinstance(schema, dict):
        return schema
    out: dict[str, Any] = {}
    for k, v in schema.items():
        if k in _DROP_KEYS or k.startswith("x-") or k == "nullable":
            continue
        if k == "properties" and isinstance(v, dict):
            out[k] = {pk: to_json_schema(pv, v3_0) for pk, pv in v.items()}
        elif k in ("items", "additionalProperties", "not") and isinstance(v, dict):
            out[k] = to_json_schema(v, v3_0)
        elif k in ("allOf", "anyOf", "oneOf") and isinstance(v, list):
            out[k] = [to_json_schema(s, v3_0) for s in v]
        elif k in ("readOnly", "writeOnly", "deprecated", "format", "description", "title", "default", "enum", "const",
                   "required", "type", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength",
                   "maxLength", "pattern", "minItems", "maxItems", "uniqueItems", "minProperties", "maxProperties",
                   "multipleOf"):
            out[k] = v
    if schema.get("nullable") is True and "type" in out and isinstance(out["type"], str):
        out["type"] = [out["type"], "null"]
    if isinstance(out.get("exclusiveMinimum"), bool):  # OpenAPI 3.0 boolean form
        if out.pop("exclusiveMinimum") and "minimum" in out:
            out["exclusiveMinimum"] = out.pop("minimum")
    if isinstance(out.get("exclusiveMaximum"), bool):
        if out.pop("exclusiveMaximum") and "maximum" in out:
            out["exclusiveMaximum"] = out.pop("maximum")
    if isinstance(out.get("required"), list) and not out["required"]:
        out.pop("required")
    return out


def _example_from(schema: Any, depth: int = 0) -> Any:
    if not isinstance(schema, dict) or depth > 6:
        return None
    for k in ("example", "default"):
        if k in schema:
            return schema[k]
    if isinstance(schema.get("examples"), list) and schema["examples"]:
        return schema["examples"][0]
    if isinstance(schema.get("enum"), list) and schema["enum"]:
        return schema["enum"][0]
    t = schema.get("type")
    if t == "object" or "properties" in schema:
        props = schema.get("properties") or {}
        return {k: _example_from(v, depth + 1) for k, v in list(props.items())[:30]}
    if t == "array":
        item = _example_from(schema.get("items"), depth + 1)
        return [item] if item is not None else []
    return None


def _param_value(p: dict[str, Any], res: _Resolver) -> Any:
    for k in ("example", "default"):
        if k in p:
            return p[k]
    examples = p.get("examples")
    if isinstance(examples, dict):
        for ex in examples.values():
            ex = res.deref(ex)
            if isinstance(ex, dict) and "value" in ex:
                return ex["value"]
    schema = res.deref(p.get("schema") or {})
    if isinstance(schema, dict):
        for k in ("example", "default"):
            if k in schema:
                return schema[k]
        if isinstance(schema.get("enum"), list) and schema["enum"]:
            return schema["enum"][0]
    for k in ("x-example",):
        if k in p:
            return p[k]
    return None


def _servers(doc: dict[str, Any], is_v2: bool, source_url: str | None) -> list[str]:
    out: list[str] = []
    if is_v2:
        host = doc.get("host")
        base = doc.get("basePath") or ""
        schemes = doc.get("schemes") or []
        scheme = "https" if "https" in schemes else (schemes[0] if schemes else None)
        if host:
            out.append(f"{scheme or 'https'}://{host}{base}".rstrip("/"))
        elif source_url:
            p = urlsplit(source_url)
            out.append(f"{scheme or p.scheme}://{p.netloc}{base}".rstrip("/"))
        return out
    for s in doc.get("servers") or []:
        if not isinstance(s, dict) or not isinstance(s.get("url"), str):
            continue
        url = s["url"]
        for name, var in (s.get("variables") or {}).items():
            if isinstance(var, dict) and "default" in var:
                url = url.replace("{" + name + "}", str(var["default"]))
        if not urlsplit(url).scheme:
            if source_url:
                url = urljoin(source_url, url)
            else:
                continue
        out.append(url.rstrip("/"))
    return out


def parse(doc: dict[str, Any], source_url: str | None = None) -> ParseResult:
    is_v2 = str(doc.get("swagger", "")).startswith("2")
    version = str(doc.get("openapi") or doc.get("swagger") or "")
    v3_0 = version.startswith("3.0")
    fmt = "swagger" if is_v2 else "openapi"
    info = doc.get("info") or {}
    title = str(info.get("title") or ("Swagger API" if is_v2 else "OpenAPI"))[:200]
    result = ParseResult(format=fmt, title=title)
    res = _Resolver(doc)

    servers = _servers(doc, is_v2, source_url)
    for s in servers:
        result.add_base(s)
    if servers:
        base_expr = "{{baseUrl}}"
        result.add_var("baseUrl", servers[0], secret=False, source="servers")
    else:
        base_expr = "{{baseUrl}}"
        result.add_var("baseUrl", None, secret=False, source="servers")
        result.warnings.append("The file doesn't say where the API lives. Enter the base address (for example https://api.example.com).")

    # security schemes
    sec_defs = (doc.get("securityDefinitions") if is_v2 else (doc.get("components") or {}).get("securitySchemes")) or {}
    schemes: dict[str, tuple[str, str | None, str] | None] = {}
    for name, raw in sec_defs.items():
        s = res.deref(raw)
        if not isinstance(s, dict):
            continue
        t = (s.get("type") or "").lower()
        if t == "http" and (s.get("scheme") or "").lower() == "bearer":
            schemes[name] = ("bearer", None, f"Access token (Bearer){' · ' + s['bearerFormat'] if s.get('bearerFormat') else ''}")
        elif (t == "http" and (s.get("scheme") or "").lower() == "basic") or t == "basic":
            schemes[name] = ("basic", None, "Username and password")
        elif t == "apikey":
            where = (s.get("in") or "header").lower()
            if where == "header":
                schemes[name] = ("api_key", s.get("name") or "X-API-Key", f"API key in the {s.get('name') or 'X-API-Key'} header")
            elif where == "query":
                schemes[name] = ("query", s.get("name") or "api_key", "API key in the address")
            else:
                schemes[name] = None  # cookie auth: unsupported
        elif t in ("oauth2", "openidconnect"):
            schemes[name] = ("bearer", None, "Access token (OAuth 2 / sign-in token)")
        else:
            schemes[name] = None
    global_security = doc.get("security")

    global_consumes = doc.get("consumes") or []
    paths = doc.get("paths") or {}
    if not isinstance(paths, dict):
        raise ImportFailed("INVALID_SPEC", "This API description has no list of endpoints (the 'paths' section is missing).")
    for path, item in paths.items():
        item = res.deref(item)
        if not isinstance(item, dict) or not isinstance(path, str):
            continue
        shared_params = item.get("parameters") or []
        for method in HTTP_METHODS:
            op = item.get(method)
            if not isinstance(op, dict):
                continue
            tags = op.get("tags") or []
            name = op.get("summary") or op.get("operationId") or f"{method.upper()} {path}"
            cand = EndpointCandidate(
                key=slug(op.get("operationId") or f"{method}-{path}"),
                name=str(name)[:160],
                method=method.upper(),
                url_template="",
                folder=[str(tags[0])] if tags else [],
                base_url=servers[0] if servers else None,
                description=(op.get("description") or None) and str(op.get("description"))[:500],
            )
            if op.get("deprecated"):
                cand.warnings.append("Marked as deprecated in the API description.")
            # parameters (operation-level overrides path-level by name+in)
            params: dict[tuple[str, str], dict[str, Any]] = {}
            for p in list(shared_params) + list(op.get("parameters") or []):
                p = res.deref(p)
                if isinstance(p, dict) and p.get("name"):
                    params[(p.get("in", ""), p["name"])] = p
            url_path = path
            for (where, pname), p in params.items():
                value = _param_value(p, res)
                if where == "path":
                    if value is None:
                        var = re.sub(r"[^A-Za-z0-9_]", "_", pname)
                        result.add_var(var, None, secret=False, source=f"path value for {pname}")
                        url_path = url_path.replace("{" + pname + "}", "{{" + var + "}}")
                        cand.warnings.append(f"Needs a value for “{pname}” (for example an ID that exists).")
                    else:
                        url_path = url_path.replace("{" + pname + "}", str(value))
                elif where == "query":
                    if value is not None:
                        cand.query.append({"name": pname, "value": str(value) if not isinstance(value, (dict, list)) else json.dumps(value)})
                    elif p.get("required"):
                        var = re.sub(r"[^A-Za-z0-9_]", "_", pname)
                        result.add_var(var, None, source=f"required query value {pname}")
                        cand.query.append({"name": pname, "value": "{{" + var + "}}"})
                elif where == "header" and p.get("required") and value is not None and not is_secret_name(pname):
                    cand.headers.append({"name": pname, "value": str(value)})
                elif where == "body" and is_v2:
                    schema = res.inline(p.get("schema") or {})
                    ex = _example_from(schema)
                    if ex is not None and method != "get":
                        cand.body = json.dumps(ex, indent=2)[:100_000]
                        cand.content_type = (op.get("consumes") or global_consumes or ["application/json"])[0]
            # leftover {x} with no parameter definition
            for leftover in re.findall(r"(?<!\{)\{([A-Za-z_][A-Za-z0-9_.-]*)\}(?!\})", url_path):
                var = re.sub(r"[^A-Za-z0-9_]", "_", leftover)
                result.add_var(var, None, secret=False, source=f"path value for {leftover}")
                url_path = url_path.replace("{" + leftover + "}", "{{" + var + "}}")
                cand.warnings.append(f"Needs a value for “{leftover}”.")
            cand.url_template = base_expr + (url_path if url_path.startswith("/") else "/" + url_path)

            # request body (3.x)
            if not is_v2 and isinstance(op.get("requestBody"), dict) and method != "get":
                rb = res.deref(op["requestBody"])
                content = (rb or {}).get("content") or {}
                ctype = next((c for c in content if "json" in c), next(iter(content), None))
                if ctype:
                    media = res.deref(content[ctype]) or {}
                    ex = media.get("example")
                    if ex is None and isinstance(media.get("examples"), dict):
                        first = res.deref(next(iter(media["examples"].values()), {}))
                        ex = first.get("value") if isinstance(first, dict) else None
                    if ex is None:
                        ex = _example_from(res.inline(media.get("schema") or {}))
                    if ex is not None:
                        cand.body = (json.dumps(ex, indent=2) if not isinstance(ex, str) else ex)[:100_000]
                        cand.content_type = ctype
                    elif rb.get("required"):
                        cand.warnings.append("This request needs a body; add sample data before relying on it.")

            # security
            security = op.get("security", global_security)
            if isinstance(security, list) and security:
                req = security[0] if isinstance(security[0], dict) else {}
                for sname in req:
                    mapped = schemes.get(sname)
                    if mapped is None:
                        if sname in schemes:
                            cand.warnings.append(f"Uses a sign-in method ({sname}) Pulseboard can't send automatically.")
                        continue
                    t, header, label = mapped
                    if t == "query":
                        var = re.sub(r"[^A-Za-z0-9_]", "_", header or "api_key")
                        result.add_var(var, None, secret=True, source=f"API key ({sname})")
                        cand.query.append({"name": header or "api_key", "value": "{{" + var + "}}"})
                        cand.warnings.append("The API key goes in the web address, so it's stored with the monitor's settings.")
                        continue
                    sid = f"spec:{sname}"
                    result.add_scheme(AuthScheme(id=sid, type=t, header_name=header, label=label, source=f"API description ({sname})"), None)
                    cand.auth_scheme_id, cand.auth_type, cand.auth_source = sid, t, f"API description ({sname})"
                    break

            # responses
            responses = op.get("responses") or {}
            codes: list[int] = []
            for code in responses:
                cs = str(code)
                if cs.isdigit() and 200 <= int(cs) < 300:
                    codes.append(int(cs))
                elif cs.upper() == "2XX":
                    codes.append(200)
            if codes:
                cand.expected_status = min(codes)
                resp = res.deref(responses.get(str(cand.expected_status), responses.get(cand.expected_status)) or responses.get("2XX") or {})
            else:
                resp = res.deref(responses.get("default") or {})
                if cand.method == "POST" and not responses:
                    cand.expected_status = 200
            schema = None
            example = None
            if isinstance(resp, dict):
                if is_v2:
                    schema = resp.get("schema")
                    ex = (resp.get("examples") or {}) if isinstance(resp.get("examples"), dict) else {}
                    example = ex.get("application/json") if ex else None
                else:
                    content = resp.get("content") or {}
                    ctype = next((c for c in content if "json" in c), None)
                    if ctype:
                        media = res.deref(content[ctype]) or {}
                        schema = media.get("schema")
                        example = media.get("example")
                        if example is None and isinstance(media.get("examples"), dict) and media["examples"]:
                            first = res.deref(next(iter(media["examples"].values())))
                            example = first.get("value") if isinstance(first, dict) else None
            if schema:
                inlined = res.inline(schema)
                if example is None:
                    example = inlined.get("example") if isinstance(inlined, dict) else None
                js = to_json_schema(inlined, v3_0 or is_v2)
                if isinstance(js, dict) and js:
                    cand.response_schema = js
            if example is not None:
                cand.example_response = (json.dumps(example, indent=2) if not isinstance(example, str) else example)[:8000]
            result.candidates.append(cand)

    if res.remote_skipped:
        result.warnings.append(
            f"{res.remote_skipped} reference(s) point to other files or websites. For safety they were not downloaded, "
            "so some response formats may be incomplete."
        )
    if res.cycles:
        result.warnings.append("Some response formats refer to themselves; those parts were simplified.")
    return result
