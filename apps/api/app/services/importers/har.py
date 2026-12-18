"""HAR files (browser DevTools → Network → Save all as HAR)."""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from app.services.importers.base import EndpointCandidate, ParseResult, name_from_url, origin_of, slug, split_headers

STATIC_EXT = re.compile(
    r"\.(js|mjs|css|map|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|pdf|zip|wasm)$", re.I
)
STATIC_TYPES = {"script", "stylesheet", "image", "font", "media", "manifest", "texttrack", "document", "ping", "websocket", "other_static"}
STATIC_MIME = re.compile(r"^(image/|font/|audio/|video/|text/css|text/html|application/(x-)?javascript|text/javascript)", re.I)
_ID_SEGMENT = re.compile(r"^(\d+|[0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{16,}|[A-Za-z0-9_-]{20,})$", re.I)


def _norm_key(method: str, url: str) -> str:
    p = urlsplit(url)
    segs = ["{id}" if _ID_SEGMENT.match(s) else s for s in p.path.split("/")]
    q = "&".join(sorted(k for k, _ in parse_qsl(p.query, keep_blank_values=True)))
    return f"{method} {p.scheme}://{p.netloc.lower()}{'/'.join(segs)}?{q}"


def parse(doc: dict[str, Any]) -> ParseResult:
    log = doc.get("log") or {}
    pages = log.get("pages") or []
    title = (pages[0].get("title") if pages and isinstance(pages[0], dict) else None) or "Browser recording (HAR)"
    result = ParseResult(format="har", title=str(title)[:200])
    seen: set[str] = set()
    static = dupes = 0
    for e in log.get("entries") or []:
        if not isinstance(e, dict):
            continue
        req = e.get("request") or {}
        resp = e.get("response") or {}
        url = str(req.get("url") or "")
        method = str(req.get("method") or "GET").upper()
        if not url.lower().startswith(("http://", "https://")):
            continue
        rtype = str(e.get("_resourceType") or "").lower()
        mime = str(((resp.get("content") or {}).get("mimeType")) or "")
        path = urlsplit(url).path
        if rtype in STATIC_TYPES or STATIC_EXT.search(path) or (STATIC_MIME.match(mime) and rtype not in ("xhr", "fetch")):
            static += 1
            continue
        if method == "OPTIONS":
            continue
        key = _norm_key(method, url)
        if key in seen:
            dupes += 1
            continue
        seen.add(key)
        p = urlsplit(url)
        cand = EndpointCandidate(key=slug(f"{method}-{p.netloc}-{p.path}"), name=name_from_url(method, url), method=method,
                                 url_template=urlunsplit((p.scheme, p.netloc, p.path, "", "")))
        cand.query = [{"name": k, "value": v} for k, v in parse_qsl(p.query, keep_blank_values=True)][:50]
        headers = [(str(h.get("name") or ""), str(h.get("value") or "")) for h in req.get("headers") or [] if isinstance(h, dict)]
        split_headers(headers, result, cand, "recorded in the browser", "har")
        post = req.get("postData") or {}
        if isinstance(post, dict) and post.get("text") and method not in ("GET", "HEAD"):
            cand.body = str(post["text"])[:100_000]
            cand.content_type = post.get("mimeType") or cand.content_type
        status = resp.get("status")
        if isinstance(status, int) and 200 <= status < 300:
            cand.expected_status = status
        elif isinstance(status, int) and status >= 400:
            cand.warnings.append(f"This request failed when it was recorded (HTTP {status}).")
        content = resp.get("content") or {}
        if content.get("text") and content.get("encoding") != "base64" and "json" in mime:
            cand.example_response = str(content["text"])[:8000]
        origin = origin_of(url)
        cand.base_url = origin
        result.add_base(origin)
        result.candidates.append(cand)
    if static:
        result.warnings.append(f"Skipped {static} page files (images, scripts, styles) that aren't APIs.")
    if dupes:
        result.warnings.append(f"Merged {dupes} repeated request(s).")
    result.skipped = static + dupes
    return result
