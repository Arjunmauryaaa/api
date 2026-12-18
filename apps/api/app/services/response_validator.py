"""Response validation engine.

Pure functions: given a probe result and a monitor's expectations, produce failures, baseline
changes and an overall outcome. No database or network access here, so it is easy to test.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

OPERATORS = {
    "exists",
    "not_exists",
    "type",
    "equals",
    "not_equals",
    "contains",
    "not_contains",
    "matches",
    "is_email",
    "is_uuid",
    "is_url",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "length_eq",
    "length_gte",
    "length_lte",
    "not_empty",
}
TYPES = {"string", "number", "integer", "boolean", "object", "array", "null"}
_MISSING = object()
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
_URL = re.compile(r"^https?://[^\s/$.?#].[^\s]*$", re.I)
_TOKEN = re.compile(r"([^.\[\]]+)|\[(\d+)\]")


# ------------------------------------------------------------------ paths
def parse_path(path: str) -> list[str | int]:
    p = (path or "").strip()
    if p.startswith("$"):
        p = p[1:]
    p = p.lstrip(".")
    if not p:
        return []
    out: list[str | int] = []
    for name, idx in _TOKEN.findall(p):
        out.append(int(idx) if idx else name)
    return out


def get_path(doc: Any, path: str) -> Any:
    cur = doc
    for part in parse_path(path):
        if isinstance(part, int):
            if isinstance(cur, list) and -len(cur) <= part < len(cur):
                cur = cur[part]
            else:
                return _MISSING
        else:
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            else:
                return _MISSING
    return cur


def json_type(v: Any) -> str:
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    if isinstance(v, str):
        return "string"
    if isinstance(v, list):
        return "array"
    if isinstance(v, dict):
        return "object"
    return "unknown"


def _type_matches(v: Any, t: str) -> bool:
    actual = json_type(v)
    if t == "number":
        return actual in ("number", "integer")
    return actual == t


def _num(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v)
        except ValueError:
            return None
    return None


def describe_value(v: Any) -> str:
    """e.g. 'string "34"', 'number 12', 'null', 'array (3 items)'."""
    t = json_type(v)
    if t in ("integer", "number"):
        return f"number {_short(v)}"
    if t == "null":
        return "null"
    if t == "array":
        return f"array ({len(v)} item{'s' if len(v) != 1 else ''})"
    if t == "object":
        return f"object ({len(v)} field{'s' if len(v) != 1 else ''})"
    return f"{t} {_short(v)}"


def _short(v: Any) -> str:
    s = json.dumps(v, default=str) if not isinstance(v, str) else json.dumps(v)
    return s if len(s) <= 120 else s[:117] + "..."


# ------------------------------------------------------------------ assertions
def evaluate_assertion(doc: Any, headers: dict[str, str], a: dict[str, Any]) -> dict[str, Any] | None:
    """Return a failure dict, or None when the assertion passes."""
    source = a.get("source", "body")
    path = a.get("path", "")
    op = a.get("operator")
    exp = a.get("expected")
    if source == "header":
        value = headers.get(path.lower(), _MISSING)
        label = f"header {path}"
    else:
        value = get_path(doc, path)
        label = path or "$"

    def fail(message: str) -> dict[str, Any]:
        # expected / actual are structured facts for the failure diagnosis
        return {
            "rule": "assertion",
            "source": source,
            "path": path,
            "operator": op,
            "message": message,
            "expected": exp,
            "actual": "missing" if value is _MISSING else describe_value(value),
        }

    if op == "exists":
        return None if value is not _MISSING else fail(f"Missing field: {label}")
    if op == "not_exists":
        return None if value is _MISSING else fail(f"Field should not exist: {label}")
    if value is _MISSING:
        return fail(f"Missing field: {label}")
    if op == "type":
        return None if _type_matches(value, str(exp)) else fail(
            f"{label} should be {exp}, got {json_type(value)}"
        )
    if op == "equals":
        return None if value == exp else fail(f"{label} should equal {_short(exp)}, got {_short(value)}")
    if op == "not_equals":
        return None if value != exp else fail(f"{label} should not equal {_short(exp)}")
    if op in ("contains", "not_contains"):
        if isinstance(value, str):
            hit = str(exp) in value
        elif isinstance(value, list):
            hit = exp in value
        elif isinstance(value, dict):
            hit = str(exp) in value
        else:
            hit = False
        if op == "contains":
            return None if hit else fail(f"{label} should contain {_short(exp)}")
        return None if not hit else fail(f"{label} should not contain {_short(exp)}")
    if op == "matches":
        pattern = str(exp or "")
        if len(pattern) > 300:
            return fail("Pattern is too long")
        try:
            ok = isinstance(value, (str, int, float)) and re.search(pattern, str(value)[:10000]) is not None
        except re.error as e:
            return fail(f"Invalid pattern: {e}")
        return None if ok else fail(f"{label} does not match /{pattern}/")
    if op == "is_email":
        return None if isinstance(value, str) and _EMAIL.match(value) else fail(f"{label} is not a valid email")
    if op == "is_uuid":
        return None if isinstance(value, str) and _UUID.match(value) else fail(f"{label} is not a valid UUID")
    if op == "is_url":
        return None if isinstance(value, str) and _URL.match(value) else fail(f"{label} is not a valid URL")
    if op == "not_empty":
        empty = value in (None, "", [], {})
        return None if not empty else fail(f"{label} is empty")
    if op in ("gt", "gte", "lt", "lte", "between"):
        n = _num(value)
        if n is None:
            return fail(f"{label} is not a number (got {json_type(value)})")
        if op == "between":
            lo, hi = (exp or [None, None]) if isinstance(exp, list) else (None, None)
            lo_n, hi_n = _num(lo), _num(hi)
            if lo_n is None or hi_n is None:
                return fail("Range assertion needs [min, max]")
            return None if lo_n <= n <= hi_n else fail(f"{label} = {n:g} is outside {lo_n:g}–{hi_n:g}")
        e = _num(exp)
        if e is None:
            return fail("Expected value must be a number")
        ok = {"gt": n > e, "gte": n >= e, "lt": n < e, "lte": n <= e}[op]
        sym = {"gt": ">", "gte": "≥", "lt": "<", "lte": "≤"}[op]
        return None if ok else fail(f"{label} = {n:g}, expected {sym} {e:g}")
    if op in ("length_eq", "length_gte", "length_lte"):
        if not isinstance(value, (list, str, dict)):
            return fail(f"{label} has no length (got {json_type(value)})")
        n, e = len(value), _num(exp)
        if e is None:
            return fail("Expected length must be a number")
        ok = {"length_eq": n == e, "length_gte": n >= e, "length_lte": n <= e}[op]
        return None if ok else fail(f"{label} length is {n}, expected {op.split('_')[1]} {int(e)}")
    return fail(f"Unknown operator {op}")


# ------------------------------------------------------------------ JSON schema
def check_schema_valid(schema: Any) -> str | None:
    if not isinstance(schema, dict):
        return "JSON Schema must be an object."
    try:
        Draft202012Validator.check_schema(schema)
    except SchemaError as e:
        return f"Invalid JSON Schema: {e.message}"
    return None


def validate_schema(doc: Any, schema: dict[str, Any], limit: int = 25) -> list[dict[str, Any]]:
    out = []
    validator = Draft202012Validator(schema)
    for err in sorted(validator.iter_errors(doc), key=lambda e: list(e.absolute_path))[:limit]:
        path = "".join(f"[{p}]" if isinstance(p, int) else f".{p}" for p in err.absolute_path).lstrip(".") or "$"
        kind = err.validator
        if kind == "required":
            missing = re.findall(r"'([^']+)' is a required property", err.message)
            name = missing[0] if missing else ""
            full = f"{path}.{name}" if path != "$" else name
            out.append({"rule": "schema", "kind": "missing", "path": full, "message": f"Missing required field: {full}"})
        elif kind == "type":
            out.append(
                {
                    "rule": "schema",
                    "kind": "type",
                    "path": path,
                    "message": f"{path}: expected {err.validator_value}, got {json_type(err.instance)}",
                }
            )
        elif kind == "additionalProperties":
            out.append({"rule": "schema", "kind": "unexpected", "path": path, "message": f"{path}: {err.message}"})
        else:
            out.append({"rule": "schema", "kind": kind, "path": path, "message": f"{path}: {err.message[:200]}"})
    return out


# ------------------------------------------------------------------ baseline shape
def extract_shape(doc: Any, prefix: str = "", out: dict[str, str] | None = None, depth: int = 0) -> dict[str, str]:
    """Map each JSON path to its type. Arrays are summarised with [] using the first items."""
    if out is None:
        out = {}
    key = prefix or "$"
    t = json_type(doc)
    out[key] = t
    if depth > 12 or len(out) > 2000:
        return out
    if isinstance(doc, dict):
        for k, v in doc.items():
            extract_shape(v, f"{prefix}.{k}" if prefix else str(k), out, depth + 1)
    elif isinstance(doc, list):
        for item in doc[:5]:
            extract_shape(item, f"{prefix}[]", out, depth + 1)
    return out


_COMPATIBLE = {frozenset({"integer", "number"})}


def compare_shapes(baseline: dict[str, str], current: dict[str, str]) -> list[dict[str, Any]]:
    changes = []
    for path, btype in baseline.items():
        if path not in current:
            # If the parent also disappeared, report only the top-most missing path.
            parent = path.rsplit(".", 1)[0] if "." in path else None
            if parent and parent in baseline and parent not in current:
                continue
            changes.append({"kind": "removed", "path": path, "severity": "breaking", "message": f"Field removed: {path}",
                            "from": btype, "to": None})
        elif current[path] != btype:
            ctype = current[path]
            if frozenset({btype, ctype}) in _COMPATIBLE:
                sev = "warning"
            elif "null" in (btype, ctype):
                sev = "warning"
            else:
                sev = "breaking"
            changes.append(
                {"kind": "type_changed", "path": path, "severity": sev, "message": f"{path}: {btype} → {ctype}",
                 "from": btype, "to": ctype}
            )
    for path in current:
        if path not in baseline:
            parent = path.rsplit(".", 1)[0] if "." in path else None
            if parent and parent in current and parent not in baseline:
                continue
            changes.append(
                {"kind": "added", "path": path, "severity": "informational", "message": f"Field added: {path}",
                 "from": None, "to": current[path]}
            )
    return changes


def max_severity(changes: list[dict[str, Any]]) -> str:
    order = {"none": 0, "informational": 1, "warning": 2, "breaking": 3}
    worst = "none"
    for c in changes:
        if order[c["severity"]] > order[worst]:
            worst = c["severity"]
    return worst


# ------------------------------------------------------------------ main entry
@dataclass
class Expectations:
    expected_statuses: list[int] = field(default_factory=list)
    expected_content_type: str | None = None
    max_response_ms: int | None = None
    json_schema: dict[str, Any] | None = None
    assertions: list[dict[str, Any]] = field(default_factory=list)
    baseline_shape: dict[str, str] | None = None
    change_policy: str = "warn"  # ignore|warn|fail


@dataclass
class Evaluation:
    outcome: str  # up|degraded|down
    validation_passed: bool | None
    failures: list[dict[str, Any]]
    changes: list[dict[str, Any]]
    change_severity: str | None
    shape: dict[str, str] | None
    reason: str | None


def evaluate(
    *,
    transport_ok: bool,
    error_type: str | None,
    error_message: str | None,
    status_code: int | None,
    latency_ms: int | None,
    headers: dict[str, str],
    body: bytes,
    truncated: bool,
    exp: Expectations,
) -> Evaluation:
    if not transport_ok:
        return Evaluation(
            outcome="down",
            validation_passed=None,
            failures=[{"rule": "request", "kind": error_type or "error", "message": error_message or "Request failed"}],
            changes=[],
            change_severity=None,
            shape=None,
            reason=error_message or "Request failed",
        )

    failures: list[dict[str, Any]] = []
    # 1. status
    if exp.expected_statuses:
        if status_code not in exp.expected_statuses:
            failures.append(
                {
                    "rule": "status",
                    "message": f"Expected HTTP {', '.join(map(str, exp.expected_statuses))}, got {status_code}",
                    "expected": list(exp.expected_statuses),
                    "actual": status_code,
                }
            )
    elif status_code is None or not (200 <= status_code < 300):
        failures.append({"rule": "status", "message": f"Expected a 2xx status, got {status_code}", "expected": "2xx",
                         "actual": status_code})

    # 2. content type
    ctype = headers.get("content-type", "")
    if exp.expected_content_type and exp.expected_content_type.lower() not in ctype.lower():
        failures.append(
            {"rule": "content_type", "message": f"Expected content type {exp.expected_content_type}, got {ctype or 'none'}",
             "expected": exp.expected_content_type, "actual": ctype or "none"}
        )

    # 3. parse JSON when needed
    needs_json = bool(exp.json_schema) or any(a.get("source", "body") == "body" for a in exp.assertions) or bool(
        exp.baseline_shape is not None
    )
    doc: Any = None
    parsed = False
    shape = None
    if body and ("json" in ctype.lower() or needs_json):
        try:
            doc = json.loads(body.decode("utf-8", errors="strict"))
            parsed = True
            shape = extract_shape(doc)
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            if needs_json or "json" in ctype.lower():
                hint = " (response was truncated)" if truncated else ""
                fail_j: dict[str, Any] = {"rule": "json", "message": f"Response is not valid JSON{hint}: {str(e)[:120]}"}
                if isinstance(e, json.JSONDecodeError):
                    fail_j.update({"line": e.lineno, "column": e.colno, "error": e.msg})
                if truncated:
                    fail_j["truncated"] = True
                failures.append(fail_j)
    elif needs_json and not body:
        failures.append({"rule": "json", "message": "Response body is empty; JSON was expected", "empty": True})

    # 4. schema + assertions
    if parsed:
        if exp.json_schema:
            failures.extend(validate_schema(doc, exp.json_schema))
    for a in exp.assertions:
        if a.get("source", "body") == "body" and not parsed:
            continue
        f = evaluate_assertion(doc if parsed else None, headers, a)
        if f:
            failures.append(f)

    # 5. baseline comparison
    changes: list[dict[str, Any]] = []
    severity: str | None = None
    if exp.baseline_shape is not None and parsed and shape is not None:
        changes = compare_shapes(exp.baseline_shape, shape)
        severity = max_severity(changes)

    # 6. outcome
    validation_passed = not failures
    outcome = "up"
    reason = None
    if failures:
        outcome = "down"
        reason = failures[0]["message"]
    else:
        if exp.max_response_ms and latency_ms is not None and latency_ms > exp.max_response_ms:
            outcome = "degraded"
            reason = f"Slow response: {latency_ms} ms (threshold {exp.max_response_ms} ms)"
        if severity in ("warning", "breaking") and exp.change_policy != "ignore":
            if exp.change_policy == "fail" and severity == "breaking":
                outcome = "down"
                reason = f"Breaking response change: {next(c['message'] for c in changes if c['severity'] == 'breaking')}"
            elif outcome == "up":
                outcome = "degraded"
                reason = f"Response changed ({severity}): {changes[0]['message']}"
    return Evaluation(
        outcome=outcome,
        validation_passed=validation_passed,
        failures=failures,
        changes=changes,
        change_severity=severity,
        shape=shape,
        reason=reason,
    )
