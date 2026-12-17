"""Local PostgreSQL for development when Docker/PostgreSQL isn't installed.

Uses the `pgserver` package (real PostgreSQL 16 binaries) with data in <repo>/.pgdata.

    python scripts/devdb.py start     # start (or reuse) and print DATABASE_URL
    python scripts/devdb.py stop
    python scripts/devdb.py url       # print the URL of the running server

If DATABASE_URL is already set in the environment (e.g. Docker Postgres), use that instead.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PGDATA = ROOT / ".pgdata"
DBS = ("pulseboard", "pulseboard_test")


def start() -> str:
    import pgserver

    srv = pgserver.get_server(str(PGDATA), cleanup_mode=None)  # keep running after this process exits
    for db in DBS:
        exists = srv.psql(f"SELECT 1 FROM pg_database WHERE datname = '{db}';")
        if "(1 row)" not in exists:
            srv.psql(f"CREATE DATABASE {db};")
    base = srv.get_uri()  # postgresql://postgres:@127.0.0.1:PORT/postgres
    return base.rsplit("/", 1)[0].replace("postgresql://", "postgresql+psycopg2://") + "/pulseboard"


def stop() -> None:
    import pgserver

    srv = pgserver.get_server(str(PGDATA), cleanup_mode="stop")
    srv.cleanup()


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "start"
    if cmd in ("start", "url"):
        print(start())
    elif cmd == "stop":
        stop()
        print("stopped")
    else:
        print(__doc__)
        sys.exit(1)
