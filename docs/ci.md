# Run your checks in CI

Run the same checks Pulseboard runs on a schedule against a staging or preview deploy before you
ship. If something your clients rely on breaks, the build fails, and the log says why in plain
English.

## 1. Create an API key

Go to **Settings → API keys → Create key**. Give the key the `checks:run` scope. You can also limit
it to one project.

The full key (`pbk_…`) is shown **once**. Pulseboard stores only a SHA-256 hash and shows only the
key's first characters afterwards. Save the key as a CI secret, for example `PULSEBOARD_API_KEY`. To
revoke a key, use the same page; it stops working right away.

## 2. Add the GitHub Action

```yaml
# .github/workflows/api-checks.yml
name: API checks
on: [deployment_status]
jobs:
  pulseboard:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: your-org/pulseboard/tools/pulseboard-ci@main   # or copy tools/pulseboard-ci into your repo
        with:
          api-key: ${{ secrets.PULSEBOARD_API_KEY }}
          project: 3f6c0d0e-....            # Project → Settings shows the id
          base-url: ${{ github.event.deployment_status.target_url }}
```

To smoke-test an OpenAPI, Postman, Insomnia or HAR file from your repo instead of a project:

```yaml
      - uses: your-org/pulseboard/tools/pulseboard-ci@main
        with:
          api-key: ${{ secrets.PULSEBOARD_API_KEY }}
          spec: openapi.yaml
          base-url: https://staging.example.com
```

The action writes a results table to the job summary. It also sets the `passed`, `failed` and
`skipped` outputs.

### Action inputs

| Input | Default | Meaning |
|---|---|---|
| `api-key` | (required) | Workspace API key with `checks:run`. |
| `project` |  | Project whose monitors to run. |
| `monitors` |  | Comma-separated monitor ids (a subset of the project). |
| `spec` |  | Path to an API file to smoke-test instead. |
| `base-url` |  | Send the checks to this URL instead. |
| `allow-writes` | `false` | Also run POST/PUT/PATCH/DELETE monitors that are allowed to send them. |
| `fail-on` | `down` | Set to `degraded` to fail on slow responses too. |
| `api-url` | `https://app.pulseboard.dev` | For self-hosted installs. |

## Any other CI (CLI)

The script has no dependencies. It needs Node 18 or later.

```bash
export PULSEBOARD_API_KEY=pbk_...
node tools/pulseboard-ci/pulseboard-ci.mjs --project <id> --base-url https://staging.example.com
```

Exit codes: `0` means everything passed, `1` means a check failed, and `2` means a usage or
connection problem. Add `--json` for the raw result.

Example output:

```
Pulseboard: project “Shop” against https://staging.example.com

  PASS  GET Users  (200, 84 ms)
  FAIL  GET Orders  (500, 312 ms)
        Why: 500: the API failed with an internal error. The API said: 'db timeout'.
        - Check the API's server logs around this time.
  SKIP  POST Create order
        POST changes data; pass allow_writes=true to run it.

1 passed, 1 failed, 1 skipped in 0.9s
```

## The endpoint

`POST /api/v1/ci/run`

Authenticate with `Authorization: Bearer pbk_…` (or the `X-Api-Key` header). The request body:

```json
{
  "project_id": "uuid",            // or omit it when the key is limited to one project
  "monitor_ids": ["uuid"],         // optional subset
  "spec": "openapi: 3.0.0 ...",    // optional: smoke-test an API file instead of a project
  "base_url": "https://staging.example.com",
  "allow_writes": false,
  "fail_on": "down"                // or "degraded"
}
```

The response's `data` holds:

- `summary`: `ok`, `total`, `passed`, `failed`, `skipped`, `duration_ms` and `base_url`.
- `source`: the project or the import.
- `checks`: one entry per check, with `name`, `method`, `url`, `status` (`passed`, `failed` or
  `skipped`), `outcome`, `status_code`, `latency_ms`, `headline`, `explanation`, `who`, `code`,
  `suggestions` and, for skipped checks, `reason`.

### Safety rules

- **Nothing is recorded.** A CI run creates no results or incidents and sends no alerts.
- **SSRF protection.** Every request, including requests to `base_url`, goes through the same
  SSRF-safe, IP-pinned probe as scheduled checks. Private, loopback and cloud-metadata addresses are
  refused.
- **Write methods are off by default.** A POST, PUT, PATCH or DELETE monitor runs only when the
  monitor itself allows writes **and** the caller passes `allow_writes=true`. Requests from an API
  file only run if they're read-only (GET or HEAD).
- **How `base_url` is applied.** When a monitor's URL starts with the project's base URL, Pulseboard
  replaces that part. Otherwise it replaces the scheme and host. Third-party status-page monitors are
  never re-pointed. Monitors with a sign-in step are skipped when you set `base_url`, because their
  sign-in would still go to the original server.
- **API file smoke tests.** Endpoints with unfilled path values (such as `/users/{id}`) are skipped.
  A 401 or 403 counts as "deployed and responding". A 404, a 5xx or a connection error fails the
  check.
- **Rate limits.** Each key can make `CI_RUNS_PER_MINUTE` runs a minute (default 10), and each
  workspace three times that. A run covers at most 100 checks.
- **Audit log.** Every run is written to the workspace audit log as `ci.run`.
