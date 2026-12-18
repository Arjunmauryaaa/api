"""Email/password authentication with server-side sessions (JWT in an httpOnly cookie)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user_unverified
from app.core.exceptions import AppError, bad_request, ok
from app.core.ratelimit import check as rl_check
from app.core.ratelimit import clear as rl_clear
from app.core.ratelimit import client_ip, limit
from app.core.ratelimit import record as rl_record
from app.core.security import (
    create_session_jwt,
    hash_password,
    hash_token,
    new_token,
    verify_password,
)
from app.models import EmailToken, User, UserSession, Workspace, WorkspaceMember
from app.modules.common import Schema, audit, iso, sid
from app.services.mailer import send_email, simple_html

router = APIRouter(prefix="/auth", tags=["auth"])


def _password_ok(v: str) -> str:
    if len(v) < 10:
        raise ValueError("Password must be at least 10 characters.")
    if v.lower() == v or not any(c.isdigit() for c in v):
        raise ValueError("Use at least one uppercase letter and one number.")
    return v


class SignupIn(Schema):
    full_name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(max_length=128)

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _password_ok(v)


class LoginIn(Schema):
    email: EmailStr
    password: str = Field(max_length=128)


class TokenIn(Schema):
    token: str = Field(min_length=10, max_length=200)


class EmailIn(Schema):
    email: EmailStr


class ResetIn(Schema):
    token: str = Field(min_length=10, max_length=200)
    password: str = Field(max_length=128)

    @field_validator("password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _password_ok(v)


class ProfileIn(Schema):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)


class ChangePasswordIn(Schema):
    current_password: str = Field(max_length=128)
    new_password: str = Field(max_length=128)

    @field_validator("new_password")
    @classmethod
    def _pw(cls, v: str) -> str:
        return _password_ok(v)


def user_out(db: Session, u: User) -> dict:
    memberships = db.execute(
        select(WorkspaceMember, Workspace)
        .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == u.id, Workspace.deleted_at.is_(None))
        .order_by(Workspace.created_at)
    ).all()
    return {
        "id": str(u.id),
        "email": u.email,
        "full_name": u.full_name,
        "first_name": u.full_name.split(" ")[0],
        "timezone": u.timezone,
        "email_verified": u.email_verified_at is not None,
        "two_factor_enabled": u.totp_enabled_at is not None,
        "created_at": iso(u.created_at),
        "last_workspace_id": sid(u.last_workspace_id),
        "workspaces": [{"id": str(w.id), "name": w.name, "slug": w.slug, "role": m.role} for m, w in memberships],
    }


def _issue_session(db: Session, user: User, request: Request, response: Response) -> None:
    s = get_settings()
    sess = UserSession(
        user_id=user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(hours=s.session_ttl_hours),
        user_agent=(request.headers.get("user-agent") or "")[:300],
        ip=client_ip(request),
    )
    db.add(sess)
    db.flush()
    token = create_session_jwt(str(user.id), str(sess.id), s.session_ttl_hours)
    response.set_cookie(
        s.session_cookie_name,
        token,
        max_age=s.session_ttl_hours * 3600,
        httponly=True,
        secure=s.cookie_secure,
        samesite="lax",
        path="/",
    )


def _send_token_email(db: Session, user: User, purpose: str) -> None:
    s = get_settings()
    db.execute(
        update(EmailToken)
        .where(EmailToken.user_id == user.id, EmailToken.purpose == purpose, EmailToken.used_at.is_(None))
        .values(used_at=datetime.now(timezone.utc))
    )
    token = new_token()
    hours = 48 if purpose == "verify_email" else 1
    db.add(
        EmailToken(
            user_id=user.id,
            purpose=purpose,
            token_hash=hash_token(token),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=hours),
        )
    )
    if purpose == "verify_email":
        link = f"{s.public_web_url}/verify-email?token={token}"
        lines = [f"Hi {user.full_name.split(' ')[0]},", "Confirm your email address to start monitoring your APIs."]
        send_email(db, user.email, f"Verify your email for {s.app_name}", "\n".join(lines) + f"\n\n{link}",
                   simple_html("Verify your email", lines, ("Verify email", link)), category="auth")
    else:
        link = f"{s.public_web_url}/reset-password?token={token}"
        lines = ["We received a request to reset your password.", "This link expires in 1 hour. If you didn't ask, ignore this email."]
        send_email(db, user.email, f"Reset your {s.app_name} password", "\n".join(lines) + f"\n\n{link}",
                   simple_html("Reset your password", lines, ("Choose a new password", link)), category="auth")


def _consume(db: Session, token: str, purpose: str) -> EmailToken:
    row = db.execute(select(EmailToken).where(EmailToken.token_hash == hash_token(token))).scalar_one_or_none()
    if row is None or row.purpose != purpose or row.used_at is not None or row.expires_at < datetime.now(timezone.utc):
        raise bad_request("INVALID_TOKEN", "This link is invalid or has expired.")
    row.used_at = datetime.now(timezone.utc)
    return row


@router.post("/signup")
def signup(body: SignupIn, request: Request, response: Response, db: Session = Depends(get_db)):
    limit(request, "signup", 10, 3600)
    email = body.email.lower()
    if db.execute(select(User.id).where(User.email == email)).first():
        raise AppError(409, "EMAIL_TAKEN", "An account with this email already exists. Try signing in.")
    user = User(email=email, full_name=body.full_name, password_hash=hash_password(body.password))
    if not get_settings().require_email_verification:
        user.email_verified_at = datetime.now(timezone.utc)
    db.add(user)
    db.flush()
    if get_settings().require_email_verification:
        _send_token_email(db, user, "verify_email")
    _issue_session(db, user, request, response)
    audit(db, None, user.id, "user.signup", "user", user.id, f"{email} signed up")
    db.commit()
    return ok(user_out(db, user), "Account created. Check your email to verify your address.")


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    # Only FAILED attempts count, per account+IP (so one office NAT can't lock everyone out and an attacker
    # can't lock a victim out from other networks), with a higher per-IP ceiling and a per-account cap
    # against distributed guessing.
    email = body.email.lower()
    ip = client_ip(request)
    fail_keys = ((f"login-fail:{email}:{ip}", 10, 900), (f"login-fail-ip:{ip}", 50, 900), (f"login-fail-acct:{email}", 100, 3600))
    for key, cap, window in fail_keys:
        rl_check(key, cap, window)
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if user is None or user.deleted_at is not None or not verify_password(body.password, user.password_hash):
        for key, _cap, window in fail_keys:
            rl_record(key, window)
        raise AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.")
    rl_clear(fail_keys[0][0])
    if user.totp_enabled_at is not None:
        # Password OK, second factor still needed: no session yet, only a short-lived signed challenge.
        return ok({"two_factor_required": True, "challenge": _twofa_challenge(user)})
    _issue_session(db, user, request, response)
    db.commit()
    return ok(user_out(db, user))


# ---------------------------------------------------------------- two-factor login step
class TwoFactorLoginIn(Schema):
    challenge: str = Field(min_length=20, max_length=1000)
    code: str = Field(min_length=6, max_length=20)


def _pw_fingerprint(user: User) -> str:
    # ties the challenge to the current password: a password reset invalidates outstanding challenges
    return hash_token("2fa:" + user.password_hash)[:20]


def _twofa_challenge(user: User) -> str:
    import jwt

    now = datetime.now(timezone.utc)
    claims = {"sub": str(user.id), "purpose": "login-2fa", "pwf": _pw_fingerprint(user), "iat": now, "exp": now + timedelta(minutes=5)}
    return jwt.encode(claims, get_settings().secret_key, algorithm="HS256")


@router.post("/login/2fa")
def login_2fa(body: TwoFactorLoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    import uuid as _uuid

    import jwt

    from app.modules.account import check_second_factor

    limit(request, "login-2fa", 20, 300)
    expired = AppError(401, "CHALLENGE_EXPIRED", "Your sign-in timed out. Enter your email and password again.")
    try:
        claims = jwt.decode(body.challenge, get_settings().secret_key, algorithms=["HS256"])
        user = db.get(User, _uuid.UUID(claims["sub"])) if claims.get("purpose") == "login-2fa" else None
    except (jwt.PyJWTError, KeyError, ValueError):
        raise expired
    if user is None or user.deleted_at is not None or user.totp_enabled_at is None or claims.get("pwf") != _pw_fingerprint(user):
        raise expired
    if not check_second_factor(db, user, body.code):
        db.commit()
        raise AppError(400, "INVALID_CODE", "That code didn't work. Try the newest code from your authenticator app, or a recovery code.")
    _issue_session(db, user, request, response)
    db.commit()
    return ok(user_out(db, user))


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    from app.core.deps import get_optional_user

    user = get_optional_user(request, db)
    sid_ = getattr(request.state, "session_id", None)
    if user and sid_:
        sess = db.get(UserSession, sid_)
        if sess:
            sess.revoked_at = datetime.now(timezone.utc)
            db.commit()
    response.delete_cookie(get_settings().session_cookie_name, path="/")
    return ok(None, "Signed out.")


@router.get("/me")
def me(user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    return ok(user_out(db, user))


@router.patch("/me")
def update_me(body: ProfileIn, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    if body.full_name is not None:
        user.full_name = body.full_name
    if body.timezone is not None:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(body.timezone)
        except (ZoneInfoNotFoundError, ValueError):
            raise bad_request("INVALID_TIMEZONE", "Unknown time zone.")
        user.timezone = body.timezone
    db.commit()
    return ok(user_out(db, user), "Profile updated.")


@router.post("/change-password")
def change_password(body: ChangePasswordIn, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "change-pw", 10, 600)
    if not verify_password(body.current_password, user.password_hash):
        raise AppError(400, "INVALID_CREDENTIALS", "Current password is incorrect.")
    user.password_hash = hash_password(body.new_password)
    current = getattr(request.state, "session_id", None)
    db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None), UserSession.id != current)
        .values(revoked_at=datetime.now(timezone.utc))
    )
    db.commit()
    return ok(None, "Password changed. Other sessions were signed out.")


@router.post("/verify-email")
def verify_email(body: TokenIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "verify-email", 30, 600)  # tokens are unguessable; this just stops brute-force noise
    row = _consume(db, body.token, "verify_email")
    user = db.get(User, row.user_id)
    if user and user.email_verified_at is None:
        user.email_verified_at = datetime.now(timezone.utc)
    db.commit()
    return ok({"email_verified": True}, "Email verified.")


@router.post("/resend-verification")
def resend_verification(request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "resend", 5, 3600)
    if user.email_verified_at:
        return ok(None, "Your email is already verified.")
    _send_token_email(db, user, "verify_email")
    db.commit()
    return ok(None, "Verification email sent.")


@router.post("/forgot-password")
def forgot_password(body: EmailIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "forgot", 5, 3600)
    user = db.execute(select(User).where(User.email == body.email.lower())).scalar_one_or_none()
    if user and user.deleted_at is None:
        _send_token_email(db, user, "reset_password")
        db.commit()
    # Same response either way: no account enumeration.
    return ok(None, "If an account exists for that email, a reset link is on its way.")


@router.post("/reset-password")
def reset_password(body: ResetIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "reset-password", 10, 600)
    row = _consume(db, body.token, "reset_password")
    user = db.get(User, row.user_id)
    if user is None:
        raise bad_request("INVALID_TOKEN", "This link is invalid or has expired.")
    user.password_hash = hash_password(body.password)
    if user.email_verified_at is None:
        user.email_verified_at = datetime.now(timezone.utc)  # they proved mailbox ownership
    db.execute(
        update(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).values(
            revoked_at=datetime.now(timezone.utc)
        )
    )
    db.commit()
    return ok(None, "Password updated. Please sign in.")
