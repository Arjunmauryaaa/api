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
    store_response_excerpt: bool = True
    response_excerpt_bytes: int = 4096

    # Public tools
    public_probe_rate_per_minute: int = 12
    public_probe_max_timeout_ms: int = 10000
    public_probe_max_response_bytes: int = 262_144

    # Billing
    payment_provider: str = "sandbox"
    payment_webhook_secret: str = "whsec_dev_change_me"
    billing_grace_days: int = 7

    @model_validator(mode="after")
    def _production_guards(self) -> "Settings":
        if self.app_env == "production":
            problems = []
            if self.secret_key.startswith("dev-") or len(self.secret_key) < 32:
                problems.append("SECRET_KEY must be a strong random value")
            if not self.encryption_key:
                problems.append("ENCRYPTION_KEY is required")
            if self.ssrf_dev_allowlist:
                problems.append("SSRF_DEV_ALLOWLIST must be empty in production")
            if self.payment_provider == "sandbox":
                problems.append("PAYMENT_PROVIDER=sandbox is not allowed in production")
            if not self.cookie_secure:
                problems.append("COOKIE_SECURE must be true in production")
            if problems:
                raise ValueError("Unsafe production configuration: " + "; ".join(problems))
        return self

    @property
    def allowed_ports(self) -> set[int]:
        return {int(p) for p in self.probe_allowed_ports.split(",") if p.strip()}

    @property
    def dev_allowlist(self) -> set[str]:
        return {h.strip().lower() for h in self.ssrf_dev_allowlist.split(",") if h.strip()}

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
