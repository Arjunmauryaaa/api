"""Time-based one-time passwords (RFC 6238 / RFC 4226), stdlib only.

HMAC-SHA1, 6 digits, 30-second steps: the defaults every authenticator app supports.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote, urlencode

STEP_SECONDS = 30
DIGITS = 6


def generate_secret(nbytes: int = 20) -> str:
    """Random base32 secret (160 bits, as RFC 4226 recommends), without padding."""
    return base64.b32encode(secrets.token_bytes(nbytes)).decode().rstrip("=")


def _key(secret: str) -> bytes:
    s = secret.strip().replace(" ", "").upper()
    return base64.b32decode(s + "=" * (-len(s) % 8))


def hotp(secret: str, counter: int, digits: int = DIGITS) -> str:
    mac = hmac.new(_key(secret), struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = mac[-1] & 0x0F
    code = struct.unpack(">I", mac[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code % (10**digits)).zfill(digits)


def step_at(ts: float | None = None) -> int:
    return int((time.time() if ts is None else ts) // STEP_SECONDS)


def totp(secret: str, ts: float | None = None) -> str:
    return hotp(secret, step_at(ts))


def verify(secret: str, code: str, ts: float | None = None, window: int = 1, last_step: int | None = None) -> int | None:
    """Return the matched time step (accepting ±`window` steps for clock drift), or None.

    A step at or before `last_step` is rejected so an accepted code can't be replayed.
    """
    code = (code or "").strip().replace(" ", "")
    if len(code) != DIGITS or not code.isdigit():
        return None
    now = step_at(ts)
    matched = None
    for step in range(now - window, now + window + 1):
        # compare every candidate (constant work regardless of which one matches)
        if hmac.compare_digest(hotp(secret, step), code) and matched is None:
            matched = step
    if matched is None or (last_step is not None and matched <= last_step):
        return None
    return matched


def provisioning_uri(secret: str, account: str, issuer: str) -> str:
    label = quote(f"{issuer}:{account}", safe="@:")
    params = urlencode({"secret": secret, "issuer": issuer, "algorithm": "SHA1", "digits": DIGITS, "period": STEP_SECONDS})
    return f"otpauth://totp/{label}?{params}"


# ---------- recovery codes ----------
_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o/1/l/i


def new_recovery_codes(n: int = 10) -> list[str]:
    out = []
    for _ in range(n):
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(10))
        out.append(f"{raw[:5]}-{raw[5:]}")
    return out


def normalize_recovery_code(code: str) -> str:
    return "".join(c for c in (code or "").lower() if c.isalnum())


def hash_recovery_code(code: str) -> str:
    return hashlib.sha256(("rc:" + normalize_recovery_code(code)).encode()).hexdigest()
