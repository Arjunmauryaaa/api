"""Universal API import: detect the format of whatever the team already has and parse it.

    result = parse_any(raw_bytes, filename="collection.json", environment=env_bytes)

Supported: OpenAPI 3.x / Swagger 2.0 (JSON or YAML), Postman v2.0/v2.1 (+ environment),
Insomnia v4, HAR, cURL commands, CSV, plain text with links. Detection is by content; the file
extension is only a tie-breaker.
"""
from __future__ import annotations

import json
import re
from typing import Any

import yaml

from app.services.importers import curl, har, insomnia, openapi, postman, tabular
from app.services.importers.base import MAX_BYTES, MAX_ENDPOINTS, EndpointCandidate, ImportFailed, ParseResult, finalize

__all__ = ["parse_any", "detect", "ImportFailed", "ParseResult", "EndpointCandidate", "MAX_BYTES", "MAX_ENDPOINTS", "FORMAT_LABELS"]

FORMAT_LABELS = {
    "openapi": "OpenAPI",
    "swagger": "Swagger 2.0",
    "postman": "Postman collection",
    "insomnia": "Insomnia export",
    "har": "Browser recording (HAR)",
    "curl": "cURL commands",
    "csv": "Spreadsheet (CSV)",
    "text": "List of links",
}

_MAX_ALIASES = 200


class _LimitedSafeLoader(yaml.SafeLoader):
    """SafeLoader (no arbitrary objects) that also refuses alias bombs ("billion laughs")."""

    def __init__(self, stream):
        super().__init__(stream)
        self._aliases = 0

    def compose_node(self, parent, index):  # type: ignore[override]
        if self.check_event(yaml.AliasEvent):
            self._aliases += 1
            if self._aliases > _MAX_ALIASES:
                raise ImportFailed("UNSAFE_YAML", "This YAML file repeats itself too many times to be read safely.")
        return super().compose_node(parent, index)


def safe_yaml(text: str) -> Any:
    try:
        return yaml.load(text, Loader=_LimitedSafeLoader)  # noqa: S506 - SafeLoader subclass
    except ImportFailed:
        raise
    except yaml.constructor.ConstructorError as e:
        raise ImportFailed("UNSAFE_YAML", "This YAML file contains instructions we don't run for safety reasons.") from e
    except yaml.YAMLError:
        return None


def raise_too_large() -> None:
    raise ImportFailed("FILE_TOO_LARGE", f"That file is larger than {MAX_BYTES // (1024 * 1024)} MB. Export a smaller part, such as one folder or tag.")


def _decode(raw: bytes | str) -> str:
    if isinstance(raw, str):
        return raw
    if len(raw) > MAX_BYTES:
        raise_too_large()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return raw.decode("utf-16")
        except UnicodeDecodeError:
            pass
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        pass
    if b"\x00" in raw[:4096] or raw[:4] == b"PK\x03\x04":
        raise ImportFailed("BINARY_FILE", "This looks like a binary file (for example an Excel .xlsx). Save it as CSV and try again.")
    return raw.decode("latin-1")


def _structured(text: str) -> Any:
    s = text.lstrip()
    if s.startswith(("{", "[")):
        try:
            return json.loads(s)
        except json.JSONDecodeError:
            pass
    if re.search(r"^\s*['\"]?(openapi|swagger|_type|info|paths|resources|log)['\"]?\s*:", text, re.M):
        return safe_yaml(text)
    return None


def detect(doc: Any, text: str, filename: str | None = None) -> str:
    if isinstance(doc, dict):
        if "openapi" in doc and isinstance(doc.get("paths"), dict):
            return "openapi"
        if "swagger" in doc:
            return "swagger"
        info = doc.get("info") if isinstance(doc.get("info"), dict) else {}
        if "_postman_id" in info or "getpostman.com" in str(info.get("schema", "")) or (
            isinstance(doc.get("item"), list) and "info" in doc
        ):
            return "postman"
        if doc.get("_type") == "export" or "__export_format" in doc:
            return "insomnia"
        if isinstance(doc.get("log"), dict) and isinstance(doc["log"].get("entries"), list):
            return "har"
        if "_postman_variable_scope" in doc or (isinstance(doc.get("values"), list) and "name" in doc and "item" not in doc):
            return "postman_environment"
        if "openapi" in doc:
            return "openapi"
        return "unknown_json"
    if isinstance(doc, list):
        return "unknown_json"
    if re.search(r"(^|\n)\s*(\$\s*)?curl(\.exe)?\s", text, re.I):
        return "curl"
    lower = (filename or "").lower()
    if lower.endswith((".csv", ".tsv")):
        return "csv"
    lines = [ln for ln in text.splitlines() if ln.strip()][:20]
    if len(lines) >= 2 and not lower.endswith((".txt", ".md")):
        delims = [max(ln.count(","), ln.count(";"), ln.count("\t")) for ln in lines]
        if min(delims) >= 1 and max(delims) - min(delims) <= 1 and not re.search(r"\b(GET|POST|PUT|PATCH|DELETE)\s+(https?://|/)", text):
            return "csv"
    return "text"


def parse_any(raw: bytes | str, filename: str | None = None, environment: bytes | str | None = None,
              source_url: str | None = None) -> ParseResult:
    if isinstance(raw, (bytes, bytearray)) and len(raw) > MAX_BYTES:
        raise_too_large()
    text = _decode(raw)
    if len(text.encode("utf-8", "ignore")) > MAX_BYTES:
        raise_too_large()
    if not text.strip():
        raise ImportFailed("EMPTY", "That file is empty.")
    doc = _structured(text)
    fmt = detect(doc, text, filename)
    if fmt in ("openapi", "swagger"):
        result = openapi.parse(doc, source_url=source_url)
    elif fmt == "postman":
        env = None
        if environment:
            env_doc = _structured(_decode(environment))
            if not isinstance(env_doc, dict) or detect(env_doc, "", None) != "postman_environment":
                raise ImportFailed("INVALID_ENVIRONMENT", "The second file isn't a Postman environment export.")
            env = env_doc
        result = postman.parse(doc, env)
    elif fmt == "insomnia":
        result = insomnia.parse(doc)
    elif fmt == "har":
        result = har.parse(doc)
    elif fmt == "postman_environment":
        raise ImportFailed(
            "ENVIRONMENT_ONLY",
            "This is a Postman environment (it only holds settings). Upload the collection export first, and add this file as its environment.",
        )
    elif fmt == "unknown_json":
        raise ImportFailed(
            "UNKNOWN_FORMAT",
            "We read this file but don't recognise it. Supported: Postman, Insomnia, OpenAPI/Swagger, HAR, cURL, CSV or a list of links.",
        )
    elif fmt == "curl":
        result = curl.parse(text)
    elif fmt == "csv":
        try:
            result = tabular.parse_csv(text)
        except ImportFailed:
            result = tabular.parse_text(text)
    else:
        result = tabular.parse_text(text)
    return finalize(result)
