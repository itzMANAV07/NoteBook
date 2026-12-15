# Milestone M2 Architecture Handoff

- **Role**: 2. Architect
- **Milestone**: M2 — Postgres and REST
- **Date**: 2026-12-15
- **Exit Gate**: Plan reviewed; ADRs written (`ADR-011`, `ADR-012`).

---

## 1. Directory Structure (`apps/api`)

```text
apps/api/
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vitest.config.ts
├── migrations/
│   └── 001_create_pads.sql            # Forward-only DDL (pads + 3 indexes + schema_migrations)
└── src/
    ├── index.ts                       # Process entrypoint (composition root injecting PgPool + SystemClock)
    ├── app.ts                         # buildApp(deps) Fastify factory (DI for unit tests + runtime)
    ├── config.ts                      # Zod-validated env config (PORT, HOST, DATABASE_URL, WEB_DIST_DIR)
    ├── db/
    │   ├── pool.ts                    # pg.Pool + withTransaction helper
    │   ├── migrator.ts                # Forward-only SQL migration runner
    │   └── postgres-pad-repository.ts # PadRepository PostgreSQL adapter (parameterized SQL only)
    ├── services/
    │   └── pad-service.ts             # Domain validation, lazy provisioning, optimistic concurrency
    ├── routes/
    │   ├── health-routes.ts           # GET /api/health
    │   └── pad-routes.ts              # GET & POST /api/pads/*
    └── __tests__/
        ├── pad-service.test.ts        # Unit tests (PadService + mock repo)
        ├── pad-routes.test.ts         # Fastify app.inject() route & header tests
        └── postgres-pad-repository.integration.test.ts # Real PostgreSQL tests
```

---

## 2. Database Schema & Migrations (`001_create_pads.sql`)

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pads (
  path TEXT PRIMARY KEY,
  parent_path TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pads_parent_path ON pads (parent_path);
CREATE INDEX IF NOT EXISTS idx_pads_path_pattern ON pads (path text_pattern_ops);
```

- **Three indexes on `pads`** (ADR-003):
  1. Primary key `pads_pkey` on `path`
  2. `idx_pads_parent_path` on `parent_path` (M4 sidebar queries)
  3. `idx_pads_path_pattern` on `path text_pattern_ops` (M4 ZIP subtree queries)
- **Exact millisecond timestamp (`updated_at_ms BIGINT`)** (`ADR-011`): Avoids `TIMESTAMPTZ` microsecond-to-millisecond truncation drift when comparing `?lastUpdate=` in conditional polling.

---

## 3. REST API Contract

### `GET /api/pads/*`

- **Path validation**: Extracts wildcard `*`, runs `normalizePath(rawPath)`. Invalid/reserved paths return `400` (`{ error: { code, message } }`).
- **Query validation**: `GetPadQuerySchema.safeParse(request.query)` (`lastUpdate?: number`). Invalid query returns `400`.
- **Responses (`200 OK`)**:
  - Pad absent in DB (lazy provisioning):
    - If `lastUpdate === 0`: `{ changed: false, version: 0, lastUpdate: 0 }` (avoids resending empty body on subsequent polls).
    - Otherwise (initial load `lastUpdate === undefined`, or client previously had `lastUpdate > 0` before pad was deleted): `{ changed: true, body: '', version: 0, lastUpdate: 0 }`.
  - Pad exists in DB:
    - If `lastUpdate !== undefined && lastUpdate >= row.updatedAtMs`: `{ changed: false, version: row.version, lastUpdate: row.updatedAtMs }` (omits `body`).
    - Otherwise: `{ changed: true, body: row.body, version: row.version, lastUpdate: row.updatedAtMs }`.

### `POST /api/pads/*`

- **Path validation**: `normalizePath(rawPath)` -> `400` on invalid/reserved.
- **Body validation**: Fastify `bodyLimit: 540_672` (allows JSON envelope around a `524,288`-byte body; exact `512 KB` body check via `SavePadBodySchema` returning `413` on oversized payload or `400` on invalid shape).
- **Optimistic Concurrency Semantics**:
  - **Empty `body === ''` (delete on empty)**:
    - `baseVersion === 0`: check if row exists; if absent -> `{ status: 'saved', deleted: true, version: 0, lastUpdate: 0 }`; if present -> `409 Conflict` with `{ status: 'conflict', currentBody, currentVersion, lastUpdate }`.
    - `baseVersion > 0`: `DELETE FROM pads WHERE path = $1 AND version = $2 RETURNING path`. If deleted -> `{ status: 'saved', deleted: true, version: 0, lastUpdate: 0 }`. If 0 rows deleted -> inspect current row: if present -> `409 Conflict` with current state; if already absent -> idempotent `{ status: 'saved', deleted: true, version: 0, lastUpdate: 0 }`.
  - **Non-empty `body !== ''` (lazy creation / update)**:
    - `baseVersion === 0`: `INSERT ... ON CONFLICT (path) DO NOTHING RETURNING version, updated_at_ms`. If inserted -> `version: 1`, `{ status: 'saved', deleted: false, version: 1, lastUpdate }`. If conflict -> `SELECT` current row and return `409 Conflict` with `{ status: 'conflict', currentBody, currentVersion, lastUpdate }`.
    - `baseVersion > 0`: `UPDATE pads SET body = $2, version = version + 1, updated_at = to_timestamp($4 / 1000.0), updated_at_ms = $4 WHERE path = $1 AND version = $3 RETURNING version, updated_at_ms`. If updated -> `{ status: 'saved', deleted: false, version, lastUpdate }`. If 0 rows updated -> `SELECT` current row: if present -> `409 Conflict` with current row; if deleted (`null`) -> `409 Conflict` with `{ status: 'conflict', currentBody: '', currentVersion: 0, lastUpdate: 0 }`.

---

## 4. Security & Privacy Controls (M2 Baseline)

- **Parameterized SQL only**: Zero string interpolation; all queries pass bound `$1..$N` arrays.
- **No pad content in logs**: Fastify logger configured with request IDs (`genReqId`) and serializes method/url/status/duration only — request/response bodies are never logged (OWASP A09).
- **Headers**: Set `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, and `Referrer-Policy: no-referrer` on all API and SPA responses via Fastify `onSend` hook.
- **Single-origin SPA (`ADR-006`)**: Register `@fastify/static` (`v11.0.0`, `dotfiles: 'ignore'`) pointing to `apps/web/dist` when present; `setNotFoundHandler` returns `404` JSON for `/api/*`, `/raw/*`, `/export/*`, `/ws/*` and serves `index.html` for all other GET routes.

---

## 5. Threat Model Additions (M2)

- **Payload flooding**: Enforced via Fastify `bodyLimit` + Zod `MAX_BODY_BYTES = 524,288`.
- **Race conditions / lost updates**: Prevented via atomic PostgreSQL `INSERT ... ON CONFLICT DO NOTHING` (for `baseVersion = 0`) and `UPDATE ... WHERE version = $3` / `DELETE ... WHERE version = $2` inside `withTransaction`.
- **Internal error leakage (OWASP A05 / 2025 A10)**: Global Fastify `setErrorHandler` maps validation errors (`400`), oversized payload errors (`FST_ERR_CTP_BODY_TOO_LARGE` -> `413`), and unexpected DB/runtime errors (`500`/`503`) to safe JSON envelopes without exposing SQL text or stack traces.
