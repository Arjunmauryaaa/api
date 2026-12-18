"""Suggested checks for imported endpoints, in plain English, mapped onto the validator format.

A suggestion carries a readable `label` and exactly one of the expectation fields the monitor
and `response_validator` consume: expected_statuses | max_response_ms | expected_content_type |
json_schema | assertion ({source, path, operator, expected}). `presets` lists which preset
(basic | recommended | strict) turns it on by default.
"""
from __future__ import annotations

import json
import math
from typing import Any

from app.services.response_validator import check_schema_valid, json_type

PRESETS = ("basic", "recommended", "strict")
_TYPE_WORD = {"integer": "number", "number": "number", "string": "text", "boolean": "true/false", "array": "list",
              "object": "object", "null": "empty value"}


def latency_budget(observed_ms: int | None) -> int:
    """max(800 ms, 3 × observed), rounded up to the next 100 ms."""
    if not observed_ms:
        return 2000
    return max(800, int(math.ceil(3 * observed_ms / 100.0) * 100))


def infer_schema(doc: Any, depth: int = 0) -> dict[str, Any]:
    t = json_type(doc)
    if depth > 3:
        return {}
    if t == "object":
        props = {k: infer_schema(v, depth + 1) for k, v in list(doc.items())[:40]}
        return {"type": "object", "properties": props, "required": [k for k, v in doc.items() if v is not None][:40]}
    if t == "array":
        return {"type": "array", "items": infer_schema(doc[0], depth + 1)} if doc else {"type": "array"}
    if t == "null":
        return {}
    if t == "integer":
        return {"type": "number"}
    return {"type": t}


def summarize_sample(status: int | None, latency_ms: int | None, content_type: str | None, body: bytes) -> dict[str, Any]:
    """What we keep from a sample request (no body): used later to build checks."""
    out: dict[str, Any] = {"status": status, "latency_ms": latency_ms, "content_type": content_type, "keys": None, "is_array": False}
    if body and (not content_type or "json" in content_type.lower() or body.lstrip()[:1] in (b"{", b"[")):
        try:
            doc = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return out
        if isinstance(doc, dict):
            out["keys"] = {k: json_type(v) for k, v in list(doc.items())[:12]}
        elif isinstance(doc, list):
            out["is_array"] = True
        out["inferred_schema"] = infer_schema(doc)
        out["json"] = True
    return out


def _field_items(cand: dict[str, Any], sample: dict[str, Any] | None) -> list[tuple[str, str | None]]:
    """(key, type) pairs: spec's required fields, else the live response's top-level fields, else the saved example."""
    schema = cand.get("response_schema") or {}
    props = schema.get("properties") if isinstance(schema, dict) else None
    if isinstance(props, dict) and props:
        keys = schema.get("required") or list(props)[:6]
        out = []
        for k in keys[:8]:
            t = (props.get(k) or {}).get("type")
            if isinstance(t, list):
                t = next((x for x in t if x != "null"), None)
            out.append((k, t if isinstance(t, str) else None))
        return out
    if sample and isinstance(sample.get("keys"), dict):
        return list(sample["keys"].items())[:8]
    ex = cand.get("example_response")
    if ex:
        try:
            doc = json.loads(ex)
        except ValueError:
            doc = None
        if isinstance(doc, dict):
            return [(k, json_type(v)) for k, v in list(doc.items())[:8]]
    return []


def suggest(cand: dict[str, Any], sample: dict[str, Any] | None, schema_allowed: bool) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    observed = (sample or {}).get("status")
    code = observed if isinstance(observed, int) and 200 <= observed < 400 else int(cand.get("expected_status") or 200)
    items.append({"id": "up", "kind": "up", "label": "Is reachable and answers", "presets": list(PRESETS)})
    items.append({"id": "status", "kind": "status", "label": f"Responds with status {code}", "presets": list(PRESETS),
                  "expected_statuses": [code]})
    lat = (sample or {}).get("latency_ms")
    budget = int(cand["max_latency_ms"]) if cand.get("max_latency_ms") else latency_budget(lat)
    items.append({"id": "latency", "kind": "latency", "label": f"Responds within {budget:,} ms", "presets": ["recommended", "strict"],
                  "max_response_ms": budget})

    spec_schema = cand.get("response_schema") if isinstance(cand.get("response_schema"), dict) else None
    if spec_schema and check_schema_valid(spec_schema):
        spec_schema = None
    use_spec_schema = bool(spec_schema) and schema_allowed
    is_array = bool((sample or {}).get("is_array")) or (spec_schema or {}).get("type") == "array"
    if is_array:
        items.append({"id": "field:$", "kind": "field", "label": "Response is a list", "presets": ["strict"] if use_spec_schema else ["recommended", "strict"],
                      "assertion": {"source": "body", "path": "", "operator": "type", "expected": "array"}})
    else:
        for key, t in _field_items(cand, sample):
            if t in (None, "null"):
                a = {"source": "body", "path": key, "operator": "exists", "expected": None}
                label = f"Response includes `{key}`"
            else:
                t = "number" if t == "integer" else t
                a = {"source": "body", "path": key, "operator": "type", "expected": t}
                label = f"Response includes `{key}` ({_TYPE_WORD.get(t, t)})"
            items.append({"id": f"field:{key}", "kind": "field", "label": label, "field": key,
                          "presets": ["strict"] if use_spec_schema else ["recommended", "strict"], "assertion": a})
    if spec_schema:
        items.append({"id": "schema", "kind": "schema", "label": "Matches the documented response format",
                      "presets": ["recommended", "strict"] if schema_allowed else [], "json_schema": spec_schema,
                      **({} if schema_allowed else {"locked": True, "locked_reason": "Format checks are included from the Developer plan."})})
    elif (sample or {}).get("inferred_schema"):
        items.append({"id": "schema", "kind": "schema", "label": "Keeps the same response format as today",
                      "presets": ["strict"] if schema_allowed else [], "json_schema": sample["inferred_schema"],
                      **({} if schema_allowed else {"locked": True, "locked_reason": "Format checks are included from the Developer plan."})})
    ctype = (sample or {}).get("content_type") or ""
    if "json" in ctype.lower() or (sample or {}).get("json") or (not sample and (spec_schema or cand.get("example_response"))):
        items.append({"id": "content_type", "kind": "content_type", "label": "Responds with JSON data", "presets": ["strict"],
                      "expected_content_type": "application/json"})
    return items


def checks_for(items: list[dict[str, Any]], preset: str | None = None, enabled_ids: set[str] | None = None) -> dict[str, Any]:
    """Merge enabled suggestions into monitor expectation fields."""
    out: dict[str, Any] = {"expected_statuses": [], "max_response_ms": None, "expected_content_type": None, "json_schema": None, "assertions": []}
    for it in items:
        on = it["id"] in enabled_ids if enabled_ids is not None else (preset in it.get("presets", []))
        if not on or it.get("locked"):
            continue
        if "expected_statuses" in it:
            out["expected_statuses"] = it["expected_statuses"]
        if "max_response_ms" in it:
            out["max_response_ms"] = it["max_response_ms"]
        if "expected_content_type" in it:
            out["expected_content_type"] = it["expected_content_type"]
        if "json_schema" in it:
            out["json_schema"] = it["json_schema"]
        if "assertion" in it:
            out["assertions"].append(it["assertion"])
    return out
