#!/usr/bin/env bash
# Pulseboard database backup: pg_dump (custom format) -> gzip -> BACKUP_DIR, prune old files, optional S3 copy.
#
# Connection: standard libpq variables (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE) or DATABASE_URL.
# Options (environment variables):
#   BACKUP_DIR          where dumps are written                 (default ./backups)
#   BACKUP_KEEP_DAYS    delete local dumps older than N days    (default 14)
#   BACKUP_S3_URI       e.g. s3://my-bucket/pulseboard         (optional; needs aws-cli)
#   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_DEFAULT_REGION   standard aws-cli credentials
#   AWS_ENDPOINT_URL    for S3-compatible storage (Cloudflare R2, Backblaze B2, Wasabi, DO Spaces)
#
# Usage:
#   scripts/backup_db.sh
#   docker compose -f docker-compose.prod.yml exec backup backup_db.sh     # on the VPS
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

# Accept DATABASE_URL in SQLAlchemy form (postgresql+psycopg2://...) as well as plain postgres URLs.
CONN=()
if [[ -z "${PGHOST:-}" && -n "${DATABASE_URL:-}" ]]; then
  CONN=(--dbname="${DATABASE_URL/postgresql+psycopg2:/postgresql:}")
fi
NAME="${PGDATABASE:-pulseboard}"
FILE="${BACKUP_DIR}/${NAME}-${STAMP}.dump.gz"

mkdir -p "$BACKUP_DIR"
echo "[backup] dumping ${NAME} -> ${FILE}"
# Custom format (-Fc) restores with pg_restore and supports selective/parallel restore.
pg_dump "${CONN[@]}" --format=custom --no-owner --no-privileges | gzip -6 > "${FILE}.partial"
mv "${FILE}.partial" "$FILE"
# Integrity check: the gzip stream must be valid and the archive must list its table of contents.
gzip -t "$FILE"
CHECK="$(mktemp)"
trap 'rm -f "$CHECK"' EXIT
gunzip -c "$FILE" > "$CHECK"
pg_restore --list "$CHECK" > /dev/null
echo "[backup] ok ($(du -h "$FILE" | cut -f1))"

if [[ -n "${BACKUP_S3_URI:-}" ]]; then
  if ! command -v aws > /dev/null; then
    echo "[backup] BACKUP_S3_URI is set but aws-cli is not installed" >&2
    exit 1
  fi
  EXTRA=()
  [[ -n "${AWS_ENDPOINT_URL:-}" ]] && EXTRA=(--endpoint-url "$AWS_ENDPOINT_URL")
  aws "${EXTRA[@]}" s3 cp "$FILE" "${BACKUP_S3_URI%/}/$(basename "$FILE")" --only-show-errors
  echo "[backup] uploaded to ${BACKUP_S3_URI%/}/$(basename "$FILE")"
  # Remote retention: configure a lifecycle rule on the bucket (e.g. expire after 30 days).
fi

find "$BACKUP_DIR" -maxdepth 1 -name "*.dump.gz" -type f -mtime +"$KEEP_DAYS" -print -delete | sed 's/^/[backup] pruned /' || true
