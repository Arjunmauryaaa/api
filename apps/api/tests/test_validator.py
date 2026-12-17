"""Unit tests for the response validation engine (no DB, no network)."""
import json

from app.services.response_validator import (
    Expectations,
    compare_shapes,
    evaluate,
    evaluate_assertion,
    extract_shape,
    get_path,
    max_severity,
)

EXPECTED = {"userId": 101, "name": "Arjun", "email": "arjun@example.com", "active": True}
CURRENT = {"id": 101, "name": "Arjun", "email": "arjun@example.com", "active": True}


def run(body, exp: Expectations, status=200, ctype="application/json", latency=100):
    raw = json.dumps(body).encode() if not isinstance(body, bytes) else body
    return evaluate(transport_ok=True, error_type=None, error_message=None, status_code=status, latency_ms=latency,
                    headers={"content-type": ctype}, body=raw, truncated=False, exp=exp)


def test_paths():
    doc = {"data": {"items": [{"id": 1}, {"id": 2}]}}
    assert get_path(doc, "data.items[1].id") == 2
    assert get_path(doc, "$.data.items[0].id") == 1
    assert get_path(doc, "data.missing") is not None  # sentinel


def test_spec_example_baseline_detects_missing_and_unexpected():
    changes = compare_shapes(extract_shape(EXPECTED), extract_shape(CURRENT))
    kinds = {(c["kind"], c["path"]) for c in changes}
    assert ("removed", "userId") in kinds
    assert ("added", "id") in kinds
    assert max_severity(changes) == "breaking"


def test_spec_example_assertion_failure():
    ev = run(CURRENT, Expectations(assertions=[{"path": "userId", "operator": "exists"}]))
    assert ev.outcome == "down"
    assert ev.failures[0]["message"] == "Missing field: userId"


def test_schema_validation_reports_missing_and_type():
    schema = {"type": "object", "required": ["userId", "name"], "properties": {"userId": {"type": "integer"}, "active": {"type": "string"}}}
    ev = run(CURRENT, Expectations(json_schema=schema))
    msgs = " | ".join(f["message"] for f in ev.failures)
    assert "Missing required field: userId" in msgs
    assert "active: expected string, got boolean" in msgs
    assert ev.validation_passed is False


def test_operators():
    doc = {"n": 5, "s": "hello", "arr": [1, 2, 3], "e": "a@b.co", "b": True}
    cases = [
        ({"path": "n", "operator": "gt", "expected": 4}, True),
        ({"path": "n", "operator": "between", "expected": [6, 9]}, False),
        ({"path": "s", "operator": "matches", "expected": "^h.+o$"}, True),
        ({"path": "arr", "operator": "length_gte", "expected": 3}, True),
        ({"path": "e", "operator": "is_email"}, True),
        ({"path": "b", "operator": "equals", "expected": True}, True),
        ({"path": "s", "operator": "type", "expected": "number"}, False),
        ({"path": "arr", "operator": "contains", "expected": 2}, True),
        ({"path": "nope", "operator": "not_exists"}, True),
    ]
    for a, passes in cases:
        assert (evaluate_assertion(doc, {}, a) is None) == passes, a


def test_header_assertion():
    a = {"source": "header", "path": "Content-Type", "operator": "contains", "expected": "json"}
    assert evaluate_assertion(None, {"content-type": "application/json"}, a) is None


def test_status_and_slow_and_transport():
    assert run({}, Expectations(), status=503).outcome == "down"
    assert run({}, Expectations(expected_statuses=[201]), status=200).outcome == "down"
    slow = run({}, Expectations(max_response_ms=200), latency=900)
    assert slow.outcome == "degraded" and "Slow response" in slow.reason
    t = evaluate(transport_ok=False, error_type="timeout", error_message="timed out", status_code=None, latency_ms=None,
                 headers={}, body=b"", truncated=False, exp=Expectations())
    assert t.outcome == "down" and t.reason == "timed out"


def test_invalid_json_and_empty():
    ev = run(b"{not json", Expectations(assertions=[{"path": "a", "operator": "exists"}]))
    assert ev.outcome == "down" and "not valid JSON" in ev.failures[0]["message"]
    ev = run(b"", Expectations(assertions=[{"path": "a", "operator": "exists"}]))
    assert ev.outcome == "down"


def test_change_policies():
    base = extract_shape(EXPECTED)
    assert run(CURRENT, Expectations(baseline_shape=base, change_policy="warn")).outcome == "degraded"
    assert run(CURRENT, Expectations(baseline_shape=base, change_policy="fail")).outcome == "down"
    assert run(CURRENT, Expectations(baseline_shape=base, change_policy="ignore")).outcome == "up"
    added_only = {**EXPECTED, "phone": "1"}
    ev = run(added_only, Expectations(baseline_shape=base))
    assert ev.change_severity == "informational" and ev.outcome == "up"


def test_type_change_severity():
    a = extract_shape({"x": 1})
    assert compare_shapes(a, extract_shape({"x": 1.5}))[0]["severity"] == "warning"
    assert compare_shapes(a, extract_shape({"x": "1"}))[0]["severity"] == "breaking"
