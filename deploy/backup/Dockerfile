# Backup sidecar: runs scripts/backup_db.sh every BACKUP_INTERVAL_SECONDS (default 24h).
FROM postgres:16-alpine
RUN apk add --no-cache bash aws-cli tini
COPY scripts/backup_db.sh scripts/restore_db.sh /usr/local/bin/
COPY deploy/backup/loop.sh /usr/local/bin/backup-loop.sh
RUN chmod +x /usr/local/bin/*.sh
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["/usr/local/bin/backup-loop.sh"]
