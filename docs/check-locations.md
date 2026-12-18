# Check locations and failure confirmation

Pulseboard re-checks a failure before it alerts anyone. That keeps one-off network blips from paging
you or worrying a client.

## How confirmation works

1. A check fails (it's down, or it's degraded and the monitor counts degraded as an incident).
2. That result is stored with `confirmation = "pending"`. **Nothing alerts yet.** The monitor shows as
   degraded while the re-check runs.
3. Pulseboard re-checks the API:
   - **From another check location**, straight away, if a check worker in a different location has
     sent a heartbeat in the last 90 seconds.
   - **Otherwise from the same location**, after `CONFIRM_DELAY_SECONDS` (default 25 s), with a fresh
     connection.
4. Then one of two things happens:
   - **The re-check also fails.** Both results are marked `confirmed`, and the incident timeline says
     "confirmed from eu-west (a second check location)". An incident opens once the monitor reaches its
     "Alert after N failed checks in a row" setting (the default is 1 confirmed failure).
   - **The re-check passes.** The first result is marked `flaky` and the re-check `recovered`. No
     incident opens. The monitor's flaky count goes up, and in Simple mode the API page says "This API
     sometimes fails once and then works (flaky)."

Each monitor has two settings for this (Settings → Alerts):

- **Confirm failures before alerting.** On by default. Turn it off to alert on the first failed
  check.
- **Alert after N failed checks in a row**, from 1 to 10. With confirmation on, the first failure is
  always re-checked, so 1 and 2 behave the same.

While an incident is open, later failures update it directly; they aren't re-checked.

## Running a second check location

A check location is just a worker process with a `CHECK_REGION` name. The default name is `primary`.
To add a location, run the **same Docker image** somewhere else (another cloud region or provider),
pointed at the **same database**, with a different `CHECK_REGION`. Give it only the `checks` role:

```bash
docker run -d --name pulseboard-checks-eu \
  -e DATABASE_URL=postgresql+psycopg2://USER:PASSWORD@your-db-host:5432/pulseboard \
  -e ENCRYPTION_KEY=...same as the main install... \
  -e SECRET_KEY=...same as the main install... \
  -e APP_ENV=production \
  -e CHECK_REGION=eu-west \
  your-registry/pulseboard-api:latest \
  python -m app.workers.runner --role checks
```

Here is the same thing in docker-compose (on the other host):

```yaml
services:
  checks-eu:
    image: your-registry/pulseboard-api:latest
    env_file: .env            # same DATABASE_URL, SECRET_KEY and ENCRYPTION_KEY as the main install
    environment:
      CHECK_REGION: eu-west
    command: python -m app.workers.runner --role checks
    restart: unless-stopped
```

Notes:

- The worker needs the same `ENCRYPTION_KEY`, so it can decrypt stored API credentials.
- Keep the database connection private: use TLS (`sslmode=require`) and restrict access by IP or
  over a VPN.
- Only one scheduler is needed (the main install's `--role all` worker). Extra locations need only
  `--role checks`.
- Every location claims ordinary scheduled checks. A re-check that was routed to a location goes only
  to that location's worker. If no worker there picks it up within about 60 seconds, any worker may
  run it instead, so a dead location never blocks confirmation.
- The API page shows **"Checked from N location(s)"**, based on the locations that actually ran
  checks for that API in the last 24 hours. Pulseboard never claims global monitoring. With one
  worker, that line says 1 location.

## Data

- `monitor_results.region`: the location that ran the check.
- `monitor_results.confirmation`: `pending`, `confirmed`, `flaky` or `recovered`. It's null when no
  confirmation took part. `confirmation_region` is the location of the re-check.
- `monitors.flaky_count` and `last_flaky_at`: lifetime counters. The API also reports a 7-day count.
- `worker_heartbeats.region` and `scheduled_jobs.region`: used to route re-checks between locations.
