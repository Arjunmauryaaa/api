"""Docker HEALTHCHECK for the worker container: exit 0 if this host's worker heartbeat is fresh.

    python -m app.workers.healthcheck
"""
from __future__ import annotations

import socket
import sys
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select


def main() -> int:
    from app.core.config import get_settings
    from app.core.database import SessionLocal
    from app.models import WorkerHeartbeat

    max_age = timedelta(seconds=get_settings().worker_heartbeat_max_age_seconds)
    db = SessionLocal()
    try:
        last = db.execute(
            select(func.max(WorkerHeartbeat.last_seen)).where(WorkerHeartbeat.worker_id.like(f"{socket.gethostname()}-%"))
        ).scalar_one()
    except Exception as exc:  # noqa: BLE001
        print(f"unhealthy: {exc.__class__.__name__}", file=sys.stderr)
        return 1
    finally:
        db.close()
    if last is None or datetime.now(timezone.utc) - last > max_age:
        print(f"unhealthy: last heartbeat {last}", file=sys.stderr)
        return 1
    print(f"healthy: last heartbeat {last.isoformat()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
