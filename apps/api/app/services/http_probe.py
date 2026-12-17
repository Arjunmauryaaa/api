"""SSRF-safe HTTP probe with timing measurement.

- DNS is resolved by us and every address validated (ssrf.resolve_safe).
- The TCP connection is pinned to the validated IP; Host header and TLS SNI keep the original
  hostname so certificates are still verified against it. This closes DNS-rebinding gaps.
- Redirects are followed manually; each hop is re-validated. Bounded redirects, body size and time.
- Environment proxies are ignored (trust_env=False).
"""
from __future__ import annotations

import asyncio
import ssl
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urljoin

import httpx

from app.core.config import get_settings
from app.services.ssrf import BlockedDestination, DnsFailure, parse_target, resolve_safe

ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"}
REDIRECT_CODES = {301, 302, 303, 307, 308}
HOP_BY_HOP = {"host", "content-length", "transfer-encoding", "connection", "upgrade", "te", "trailer"}
USER_AGENT = "PulseboardMonitor/1.0 (+https://pulseboard.example/bot)"


@dataclass
class ProbeRequest:
    url: str
    method: str = "GET"
    headers: dict[str, str] = field(default_factory=dict)
    body: bytes | None = None
    timeout_ms: int = 10000
    max_bytes: int | None = None
    max_redirects: int | None = None
    follow_redirects: bool = True


@dataclass
class ProbeResult:
    ok: bool
    status_code: int | None = None
    reason: str | None = None
    latency_ms: int | None = None
    dns_ms: int | None = None
    connect_ms: int | None = None
    tls_ms: int | None = None
    ttfb_ms: int | None = None
    response_bytes: int | None = None
    truncated: bool = False
    headers: dict[str, str] = field(default_factory=dict)
    body: bytes = b""
    content_type: str | None = None
    final_url: str | None = None
    redirects: list[str] = field(default_factory=list)
    error_type: str | None = None
    error_message: str | None = None
    checked_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    def public_dict(self, body_limit: int) -> dict[str, Any]:
        text = None
        if self.body:
            text = self.body[:body_limit].decode("utf-8", errors="replace")
        return {
            "ok": self.ok,
            "status_code": self.status_code,
            "reason": self.reason,
            "latency_ms": self.latency_ms,
            "timings": {
                "dns_ms": self.dns_ms,
                "connect_ms": self.connect_ms,
                "tls_ms": self.tls_ms,
                "ttfb_ms": self.ttfb_ms,
                "total_ms": self.latency_ms,
            },
            "response_bytes": self.response_bytes,
            "truncated": self.truncated or (len(self.body) > body_limit),
            "headers": self.headers,
            "body": text,
            "content_type": self.content_type,
            "final_url": self.final_url,
            "redirects": self.redirects,
            "error_type": self.error_type,
            "error_message": self.error_message,
            "checked_at": self.checked_at.isoformat(),
            "region": get_settings().monitoring_region,
        }


class _Timer:
    def __init__(self) -> None:
        self.marks: dict[str, float] = {}

    async def trace(self, name: str, info: dict) -> None:  # httpcore trace hook
        self.marks.setdefault(name, time.perf_counter())

    def span(self, start: str, end: str) -> int | None:
        if start in self.marks and end in self.marks:
            return max(0, round((self.marks[end] - self.marks[start]) * 1000))
        return None


def _classify(exc: BaseException) -> tuple[str, str]:
    if isinstance(exc, BlockedDestination):
        return "blocked_destination", str(exc)
    if isinstance(exc, DnsFailure):
        return "dns_error", str(exc)
    if isinstance(exc, (httpx.ConnectTimeout, httpx.PoolTimeout)):
        return "connect_timeout", "Timed out while connecting to the server."
    if isinstance(exc, (httpx.ReadTimeout, httpx.WriteTimeout, asyncio.TimeoutError, httpx.TimeoutException)):
        return "timeout", "The server did not respond before the timeout."
    if isinstance(exc, httpx.ConnectError):
        msg = str(exc)
        cause = exc.__cause__ or exc.__context__
        if isinstance(cause, ssl.SSLError) or "SSL" in msg or "CERTIFICATE" in msg.upper():
            return "tls_error", f"TLS handshake failed: {msg[:200]}"
        return "connection_error", f"Could not connect: {msg[:200] or 'connection refused'}"
    if isinstance(exc, httpx.RemoteProtocolError):
        return "protocol_error", f"The server sent an invalid HTTP response: {str(exc)[:200]}"
    if isinstance(exc, httpx.HTTPError):
        return "http_error", str(exc)[:200] or exc.__class__.__name__
    return "unknown_error", exc.__class__.__name__


