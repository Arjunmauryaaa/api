#!/usr/bin/env bash
# Run a backup on start, then every BACKUP_INTERVAL_SECONDS. Failures are logged and retried next cycle.
set -u
interval="${BACKUP_INTERVAL_SECONDS:-86400}"
while true; do
  /usr/local/bin/backup_db.sh || echo "[backup] FAILED at $(date -u +%FT%TZ)" >&2
  sleep "$interval"
done
