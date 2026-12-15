# Milestone M6 Architecture Handoff — Containers, CI/CD, Redis Write Coalescing & Observability

- **Role**: 2. Architect
- **Milestone**: M6 — Deploy & scale (Days 8 to 10)
- **Date**: 2026-12-15
- **ADR References**: `ADR-007`, `ADR-018` (Redis Write Coalescing Decorator), `ADR-019` (Production Containerization, Monitoring & Rollback Safety)

---

## 1. Redis Write Coalescing (`CoalescingPadRepository`)

Implements the `Decorator` pattern over `PadRepository` (`DIP`, `OCP`, `LSP`) so `PadService` and `ExportService` require zero changes:

1. **Version-preserving `PadRepository` write contract (`packages/shared` & `PostgresPadRepository`)**:
   - Extend `PadWriter.savePad(path, parentPath, body, baseVersion, targetVersion?)` with optional `targetVersion?: number` (validated `>= 1` on non-empty saves).
   - `PostgresPadRepository` updates/inserts `version = COALESCE(targetVersion, version + 1)` atomically while still asserting `WHERE path = $1 AND version = $3` (`baseVersion`), guaranteeing N coalesced saves (`v3 -> v4 -> v5 -> v6`) commit to PostgreSQL in a single transaction with `version = 6` and zero client/DB version divergence!
2. **`CoalescingPadRepository` & `WriteBufferStore` (`RedisWriteBufferStore` via `ioredis`)**:
   - Dirty buffer tracks per-pad state: `{ parentPath, body, flushBaseVersion, version, lastUpdate, deleted }`.
   - `savePad`:
     - Reads latest state from Redis buffer first, else underlying `inner.getPad(path)`.
     - Checks `baseVersion === currentVersion`; mismatch returns `409 Conflict` immediately.
     - Computes next `version` (`deleted ? 0 : currentVersion + 1`), keeps original `flushBaseVersion` (version currently durable in Postgres) anchored until flushed, updates Redis buffer + dirty index (`SADD`), emits `metrics.recordCoalescedBuffered()`, and resolves `200 saved` immediately.
   - `getPad`: checks Redis buffer first cleanly; if unbuffered, delegates to `inner.getPad`.
   - `listSubpages` & `listSubtree`: merges any un-flushed dirty entries with PostgreSQL reads (removing pending-deleted paths and including newly buffered non-empty paths in sorted order) so subpages & `.zip` exports are never stale.
   - **Scheduled & Shutdown Flush (`flushDirtyBatch` / `flushAll`)**:
     - Timer runs every `COALESCE_FLUSH_MS` (default `4000 ms`, configurable `3000`–`5000 ms`).
     - Re-checks dirty key; if `flushBaseVersion === 0 && deleted`: simply clears dirty buffer; otherwise calls `inner.savePad(path, entry.parentPath, entry.body, entry.flushBaseVersion, entry.version || undefined)` and atomically removes buffer only if matching version hasn't changed concurrently during flush!
     - Hooked into Fastify `onClose` / process `SIGINT` & `SIGTERM` shutdown **before** closing Redis/PostgreSQL pools so zero buffered edits are lost on container stop/rollout!

---

## 2. Observability & Health (`/api/health`, `/api/metrics`, `alerts.yml`)

- **`MetricsRegistry`** (`apps/api/src/services/metrics.ts`): zero-dependency Prometheus text exporter tracking:
  - `notebook_http_requests_total` (method, status class)
  - `notebook_pad_saves_total`, `notebook_pad_conflicts_total`
  - `notebook_rate_limit_blocks_total` (by bucket)
  - `notebook_abuse_reports_total`
  - `notebook_coalesced_buffered_total`, `notebook_coalesced_flushes_total`, `notebook_coalesced_flush_errors_total`
  - `notebook_errors_total`
- **`GET /api/health`**: keeps `{ ok: true }` JSON contract while supporting an injected optional `readinessCheck()` (`SELECT 1` + `redis.ping()`) returning `503 { ok: false }` if backing stores fail in production!
- **`GET /api/metrics`**: exposes Prometheus text format (`text/plain; version=0.0.4; charset=utf-8`), restricted to internal network CIDRs in `deploy/nginx/notebook.conf` (and optional bearer token `METRICS_TOKEN` in app config).
- **`deploy/monitoring/alerts.yml`**: Alert rules for `5xx` error bursts, `429` abuse surges, abuse-report spikes, coalescer flush failures, and unhealthy instances.

---

## 3. Container, CI/CD (`G6`), Staging Smoke Tests, Cloudflare & Rollback

1. **`Dockerfile` + `.dockerignore` + `docker-compose.prod.yml`**:
   - Multi-stage `node:22-alpine` non-root (`node`) build compiling `@notebook/shared`, `@notebook/web`, `@notebook/api`, shipping production runtime via `pnpm deploy`, Node-native `HEALTHCHECK`, reverse-proxy `nginx:1.30-alpine`, one-shot pre-start `migrate` container, `api` replicas, `postgres:17-alpine`, and `redis:7.4-alpine`.
2. **`.github/workflows/ci.yml` (`g6-docker-and-trivy` + staging CD workflow)**:
   - Builds `Dockerfile`, runs `aquasecurity/trivy-action@v0.36.0` failing on `CRITICAL`/`HIGH` CVEs (`G6`), boots container against CI PostgreSQL + Redis services, and runs `scripts/smoke-test.mjs` (`GET /api/health`, `/robots.txt`, `POST /api/pads/*`, `GET /api/pads/*`, `GET /raw/*.txt`, `GET /export/*.zip`, delete pad, security header assertions).
   - Dedicated `.github/workflows/deploy.yml`: Staging deployment on `main` + smoke verification -> explicit `environment: production` manual approval gate (human required before production promotion!).
3. **Cloudflare Edge, Backup/Restore & Rollback Rehearsal**:
   - [docs/CLOUDFLARE.md](../../docs/CLOUDFLARE.md): Edge TLS Full (Strict), WAF managed rules, `100 KB`/`528 KB` body cap alignment, cache bypass for dynamic/API/SPA routes vs hashed assets.
   - [docs/RUNBOOK.md](../../docs/RUNBOOK.md): Deployment, backup (`pg_dump` / WAL), verified restore, coalescer emergency bypass (`COALESCE_ENABLED=false`), and immutable-tag rollback rehearsal ([docs/handoffs/m6-rollback-rehearsal.md](m6-rollback-rehearsal.md)).
