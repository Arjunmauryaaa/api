"""SSRF protections: URL parsing, address classification, DNS and redirect revalidation."""
import asyncio

import pytest

from app.services.http_probe import ProbeRequest, probe
from app.services.ssrf import BlockedDestination, is_blocked_ip, parse_target


@pytest.mark.parametrize(
    "ip",
    ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fd00::1",
     "fe80::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:7f00:1::", "224.0.0.1", "198.18.0.1"],
)
def test_blocked_ips(ip):
    assert is_blocked_ip(ip)


@pytest.mark.parametrize("ip", ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])
def test_public_ips(ip):
    assert not is_blocked_ip(ip)


@pytest.mark.parametrize(
    "url",
    [
        "ftp://example.com/",
        "file:///etc/passwd",
        "gopher://example.com",
        "http://localhost/",
        "http://foo.localhost/",
        "http://metadata.google.internal/",
        "http://127.0.0.1/",
        "http://[::1]/",
        "http://2130706433/",
        "http://0x7f000001/",
        "http://user:pass@example.com/",
        "http://example.com:22/",
        "http://169.254.169.254/latest/meta-data/",
    ],
)
def test_blocked_urls(url):
    with pytest.raises(BlockedDestination):
        parse_target(url)


def test_allowed_url():
    t = parse_target("https://api.example.com/v1/users?x=1")
    assert t.host == "api.example.com" and t.port == 443 and t.path_and_query == "/v1/users?x=1"


def test_hostname_resolving_to_private_is_blocked():
    # localtest.me-style trick: a public-looking name that resolves to loopback
    res = asyncio.run(probe(ProbeRequest(url="http://127.0.0.1.nip.io/", timeout_ms=3000)))
    assert res.ok is False
    assert res.error_type in ("blocked_destination", "dns_error")


def test_redirect_to_private_is_blocked(mock_api):
    res = asyncio.run(probe(ProbeRequest(url=f"{mock_api}/redirect-private", timeout_ms=3000)))
    assert res.ok is False
    assert res.error_type == "blocked_destination"
    assert res.redirects == ["http://169.254.169.254/latest/meta-data/"]


def test_response_size_limit(mock_api):
    res = asyncio.run(probe(ProbeRequest(url=f"{mock_api}/big", max_bytes=100_000)))
    assert res.ok and res.truncated and len(res.body) == 100_000


def test_dev_allowlist_permits_only_exact_host_port(mock_api):
    res = asyncio.run(probe(ProbeRequest(url=f"{mock_api}/users/1")))
    assert res.ok and res.status_code == 200
    port = int(mock_api.rsplit(":", 1)[1])
    res2 = asyncio.run(probe(ProbeRequest(url=f"http://127.0.0.1:{port + 1}/")))
    assert res2.error_type == "blocked_destination"
