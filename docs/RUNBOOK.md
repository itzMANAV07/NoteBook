# NoteBook Operations Runbook

## 1. Standard Deployment Flow

1. **Build & Scan (`G6`)**: Every push to `main` builds a non-root multi-stage container (`Dockerfile`) tagged with the immutable git SHA and scans it with `aquasecurity/trivy-action@v0.36.0` (blocking on `CRITICAL` or `HIGH` CVEs).
2. **Pre-Start Forward-Only Migrations**: Run `docker compose -f docker-compose.prod.yml run --rm migrate` (`node apps/api/dist/db/run-migrations.js`) **before** starting or rotating API instances. Migrations (`001`, `002`, ...) are strictly additive and idempotent (`schema_migrations`).
3. **Graceful API Rollout**:
   - Docker/orchestrator sends `SIGTERM` to old `api` instances.
   - `apps/api/src/index.ts` stops polling/HTTP acceptance via `app.close()`, invokes `CoalescingPadRepository.close()` to flush every dirty pad buffered in Redis to PostgreSQL synchronously, and only then closes Redis and PostgreSQL connection pools.
   - Wait until `GET /api/health` returns `200 { "ok": true }` (verifying both `SELECT 1` on PostgreSQL and `REDIS PING`).
4. **Post-Deploy Verification**: Run `node scripts/smoke-test.mjs --base-url https://<env-url>` to verify health, `/robots.txt`, pad write/read, `/raw/*.txt`, `/export/*.zip`, security headers, and cleanup deletion.

---

## 2. Observability & Incident Triage

- **Metrics Endpoint**: `GET /api/metrics` exposes Prometheus text counters (`notebook_http_requests_total`, `notebook_pad_saves_total`, `notebook_pad_conflicts_total`, `notebook_rate_limit_blocks_total`, `notebook_abuse_reports_total`, `notebook_coalesced_buffered_total`, `notebook_coalesced_flushes_total`, `notebook_coalesced_flush_errors_total`, `notebook_errors_total`).
- **Access Restriction**: `deploy/nginx/notebook.conf` restricts `/api/metrics` externally (`allow 127.0.0.1; allow 10.0.0.0/8; allow 172.16.0.0/12; allow 192.168.0.0/16; deny all;`), and setting `METRICS_TOKEN` enforces Bearer authentication at the app layer.
- **Alert Rules**: Load `deploy/monitoring/alerts.yml` into Prometheus / Alertmanager (`NoteBookApiDown`, `NoteBookHigh5xxRate`, `NoteBookErrorsSpike`, `NoteBookRateLimitAbuseSurge`, `NoteBookAbuseReportSpike`, `NoteBookCoalescerFlushErrors`).

### Coalescer Emergency Bypass

If Redis instability or `NoteBookCoalescerFlushErrors` occurs during an incident:

1. Set `COALESCE_ENABLED=false` in production runtime environment and restart `api` (`docker compose -f docker-compose.prod.yml up -d api`).
2. `CoalescingPadRepository` is bypassed at startup so `PadService` writes directly to `PostgresPadRepository`.
3. Once Redis recovers, inspect any leftover entries in Redis hash `nb:coalesce:pads` or re-enable `COALESCE_ENABLED=true` so the next flush cycle persists pending edits cleanly.

---

## 3. Maintenance & Data Retention

- **Expired Pad Pruning (`PAD_TTL_DAYS`)**: Run nightly via cron/systemd/Kubernetes CronJob using the built API image:
  ```sh
  docker compose -f docker-compose.prod.yml run --rm api node apps/api/dist/jobs/prune-pads.js
  ```
- **Abuse Report Triage**: Review open records in `abuse_reports` (`status = 'open'`), delete offending rows from `pads` if confirmed, and update `abuse_reports.status = 'reviewed'`. Ensure `ABUSE_CONTACT_EMAIL` is set to a monitored mailbox.

---

## 4. Backup & Verified Restore Drill

1. **Automated Backups**: Schedule daily logical backups (`pg_dump -Fc`) alongside managed PostgreSQL PITR/WAL snapshots:
   ```sh
   pg_dump -Fc --no-owner --no-acl "$DATABASE_URL" -f "notebook-$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```
2. **Monthly Restore Drill (Staging/Sandbox DB)**:
   ```sh
   createdb notebook_restore_check
   pg_restore --no-owner --no-acl -d notebook_restore_check notebook-latest.dump
   psql -d notebook_restore_check -c "SELECT version FROM schema_migrations ORDER BY version; SELECT COUNT(*) FROM pads;"
   dropdb notebook_restore_check
   ```

---

## 5. Zero-Downtime Rollback Procedure

Because database migrations preserve backward compatibility across release `n` and `n-1` (`AGENTS.md` §6):

1. Identify the last known-good immutable image digest/SHA (`ghcr.io/<owner>/notebook:<prev-sha>`).
2. Update `NOTEBOOK_IMAGE` to the previous tag and run a graceful restart so `n` drains buffered Redis writes during `SIGTERM` before `n-1` begins serving traffic:
   ```sh
   NOTEBOOK_IMAGE=ghcr.io/<owner>/notebook:<prev-sha> docker compose -f docker-compose.prod.yml up -d --no-deps api
   ```
3. Re-run `node scripts/smoke-test.mjs --base-url https://<prod-url>`.
4. Do **not** drop columns or execute destructive down-migrations unless recovering from an explicit pre-verified backup.

---

## 6. Disguise Gate Runtime Control, Cache Purge & Instant Rollback

`GATE_MODE`, `GATE_DEEPLINK`, and `GATE_RELOCK_MINUTES` are read at **runtime** (`GET /api/config`, `Cache-Control: no-store`) and HTML documents (`/`) are served with `Cache-Control: no-cache` so mode changes take effect without rebuilding web assets:

1. **Instant Rollback to Open App (`GATE_MODE=off`)**:
   - **Container / Node API**: Set `GATE_MODE=off` in `.env` / runtime environment and restart `api` (`docker compose -f docker-compose.prod.yml up -d api`).
   - **Cloudflare Worker**: Update Worker runtime var `GATE_MODE="off"` (or run `GATE_MODE=off pnpm --filter @notebook/worker build && pnpm --filter @notebook/worker exec cf deploy --prebuilt`) without rebuilding `@notebook/web`.
2. **Purge Cloudflare Edge Cache for `/`**:
   - When fronted by a custom Cloudflare zone, execute a **Single-URL Cache Purge** for `https://<domain>/` (Cloudflare Dashboard -> Caching -> Configuration -> Custom Purge, or `POST /zones/<zone_id>/purge_cache` with `{ "files": ["https://<domain>/"] }`) so edge proxies never serve a stale gated/ungated HTML header across cutovers.
3. **Verify Live Mode**:
   - Expecting gate active (`first-visit` / `strict`): `node scripts/smoke-test.mjs --base-url https://<env-url> --expect-gate`
   - Expecting gate off (`GATE_MODE=off`): `node scripts/smoke-test.mjs --base-url https://<env-url> --expect-open`
