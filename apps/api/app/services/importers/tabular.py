"""CSV / spreadsheet exports and plain text with links."""
from __future__ import annotations

import csv
import io
import re
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from app.services.importers.base import EndpointCandidate, ImportFailed, ParseResult, METHODS, name_from_url, origin_of, slug, split_headers

_URL = re.compile(r"https?://[^\s<>\"'`|\\]+", re.I)
_BARE = re.compile(r"(?<![@\w/.-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?::\d{2,5})?/[^\s<>\"'`|\\]*)", re.I)
_METHOD_BEFORE = re.compile(r"\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s*[:\-]?\s*$", re.I)
_REL_PATH = re.compile(r"^\s*(?:[-*•\d.)]+\s*)?(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(/[^\s]*)", re.I)
_TRAIL = ".,;:!?)]}>'\""

COLUMNS = {
    "name": ("name", "title", "endpoint name", "api name", "label", "description", "service", "check"),
    "method": ("method", "verb", "http method", "type"),
    "url": ("url", "endpoint", "link", "address", "uri", "path", "api", "api url", "endpoint url", "web address"),
    "status": ("expected status", "status", "status code", "expected", "http status", "code", "expected code"),
    "latency": ("max latency", "latency", "max response", "max response time", "response time", "sla", "timeout", "max ms", "latency ms", "max latency ms"),
    "headers": ("headers", "header", "request headers"),
}


def _clean_url(u: str) -> str:
    u = u.strip()
    while u and u[-1] in _TRAIL:
        if u[-1] == ")" and u.count("(") >= u.count(")"):
            break
        u = u[:-1]
    return u


def _candidate(result: ParseResult, idx: int, url: str, method: str = "GET", name: str = "", source: str = "") -> EndpointCandidate:
    if not re.match(r"^https?://", url, re.I) and not url.startswith("{{"):
        url = "https://" + url
    p = urlsplit(url) if not url.startswith("{{") else None
    template = urlunsplit((p.scheme, p.netloc, p.path, "", "")) if p else url
    cand = EndpointCandidate(key=slug(f"{idx}-{method}-{name or url}"), name=name.strip()[:160] or name_from_url(method, url),
                             method=method.upper(), url_template=template)
    if p:
        cand.query = [{"name": k, "value": v} for k, v in parse_qsl(p.query, keep_blank_values=True)][:50]
        origin = origin_of(url)
        cand.base_url = origin
        result.add_base(origin)
    return cand


# ---------------------------------------------------------------- CSV
def _match(header: str) -> str | None:
    h = re.sub(r"[^a-z ]+", " ", header.lower()).strip()
    h = re.sub(r"\s+", " ", h)
    for key, names in COLUMNS.items():
        if h in names:
            return key
    for key, names in COLUMNS.items():
        if any(n in h for n in names if len(n) > 3):
            return key
    return None


def _looks_url(v: str) -> bool:
    v = v.strip()
    return bool(_URL.match(v) or _BARE.fullmatch(v) or re.match(r"^[a-z0-9.-]+\.[a-z]{2,}(/|$)", v, re.I))


