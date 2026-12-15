# Milestone M6 Rollback & Compatibility Rehearsal

- **Role**: 5. Deployer / 4. QA
- **Milestone**: M6 — Deploy & scale (Days 8 to 10)
- **Date**: 2026-12-15
- **Workflow Reference**: `WORKFLOWS.md` §4 & Release Checklist item 7

---

## 1. Schema Backward-Compatibility Verification (`n` <-> `n-1`)

Reviewed all forward-only migrations in `apps/api/migrations/`:

1. **`001_create_pads.sql`**:
   - Defines `schema_migrations(version, applied_at)` and `pads(path, parent_path, body, version, created_at, updated_at, updated_at_ms)`.
   - Constraints: `version INTEGER CHECK (version >= 1)`.
2. **`002_create_abuse_reports_and_ttl_index.sql`**:
   - Additive only: creates separate `abuse_reports` table and adds `idx_pads_updated_at_ms` index on `pads(updated_at_ms)`.
   - Zero destructive alters (`DROP COLUMN`, `RENAME`, or tightened `NOT NULL` checks on `pads`).
   - Result: M5 (`n-1`) and M6 (`n`) `api` binaries both operate safely against the latest migrated PostgreSQL 17 schema without downtime during rolling deployments or emergency rollbacks.

---

## 2. Rollback & Emergency Mitigation Rehearsal Matrix

| Scenario                                 | Trigger                                | Rehearsed / Documented Action                                                                                                                                                       | Data Integrity Guarantee                                                                                | Verified Path                                                                        |
| :--------------------------------------- | :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------- |
| **Bad application image (`n` -> `n-1`)** | Smoke failure or `NoteBookHigh5xxRate` | Graceful `SIGTERM` (`CoalescingPadRepository.close()` flushes Redis dirty pads synchronously before exit), switch `NOTEBOOK_IMAGE` to `<prev-sha>`, re-run `scripts/smoke-test.mjs` | Zero lost edits; schema `002` fully compatible with `n-1` API                                           | `apps/api/src/index.ts`, `docs/RUNBOOK.md` §5                                        |
| **Redis coalescer stall / flush error**  | `NoteBookCoalescerFlushErrors` alert   | Flip `COALESCE_ENABLED=false`, rolling-restart `api` so writes bypass Redis buffer directly to `PostgresPadRepository`                                                              | Immediate PostgreSQL durability; existing coalescer tests verify atomic `targetVersion` flush semantics | `apps/api/src/config.ts`, `apps/api/src/__tests__/coalescing-pad-repository.test.ts` |
| **Database corruption / backup drill**   | Incident recovery or monthly drill     | Logical restore via `pg_restore` into scratch DB -> verify `schema_migrations` & `pads` row counts -> promote snapshot                                                              | Verified PITR / `pg_dump -Fc` restore path                                                              | `docs/RUNBOOK.md` §4                                                                 |

---

## 3. Rehearsal Sign-Off

- Gracefully draining Redis write buffer on `app.close()` / shutdown verified in unit tests (`CoalescingPadRepository` flushes pending dirty keys on `close()`, removes only flushed `(version, lastUpdate)` entries atomically via Redis Lua script `DELETE_IF_VERSION_LUA`, and surfaces errors via `onFlushError`).
- NoteBook CI workflow `g6-docker-and-trivy` automates clean build + Trivy CVE scan + pre-start migration (`run-migrations.js`) + container health + end-to-end `scripts/smoke-test.mjs` verification before `.github/workflows/deploy.yml` allows staging deploy or manual human-gated production promotion.
