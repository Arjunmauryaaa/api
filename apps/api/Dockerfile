# syntax=docker/dockerfile:1
# Production image for the Pulseboard API *and* the monitoring worker (same code, different command):
#   api:     uvicorn app.main:app            (default CMD)
#   worker:  python -m app.workers.runner
#   migrate: alembic upgrade heads
# Build: docker build -t pulseboard-api apps/api

# ---------- build stage: compile wheels (psycopg2, bcrypt, cryptography) in an isolated venv
FROM python:3.11-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY requirements.txt .
# pgserver (embedded Postgres) and pytest are local-development only.
RUN grep -v -E '^(pgserver|pytest)' requirements.txt | grep -v '^#' > requirements.prod.txt \
 && pip install -r requirements.prod.txt

# ---------- runtime stage: no compilers, non-root user
FROM python:3.11-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PATH="/opt/venv/bin:$PATH" APP_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app --home /app --shell /usr/sbin/nologin app
COPY --from=build /opt/venv /opt/venv
WORKDIR /app
COPY --chown=app:app alembic.ini ./
COPY --chown=app:app alembic ./alembic
COPY --chown=app:app app ./app
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/live', timeout=4).status == 200 else 1)"
ENTRYPOINT ["/usr/bin/tini", "--"]
# --proxy-headers is off on purpose: the app resolves client IPs itself from TRUSTED_PROXIES (see app/core/ratelimit.py).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log", "--no-proxy-headers"]