def parse_csv(text: str) -> ParseResult:
    result = ParseResult(format="csv", title="Spreadsheet")
    sample = text[:5000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = [r for r in csv.reader(io.StringIO(text), dialect) if any(c.strip() for c in r)]
    if not rows:
        raise ImportFailed("NO_ENDPOINTS", "The spreadsheet is empty.")
    first = rows[0]
    mapping: dict[int, str] = {}
    has_header = not any(_looks_url(c) for c in first) and any(_match(c) for c in first)
    if has_header:
        for i, c in enumerate(first):
            k = _match(c)
            if k and k not in mapping.values():
                mapping[i] = k
        data = rows[1:]
    else:
        data = rows
        width = max(len(r) for r in rows)
        for i in range(width):
            col = [r[i].strip() for r in rows if i < len(r) and r[i].strip()]
            if not col:
                continue
            if "url" not in mapping.values() and sum(_looks_url(v) for v in col) >= max(1, len(col) // 2):
                mapping[i] = "url"
            elif "method" not in mapping.values() and all(v.upper() in METHODS for v in col):
                mapping[i] = "method"
            elif "status" not in mapping.values() and all(v.isdigit() and 100 <= int(v) <= 599 for v in col):
                mapping[i] = "status"
            elif "latency" not in mapping.values() and all(re.fullmatch(r"\d+\s*(ms)?", v, re.I) for v in col):
                mapping[i] = "latency"
            elif "name" not in mapping.values():
                mapping[i] = "name"
    if "url" not in mapping.values():
        raise ImportFailed(
            "NO_URL_COLUMN",
            "We couldn't find a column with web addresses. Add a column called “URL” (and optionally Name, Method, "
            "Expected status, Max latency).",
        )
    for n, row in enumerate(data, 1):
        vals = {k: (row[i].strip() if i < len(row) else "") for i, k in mapping.items()}
        url = vals.get("url", "")
        if not url:
            result.skipped += 1
            continue
        if not _looks_url(url):
            result.warnings.append(f"Row {n}: “{url[:60]}” isn't a web address, so it was skipped.")
            result.skipped += 1
            continue
        method = (vals.get("method") or "GET").upper()
        if method not in METHODS:
            method = "GET"
        cand = _candidate(result, n, url, method, vals.get("name", ""))
        status = vals.get("status", "")
        if status.isdigit() and 100 <= int(status) <= 599:
            cand.expected_status = int(status)
        lat = re.sub(r"[^\d]", "", vals.get("latency", ""))
        if lat:
            cand.max_latency_ms = max(50, min(60000, int(lat)))
        if vals.get("headers"):
            pairs = []
            for part in re.split(r"[;\n]", vals["headers"]):
                if ":" in part:
                    k, _, v = part.partition(":")
                    pairs.append((k.strip(), v.strip()))
            split_headers(pairs, result, cand, f"row {n}", f"row{n}")
        if not re.match(r"^https?://", url, re.I):
            cand.warnings.append("No http:// or https:// given; https:// is assumed.")
        result.candidates.append(cand)
    result.title = f"Spreadsheet ({len(result.candidates)} rows)"
    return result


# ---------------------------------------------------------------- plain text
def parse_text(text: str) -> ParseResult:
    result = ParseResult(format="text", title="Pasted links")
    seen: set[tuple[str, str]] = set()
    n = 0
    for line in text.replace("\r", "\n").split("\n"):
        if not line.strip():
            continue
        rel = _REL_PATH.match(line)
        if rel and not _URL.search(line):
            method, path = rel.group(1).upper(), _clean_url(rel.group(2))
            url = "{{baseUrl}}" + path
            if (method, url) in seen:
                continue
            seen.add((method, url))
            n += 1
            result.add_var("baseUrl", None, secret=False, source="addresses without a website")
            cand = _candidate(result, n, url, method, _label(line[rel.end():]) or "")
            cand.name = cand.name if cand.name and not cand.name.startswith(method + " ") else name_from_url(method, "https://x" + path)
            result.candidates.append(cand)
            continue
        spans = [(m.start(), _clean_url(m.group(0))) for m in _URL.finditer(line)]
        if not spans:
            spans = [(m.start(1), _clean_url(m.group(1))) for m in _BARE.finditer(line)]
        for start, url in spans:
            before = line[:start]
            mm = _METHOD_BEFORE.search(before)
            method = mm.group(1).upper() if mm else "GET"
            label_text = before[: mm.start()] if mm else before
            if (method, url) in seen:
                continue
            seen.add((method, url))
            n += 1
            label = _label(label_text) or _label(line[start + len(url):])
            cand = _candidate(result, n, url, method, label)
            if not re.match(r"^https?://", url, re.I):
                cand.warnings.append("No http:// or https:// given; https:// is assumed.")
            result.candidates.append(cand)
    result.title = f"Pasted list ({len(result.candidates)} links)"
    return result


def _label(text: str) -> str:
    t = re.sub(r"^[\s\-*•>#\d.)]+", "", text or "")
    t = re.sub(r"[\s:–—=|<>\-(\[]+$", "", t).strip()
    t = re.sub(r"^[\s:–—=|<>\-)\]]+", "", t).strip()
    if t.startswith("(") and t.endswith(")"):
        t = t[1:-1].strip()
    t = t[:1].upper() + t[1:]
    if len(t) < 2 or len(t) > 120 or _URL.search(t):
        return ""
    return t