async def probe(req: ProbeRequest, *, transport: httpx.AsyncBaseTransport | None = None) -> ProbeResult:
    s = get_settings()
    method = req.method.upper()
    if method not in ALLOWED_METHODS:
        return ProbeResult(ok=False, error_type="invalid_request", error_message=f"Method {method} is not supported.")
    timeout_s = max(0.5, min(req.timeout_ms, s.probe_max_timeout_ms) / 1000)
    max_bytes = req.max_bytes or s.probe_max_response_bytes
    max_redirects = s.probe_max_redirects if req.max_redirects is None else req.max_redirects
    result = ProbeResult(ok=False)
    started = time.perf_counter()
    try:
        await asyncio.wait_for(
            _run(req, method, timeout_s, max_bytes, max_redirects, result, transport), timeout=timeout_s + 2
        )
    except BaseException as exc:  # noqa: BLE001 - every failure is reported as a result
        if isinstance(exc, (KeyboardInterrupt, SystemExit)):
            raise
        result.ok = False
        result.error_type, result.error_message = _classify(exc)
        if result.latency_ms is None:
            result.latency_ms = round((time.perf_counter() - started) * 1000)
    return result


async def _run(
    req: ProbeRequest,
    method: str,
    timeout_s: float,
    max_bytes: int,
    max_redirects: int,
    result: ProbeResult,
    transport: httpx.AsyncBaseTransport | None,
) -> None:
    url = req.url
    body = req.body
    headers = {k: v for k, v in req.headers.items() if k.lower() not in HOP_BY_HOP}
    headers.setdefault("User-Agent", USER_AGENT)
    headers.setdefault("Accept", "*/*")
    headers.setdefault("Accept-Encoding", "gzip, deflate")
    timeout = httpx.Timeout(timeout_s, connect=min(timeout_s, 10.0))

    async with httpx.AsyncClient(
        transport=transport, trust_env=False, follow_redirects=False, timeout=timeout, verify=True
    ) as client:
        for hop in range(max_redirects + 1):
            target = parse_target(url)
            t_dns = time.perf_counter()
            addrs = await resolve_safe(target)
            dns_ms = round((time.perf_counter() - t_dns) * 1000)
            ip = addrs[0]
            ip_host = f"[{ip}]" if ":" in ip else ip
            pinned_url = f"{target.scheme}://{ip_host}:{target.port}{target.path_and_query}"
            hop_headers = dict(headers)
            hop_headers["Host"] = target.host_header
            timer = _Timer()
            extensions: dict[str, Any] = {"trace": timer.trace}
            if target.scheme == "https":
                extensions["sni_hostname"] = target.host
            request = client.build_request(method, pinned_url, headers=hop_headers, content=body, extensions=extensions)
            t0 = time.perf_counter()
            response = await client.send(request, stream=True)
            try:
                t_headers = time.perf_counter()
                chunks: list[bytes] = []
                size = 0
                truncated = False
                if method != "HEAD":
                    async for chunk in response.aiter_raw():
                        size += len(chunk)
                        if size > max_bytes:
                            keep = max_bytes - (size - len(chunk))
                            chunks.append(chunk[:keep])
                            truncated = True
                            break
                        chunks.append(chunk)
                t_end = time.perf_counter()
            finally:
                await response.aclose()

            result.dns_ms = dns_ms
            result.connect_ms = timer.span("connection.connect_tcp.started", "connection.connect_tcp.complete")
            result.tls_ms = timer.span("connection.start_tls.started", "connection.start_tls.complete")
            sent = timer.marks.get("http11.send_request_headers.started") or timer.marks.get(
                "http2.send_request_headers.started"
            )
            result.ttfb_ms = round((t_headers - (sent or t0)) * 1000)
            result.latency_ms = round((t_end - t0) * 1000) + dns_ms
            result.status_code = response.status_code
            result.reason = response.reason_phrase or None
            result.headers = {k.lower(): v for k, v in response.headers.items()}
            result.content_type = response.headers.get("content-type")
            raw = b"".join(chunks)
            # Decode content-encoding ourselves on the bounded body.
            enc = (response.headers.get("content-encoding") or "").lower()
            if enc in ("gzip", "deflate") and raw and not truncated:
                import zlib

                try:
                    raw = zlib.decompress(raw, 16 + zlib.MAX_WBITS if enc == "gzip" else zlib.MAX_WBITS)[:max_bytes]
                except zlib.error:
                    pass
            result.body = raw
            result.response_bytes = size
            result.truncated = truncated
            result.final_url = url

            if req.follow_redirects and response.status_code in REDIRECT_CODES and "location" in response.headers:
                if hop >= max_redirects:
                    result.ok = False
                    result.error_type = "too_many_redirects"
                    result.error_message = f"Stopped after {max_redirects} redirects."
                    return
                next_url = urljoin(url, response.headers["location"])
                result.redirects.append(next_url)
                if response.status_code == 303 or (response.status_code in (301, 302) and method == "POST"):
                    method, body = "GET", None
                    headers.pop("Content-Type", None)
                url = next_url
                continue
            result.ok = True
            return
