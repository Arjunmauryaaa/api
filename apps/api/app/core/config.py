"""Central application configuration, loaded from environment variables / .env."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(API_ROOT.parent.parent / ".env"), str(API_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field("development", description="development | test | production")
    app_name: str = "Pulseboard"
    debug: bool = False

    database_url: str = "postgresql+psycopg2://postgres:postgres@127.0.0.1:5432/pulseboard"

    # Security
    secret_key: str = "dev-insecure-change-me-0123456789abcdef"
    encryption_key: str = ""  # Fernet key (urlsafe base64, 32 bytes). Required in production.
    session_cookie_name: str = "pb_session"
    session_ttl_hours: int = 24 * 7
    cookie_secure: bool = False

    # URLs
    public_web_url: str = "http://localhost:3000"
    cors_origins: str = "http://localhost:3000"

    # Email
    email_from: str = "Pulseboard <alerts@pulseboard.local>"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_starttls: bool = True
    require_email_verification: bool = True

    # Monitoring engine
    worker_concurrency: int = 10
    scheduler_tick_seconds: float = 3.0
    job_lease_seconds: int = 90
    retry_delay_seconds: int = 20
    probe_max_timeout_ms: int = 30000
    probe_max_response_bytes: int = 1_048_576
    probe_max_redirects: int = 5
    probe_allowed_ports: str = "80,443,8000,8008,8080,8081,8443,8888,3000,5000,9000"
    # Development-only escape hatch: exact host:port pairs that may resolve to private IPs.
    ssrf_dev_allowlist: str = ""
    monitoring_region: str = "Single region (primary)"
    # Check location of this worker process (CHECK_REGION). Run the same image with another value, pointed at the
    # same database, to confirm failures from a second location. See docs/check-locations.md.
    check_region: str = "primary"
    confirm_delay_seconds: int = 25  # local re-check delay when no other location is available
    ci_runs_per_minute: int = 10
    store_response_excerpt: bool = True
    response_excerpt_bytes: int = 4096

    # Public tools
    public_probe_rate_per_minute: int = 12
    public_probe_max_timeout_ms: int = 10000
    public_probe_max_response_bytes: int = 262_144

    # Agency features: chat alert channels, SMS/WhatsApp (Twilio), status-page custom domains
    telegram_api_base: str = "https://api.telegram.org"
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""  # E.164 sender for SMS, e.g. +15005550006
    twilio_whatsapp_from: str = ""  # e.g. +14155238886 (Twilio sandbox / approved WhatsApp sender)
    twilio_api_base: str = "https://api.twilio.com"
    # Host that client status-page domains CNAME to (defaults to the host of PUBLIC_WEB_URL)
    status_cname_target: str = ""

    # Billing
    payment_provider: str = "sandbox"
    payment_webhook_secret: str = "whsec_dev_change_me"
    billing_grace_days: int = 7
    # Production escape hatch: launch without a real payment provider (sandbox routes stay disabled).
    allow_sandbox_billing: bool = False
    # Real providers (PAYMENT_PROVIDER=stripe|razorpay). Price/plan ids per plan + cycle, created in the provider dashboard.
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_developer_monthly: str = ""
    stripe_price_developer_annual: str = ""
    stripe_price_agency_monthly: str = ""
    stripe_price_agency_annual: str = ""
    stripe_price_agency_pro_monthly: str = ""
    stripe_price_agency_pro_annual: str = ""
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    razorpay_plan_developer_monthly: str = ""
    razorpay_plan_developer_annual: str = ""
    razorpay_plan_agency_monthly: str = ""
    razorpay_plan_agency_annual: str = ""
    razorpay_plan_agency_pro_monthly: str = ""
    razorpay_plan_agency_pro_annual: str = ""
    # Soft-deleted accounts/workspaces are purged by the worker after this many days.
    account_purge_days: int = 7
    # Seller details printed on invoice PDFs (your legal entity; GSTIN in India / VAT id in the EU).
    invoice_seller_name: str = "Pulseboard"
    invoice_seller_address: str = ""
    invoice_seller_tax_id: str = ""
    # Inbox for contact-form messages and the address shown for support. Empty = EMAIL_FROM.
    support_email: str = ""

    # Email delivery provider: smtp | resend | postmark | dev. Empty = smtp when SMTP_HOST is set, else dev.
    email_provider: str = ""
    email_reply_to: str = ""
    resend_api_key: str = ""
    postmark_server_token: str = ""
    postmark_message_stream: str = "outbound"

    # Observability
    sentry_dsn: str = ""
    sentry_environment: str = ""
    sentry_traces_sample_rate: float = 0.0
    log_format: str = ""  # json | text. Empty = json in production, text elsewhere.
    log_level: str = "INFO"
    worker_heartbeat_max_age_seconds: int = 120

    # Reverse proxies whose X-Forwarded-For is trusted for client IPs (CIDRs, comma separated; "*" = any).
    trusted_proxies: str = "127.0.0.1/32,::1/128"
    # Rate-limit storage: memory | postgres | redis. Empty = redis when REDIS_URL is set, else memory.
    rate_limit_backend: str = ""
    redis_url: str = ""

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.app_env == "production":
            problems = production_problems(self)
            if problems:
                raise UnsafeProductionConfig(problems)
        return self

    @property
    def resolved_email_provider(self) -> str:
        p = self.email_provider.strip().lower()
        if p:
            return p
        return "smtp" if self.smtp_host else "dev"

    @property
    def json_logs(self) -> bool:
        fmt = self.log_format.strip().lower()
        return fmt == "json" if fmt else self.app_env == "production"

    @property
    def allowed_ports(self) -> set[int]:
        return {int(p) for p in self.probe_allowed_ports.split(",") if p.strip()}

    @property
    def dev_allowlist(self) -> set[str]:
        return {h.strip().lower() for h in self.ssrf_dev_allowlist.split(",") if h.strip()}

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


class UnsafeProductionConfig(RuntimeError):
    """Raised (not wrapped by pydantic) when APP_ENV=production but the configuration is unsafe."""

    def __init__(self, problems: list[str]):
        self.problems = problems
        lines = "\n".join(f"  - {p}" for p in problems)
        super().__init__(
            f"Refusing to start: APP_ENV=production but the configuration is unsafe ({len(problems)} problem(s)):\n"
            f"{lines}\nFix these environment variables (see docs/deploy.md) and start again."
        )


_DEFAULT_SECRET_MARKERS = ("dev-", "change-me", "change_me", "changeme", "test-", "generate-with", "whsec_dev")


def _weak(value: str, min_len: int) -> bool:
    v = value.strip()
    return not v or len(v) < min_len or any(m in v.lower() for m in _DEFAULT_SECRET_MARKERS)


def _payment_problems(s: "Settings") -> list[str]:
    provider = s.payment_provider.strip().lower()
    if provider == "sandbox":
        return []
    if provider not in ("stripe", "razorpay"):
        return [f"PAYMENT_PROVIDER={provider!r} is unknown (use stripe, razorpay or sandbox)"]
    need = (
        ["stripe_secret_key", "stripe_webhook_secret"]
        if provider == "stripe"
        else ["razorpay_key_id", "razorpay_key_secret", "razorpay_webhook_secret"]
    )
    kind = "price" if provider == "stripe" else "plan"
    need += [f"{provider}_{kind}_{plan}_{cycle}" for plan in ("developer", "agency", "agency_pro") for cycle in ("monthly", "annual")]
    missing = [n.upper() for n in need if not str(getattr(s, n, "")).strip()]
    return [f"PAYMENT_PROVIDER={provider} requires {', '.join(missing)}"] if missing else []


def production_problems(s: "Settings") -> list[str]:
    """Everything that makes a production configuration unsafe, as human-readable lines."""
    problems: list[str] = []
    if _weak(s.secret_key, 32):
        problems.append("SECRET_KEY (session/JWT signing) is empty, a default, or shorter than 32 characters")
    if not s.encryption_key.strip():
        problems.append("ENCRYPTION_KEY (Fernet key for stored credentials) is empty")
    else:
        try:
            from cryptography.fernet import Fernet

            Fernet(s.encryption_key.strip().encode())
        except Exception:  # noqa: BLE001
            problems.append("ENCRYPTION_KEY is not a valid Fernet key (generate one with Fernet.generate_key())")
    if _weak(s.payment_webhook_secret, 16):
        problems.append("PAYMENT_WEBHOOK_SECRET is empty, a default, or shorter than 16 characters")
    if not s.cookie_secure:
        problems.append("COOKIE_SECURE must be true (session cookies must only travel over HTTPS)")
    if s.ssrf_dev_allowlist.strip():
        problems.append("SSRF_DEV_ALLOWLIST must be empty (it lets monitors reach private IPs such as 127.0.0.1:8099)")
    if s.payment_provider.strip().lower() == "sandbox" and not s.allow_sandbox_billing:
        problems.append("PAYMENT_PROVIDER=sandbox is not allowed (set ALLOW_SANDBOX_BILLING=1 to launch with billing disabled)")
    problems += _payment_problems(s)
    provider = s.resolved_email_provider
    if provider == "dev":
        problems.append("No email provider: set EMAIL_PROVIDER=smtp|resend|postmark and its credentials")
    elif provider == "smtp" and not s.smtp_host.strip():
        problems.append("EMAIL_PROVIDER=smtp requires SMTP_HOST (and usually SMTP_USER / SMTP_PASSWORD)")
    elif provider == "resend" and not s.resend_api_key.strip():
        problems.append("EMAIL_PROVIDER=resend requires RESEND_API_KEY")
    elif provider == "postmark" and not s.postmark_server_token.strip():
        problems.append("EMAIL_PROVIDER=postmark requires POSTMARK_SERVER_TOKEN")
    elif provider not in ("smtp", "resend", "postmark"):
        problems.append(f"EMAIL_PROVIDER={provider!r} is unknown (use smtp, resend or postmark)")
    if not s.email_from.strip() or s.email_from.strip().lower().endswith((".local", ".local>")):
        problems.append("EMAIL_FROM must be an address on your verified sending domain (e.g. Pulseboard <alerts@yourdomain.com>)")
    if not s.public_web_url.startswith("https://"):
        problems.append("PUBLIC_WEB_URL must be your https:// site URL")
    bad_origins = [o for o in s.cors_origin_list if o == "*" or not o.startswith("https://") or "localhost" in o]
    if not s.cors_origin_list or bad_origins:
        problems.append("CORS_ORIGINS must list only your https:// web origin(s) (no *, http:// or localhost)")
    if s.debug:
        problems.append("DEBUG must be false")
    rl = (s.rate_limit_backend.strip().lower() or ("redis" if s.redis_url else "memory"))
    if rl not in ("memory", "postgres", "redis"):
        problems.append(f"RATE_LIMIT_BACKEND={rl!r} is unknown (use memory, postgres or redis)")
    elif rl == "redis" and not s.redis_url.strip():
        problems.append("RATE_LIMIT_BACKEND=redis requires REDIS_URL")
    return problems


@lru_cache
def get_settings() -> Settings:
    try:
        return Settings()
    except UnsafeProductionConfig as exc:
        import sys

        print(f"\n{exc}\n", file=sys.stderr, flush=True)
        raise SystemExit(1) from None
