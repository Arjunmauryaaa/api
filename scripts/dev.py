"""Start the whole platform locally with one command.

    python scripts/dev.py            # DB + migrations + API + worker + sample API + web
    python scripts/dev.py --no-web   # backend only

Services:
    Web (Next.js)          http://localhost:3000
    API (FastAPI)          http://127.0.0.1:8000/api/v1/docs
    Monitoring worker      scheduler + checks + notifications (separate process)
    Sample API             http://127.0.0.1:8099  (toggle failures to see incidents)
    PostgreSQL             embedded (pgserver) unless DATABASE_URL is set
"""
from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "apps" / "api"
WEB = ROOT / "apps" / "web"
COLORS = {"api": "36", "worker": "35", "web": "32", "sample": "33", "db": "34"}


def log(name: str, line: str) -> None:
    sys.stdout.write(f"\x1b[{COLORS.get(name, '0')}m{name:>6}\x1b[0m | {line}")
    sys.stdout.flush()


def pump(name: str, proc: subprocess.Popen) -> None:
    for line in iter(proc.stdout.readline, ""):
        log(name, line)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-web", action="store_true")
    args = ap.parse_args()

    env = os.environ.copy()
    if not env.get("DATABASE_URL"):
        sys.path.insert(0, str(ROOT / "scripts"))
        from devdb import start

        env["DATABASE_URL"] = start()
    log("db", f"DATABASE_URL={env['DATABASE_URL']}\n")
    env["PYTHONUNBUFFERED"] = "1"

    log("db", "Applying migrations…\n")
    subprocess.check_call([sys.executable, "-m", "alembic", "upgrade", "heads"], cwd=API, env=env)

    procs: dict[str, subprocess.Popen] = {}
    popen = dict(stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, env=env, encoding="utf-8", errors="replace")
    procs["api"] = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload", "--reload-dir", "app"], cwd=API, **popen
    )
    procs["worker"] = subprocess.Popen([sys.executable, "-m", "app.workers.runner"], cwd=API, **popen)
    procs["sample"] = subprocess.Popen([sys.executable, str(ROOT / "scripts" / "sample_api.py")], cwd=ROOT, **popen)
    if not args.no_web:
        npm = "npm.cmd" if os.name == "nt" else "npm"
        web_env = {**env, "API_ORIGIN": "http://127.0.0.1:8000", "PORT": "3000"}
        procs["web"] = subprocess.Popen([npm, "run", "dev", "--", "-p", "3000"], cwd=WEB, **{**popen, "env": web_env})

    for name, p in procs.items():
        threading.Thread(target=pump, args=(name, p), daemon=True).start()

    print(
        "\n  Web     http://localhost:3000\n  API     http://127.0.0.1:8000/api/v1/docs\n"
        "  Sample  http://127.0.0.1:8099  (switch to 'fail' to trigger an incident)\n  Ctrl+C to stop\n",
        flush=True,
    )

    def shutdown(*_):
        for p in procs.values():
            if p.poll() is None:
                p.terminate()
        time.sleep(1)
        for p in procs.values():
            if p.poll() is None:
                p.kill()
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    while True:
        for name, p in procs.items():
            if p.poll() is not None:
                log(name, f"exited with code {p.returncode}\n")
                shutdown()
        time.sleep(1)


if __name__ == "__main__":
    main()
