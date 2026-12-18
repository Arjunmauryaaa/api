#!/usr/bin/env bash
# Restore a Pulseboard backup made by scripts/backup_db.sh.
#
#   scripts/restore_db.sh backups/pulseboard-20270101T030000Z.dump.gz
#   scripts/restore_db.sh s3://my-bucket/pulseboard/pulseboard-20270101T030000Z.dump.gz
#
# Connection: PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE or DATABASE_URL (same as backup_db.sh).
# DANGER: drops and recreates every object in the target database. Stop api + worker first:
#   docker compose -f docker-compose.prod.yml stop api worker
# Set RESTORE_CONFIRM=yes to skip the interactive prompt (CI / scripted drills).
set -euo pipefail

SRC="${1:?usage: restore_db.sh <file.dump.gz | s3://...>}"
CONN=()
if [[ -z "${PGHOST:-}" && -n "${DATABASE_URL:-}" ]]; then
  CONN=(--dbname="${DATABASE_URL/postgresql+psycopg2:/postgresql:}")
else
  CONN=(--dbname="${PGDATABASE:-pulseboard}")
fi

TMP="$(mktemp)"
DUMP="$(mktemp)"
trap 'rm -f "$TMP" "$DUMP"' EXIT
if [[ "$SRC" == s3://* ]]; then
  EXTRA=()
  [[ -n "${AWS_ENDPOINT_URL:-}" ]] && EXTRA=(--endpoint-url "$AWS_ENDPOINT_URL")
  aws "${EXTRA[@]}" s3 cp "$SRC" "$TMP" --only-show-errors
  SRC="$TMP"
fi
[[ -f "$SRC" ]] || { echo "no such file: $SRC" >&2; exit 1; }

gunzip -c "$SRC" > "$DUMP" && pg_restore --list "$DUMP" > /dev/null || { echo "not a valid backup: $SRC" >&2; exit 1; }

if [[ "${RESTORE_CONFIRM:-}" != "yes" ]]; then
  read -r -p "This REPLACES the contents of database '${PGDATABASE:-from DATABASE_URL}' on '${PGHOST:-DATABASE_URL host}'. Type 'restore' to continue: " ans
  [[ "$ans" == "restore" ]] || { echo "aborted"; exit 1; }
fi

echo "[restore] restoring $SRC"
pg_restore "${CONN[@]}" --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error "$DUMP"
echo "[restore] done. Run migrations (alembic upgrade heads) if this backup is older than the running code, then start api + worker."
