"""SSRF guard: URL validation and resolved-address checks.

Never trust the URL string alone. Hostnames are resolved here, every resolved address is
checked, and the connection is then pinned to a validated IP by the probe (DNS rebinding).
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
from dataclasses import dataclass
from urllib.parse import urlsplit

from app.core.config import get_settings


class BlockedDestination(Exception):
    """Raised when a URL or resolved address is not allowed."""


class DnsFailure(Exception):
    """`kind`: not_found (NXDOMAIN / no address), timeout, or failure (resolver error)."""

    def __init__(self, message: str = "", kind: str = "failure", host: str | None = None) -> None:
        super().__init__(message)
        self.kind = kind
        self.host = host


_NOT_FOUND_ERRNOS = {getattr(socket, n) for n in ("EAI_NONAME", "EAI_NODATA") if hasattr(socket, n)} | {11001, 11004, -2, -5, 8}


BLOCKED_HOSTNAMES = {
    "localhost",
    "metadata",
    "metadata.google.internal",
    "instance-data",
    "instance-data.ec2.internal",
    "kubernetes.default",
    "kubernetes.default.svc",
}
BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".home.arpa", ".svc", ".cluster.local")

_EXTRA_BLOCKED_NETS = [
    ipaddress.ip_network(n)
    for n in (
        "0.0.0.0/8",
        "100.64.0.0/10",  # carrier-grade NAT
        "192.0.0.0/24",
        "192.0.2.0/24",
        "198.18.0.0/15",  # benchmarking
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
        "255.255.255.255/32",
        "fc00::/7",
        "fe80::/10",
        "ff00::/8",
        "::/128",
        "::1/128",
        "100::/64",
        "2001:db8::/32",
    )
]
_NAT64 = ipaddress.ip_network("64:ff9b::/96")
_SIXTOFOUR = ipaddress.ip_network("2002::/16")


def is_blocked_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str.split("%")[0])
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_blocked_ip(str(ip.ipv4_mapped))
        if ip in _NAT64:
            return is_blocked_ip(str(ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)))
        if ip in _SIXTOFOUR:
            return is_blocked_ip(str(ipaddress.IPv4Address((int(ip) >> 80) & 0xFFFFFFFF)))
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or (isinstance(ip, ipaddress.IPv6Address) and ip.is_site_local)
    ):
        return True
    return any(ip in net for net in _EXTRA_BLOCKED_NETS)


@dataclass
class Target:
    scheme: str
    host: str  # lowercase hostname or IP literal (no brackets)
    port: int
    path_and_query: str
    url: str

    @property
    def host_header(self) -> str:
        default = 443 if self.scheme == "https" else 80
        h = f"[{self.host}]" if ":" in self.host else self.host
        return h if self.port == default else f"{h}:{self.port}"

    @property
    def allowlisted(self) -> bool:
        return f"{self.host}:{self.port}" in get_settings().dev_allowlist


def parse_target(url: str) -> Target:
    if not isinstance(url, str) or len(url) > 2000:
        raise BlockedDestination("URL is missing or too long.")
    url = url.strip()
    try:
        parts = urlsplit(url)
    except ValueError as exc:
        raise BlockedDestination("URL could not be parsed.") from exc
    scheme = (parts.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise BlockedDestination("Only http:// and https:// URLs are allowed.")
    if parts.username or parts.password:
        raise BlockedDestination("Credentials inside the URL are not allowed. Use the authentication settings instead.")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        raise BlockedDestination("URL has no host.")
    try:
        port = parts.port or (443 if scheme == "https" else 80)
    except ValueError as exc:
        raise BlockedDestination("URL has an invalid port.") from exc
    target = Target(
        scheme=scheme,
        host=host,
        port=port,
        path_and_query=(parts.path or "/") + (f"?{parts.query}" if parts.query else ""),
        url=url,
    )
    if target.allowlisted:
        return target
    if port not in get_settings().allowed_ports:
        raise BlockedDestination(f"Port {port} is not allowed. Allowed ports: {get_settings().probe_allowed_ports}.")
    if host in BLOCKED_HOSTNAMES or host.endswith(BLOCKED_SUFFIXES):
        raise BlockedDestination("This destination is not allowed.")
    # Reject numeric tricks such as 2130706433 or 0x7f.1 that resolvers may interpret as IPs.
    if host.replace(".", "").isdigit() or host.startswith("0x"):
        try:
            ipaddress.ip_address(host)
        except ValueError:
            raise BlockedDestination("Unusual numeric host formats are not allowed.")
    try:
        ipaddress.ip_address(host)
        if is_blocked_ip(host):
            raise BlockedDestination("Private, loopback and reserved addresses cannot be monitored.")
    except ValueError:
        pass
    return target


async def resolve_safe(target: Target) -> list[str]:
    """Resolve the host and return only if ALL addresses are public (or explicitly dev-allowlisted)."""
    try:
        ipaddress.ip_address(target.host)
        addrs = [target.host]
    except ValueError:
        loop = asyncio.get_running_loop()
        try:
            infos = await asyncio.wait_for(
                loop.getaddrinfo(target.host, target.port, type=socket.SOCK_STREAM), timeout=5
            )
        except asyncio.TimeoutError as exc:
            raise DnsFailure(f"Could not resolve {target.host}.", "timeout", target.host) from exc
        except socket.gaierror as exc:
            kind = "not_found" if exc.errno in _NOT_FOUND_ERRNOS else "failure"
            raise DnsFailure(f"Could not resolve {target.host}.", kind, target.host) from exc
        except UnicodeError as exc:
            raise DnsFailure(f"Could not resolve {target.host}.", "not_found", target.host) from exc
        addrs = list(dict.fromkeys(info[4][0] for info in infos))
    if not addrs:
        raise DnsFailure(f"Could not resolve {target.host}.", "not_found", target.host)
    if target.allowlisted:
        return addrs
    if any(is_blocked_ip(a) for a in addrs):
        raise BlockedDestination("This host resolves to a private, loopback or reserved address and cannot be monitored.")
    return addrs
