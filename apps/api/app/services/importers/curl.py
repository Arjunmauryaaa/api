"""One or many cURL commands (bash `\\` or Windows cmd `^` continuations)."""
from __future__ import annotations

import re
import shlex
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from app.services.importers.base import AuthScheme, EndpointCandidate, ImportFailed, ParseResult, name_from_url, origin_of, slug, split_headers

_DATA_FLAGS = {"-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode"}
_IGNORED_WITH_ARG = {"-o", "--output", "-m", "--max-time", "--connect-timeout", "-w", "--write-out", "--retry", "-x", "--proxy",
                     "--cacert", "--cert", "--key", "-E", "-c", "--cookie-jar", "-T", "--upload-file", "-F", "--form"}


def split_commands(text: str) -> list[str]:
    return _split(text)[0]


def _split(text: str) -> tuple[list[str], list[str]]:
    """Return (curl commands, other lines). Lines that follow a curl command only count as part of it
    when they look like its continuation (a flag or a quoted argument); anything else, such as a pasted
    list of links next to the commands, is handed back so the caller can read it as plain text."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    # join continuations: trailing \ (bash), ^ (cmd) or ` (PowerShell)
    text = re.sub(r"[ \t]*(\\|\^|`)[ \t]*\n", " ", text)
    commands: list[str] = []
    other: list[str] = []
    cur: list[str] = []
    for line in text.split("\n"):
        stripped = line.strip()
        if re.match(r"^(\$\s*)?curl(\.exe)?\s", stripped, re.I):
            if cur:
                commands.append(" ".join(cur))
            cur = [re.sub(r"^\$\s*", "", stripped)]
        elif cur and stripped and re.match(r"""^(-|'|")""", stripped) and not re.match(r"^-\s", stripped):
            cur.append(stripped)
        else:
            if cur:
                commands.append(" ".join(cur))
                cur = []
            if stripped and not stripped.startswith("#"):
                other.append(stripped)
    if cur:
        commands.append(" ".join(cur))
    return commands, other


def _tokens(cmd: str) -> list[str]:
    if '^"' in cmd or "^^" in cmd:  # "Copy as cURL (cmd)" escaping
        cmd = re.sub(r"\^(.)", r"\1", cmd)
    try:
        return shlex.split(cmd, posix=True)
    except ValueError:
        try:
            return shlex.split(cmd + '"', posix=True)
        except ValueError:
            return cmd.split()


def parse_command(cmd: str, idx: int, result: ParseResult) -> EndpointCandidate | None:
    toks = _tokens(cmd)
    if not toks:
        return None
    url = None
    method = None
    headers: list[tuple[str, str]] = []
    data: list[str] = []
    user = None
    get_mode = head = False
    insecure = cookies = False
    i = 1
    while i < len(toks):
        t = toks[i]
        nxt = toks[i + 1] if i + 1 < len(toks) else None

        def take() -> str | None:
            nonlocal i
            i += 1
            return nxt

        if t in ("-X", "--request"):
            method = (take() or "GET").upper()
        elif t.startswith("-X") and len(t) > 2:
            method = t[2:].upper()
        elif t in ("-H", "--header"):
            h = take() or ""
            n, _, v = h.partition(":")
            headers.append((n.strip(), v.strip()))
        elif t.startswith("-H") and len(t) > 2:
            n, _, v = t[2:].partition(":")
            headers.append((n.strip(), v.strip()))
        elif t in _DATA_FLAGS:
            data.append(take() or "")
        elif t.startswith("--data") and "=" in t:
            data.append(t.split("=", 1)[1])
        elif t.startswith("-d") and len(t) > 2:
            data.append(t[2:])
        elif t == "--json":
            data.append(take() or "")
            headers.append(("Content-Type", "application/json"))
            headers.append(("Accept", "application/json"))
        elif t in ("-u", "--user"):
            user = take()
        elif t == "--url":
            url = take()
        elif t in ("-G", "--get"):
            get_mode = True
        elif t in ("-I", "--head"):
            head = True
        elif t in ("-k", "--insecure"):
            insecure = True
        elif t in ("-b", "--cookie"):
            take()
            cookies = True
        elif t in ("-A", "--user-agent", "-e", "--referer"):
            take()
        elif t in _IGNORED_WITH_ARG:
            take()
        elif t.startswith("-"):
            pass  # flags without arguments: --compressed, -L, -s, -v, ...
        elif url is None:
            url = t
        i += 1
    if not url:
        return None
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url.lstrip("/")
    body = "&".join(data) if data else None
    if head:
        method = "HEAD"
    if get_mode and body:
        url = url + ("&" if "?" in url else "?") + body
        body = None
    method = method or ("POST" if body else "GET")
    p = urlsplit(url)
    cand = EndpointCandidate(key=slug(f"curl-{idx}-{method}-{p.path}"), name=name_from_url(method, url), method=method,
                             url_template=urlunsplit((p.scheme, p.netloc, p.path, "", "")))
    cand.query = [{"name": k, "value": v} for k, v in parse_qsl(p.query, keep_blank_values=True)][:50]
    if body is not None:
        cand.body = body[:100_000]
        stripped = body.lstrip()
        cand.content_type = "application/json" if stripped.startswith(("{", "[")) else "application/x-www-form-urlencoded"
    split_headers(headers, result, cand, f"command {idx}", f"curl{idx}")
    if user and cand.auth_scheme_id is None:
        u, _, pw = user.partition(":")
        sid = result.add_scheme(AuthScheme(id=f"basic:curl{idx}", type="basic", source=f"command {idx}"), {"username": u, "password": pw})
        cand.auth_scheme_id, cand.auth_type, cand.auth_source = sid, "basic", f"command {idx}"
    if insecure:
        cand.warnings.append("This command skipped certificate checks (-k). Pulseboard always checks certificates.")
    if cookies:
        cand.warnings.append("Browser cookies were removed for safety.")
    origin = origin_of(url)
    cand.base_url = origin
    result.add_base(origin)
    return cand


def parse(text: str) -> ParseResult:
    result = ParseResult(format="curl", title="cURL commands")
    commands, other = _split(text)
    if not commands:
        raise ImportFailed("NO_ENDPOINTS", "We couldn't find any cURL commands. Each command should start with “curl”.")
    for i, cmd in enumerate(commands, 1):
        c = parse_command(cmd, i, result)
        if c:
            result.candidates.append(c)
        else:
            result.warnings.append(f"Command {i} has no web address and was skipped.")
            result.skipped += 1
    n_curl = len(result.candidates)
    if other:
        # links pasted alongside the commands ("Health -> https://...", "GET https://...")
        from app.services.importers import tabular

        extra = tabular.parse_text("\n".join(other))
        seen = {(c.method.upper(), c.url_template) for c in result.candidates}
        for c in extra.candidates:
            if (c.method.upper(), c.url_template) in seen:
                continue
            seen.add((c.method.upper(), c.url_template))
            c.key = f"link-{len(result.candidates) + 1}"
            result.candidates.append(c)
        for name, v in extra.variables.items():
            result.variables.setdefault(name, v)
    if len(commands) == 1 and len(result.candidates) == 1:
        result.title = result.candidates[0].name
    elif len(result.candidates) > n_curl:
        result.title = f"{n_curl} cURL commands and {len(result.candidates) - n_curl} links"
    else:
        result.title = f"{len(result.candidates)} cURL commands"
    return result
