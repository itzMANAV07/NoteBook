# Milestone M2 QA Report

- **Role**: 4. QA
- **Milestone**: M2 — Postgres and REST
- **Date**: 2026-12-15
- **Exit Gate Status**: Unit, route/header, schema, build, coverage (`G0`, `G1` unit, `G2` deps audit, `G5` bundle) all pass; **real PostgreSQL integration suite (`G1` integration) is blocked locally** because neither Docker nor PostgreSQL is installed on this Windows host (`postgres:17-alpine` service job is wired in `.github/workflows/ci.yml`).

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline typecheck`)**: **PASS** (0 Prettier diffs, 0 ESLint errors/warnings, 0 strict TypeScript errors across `@notebook/shared`, `@notebook/api`, `@notebook/web`).
- **G1 Unit & Coverage (`pnpm --offline -r test:coverage`)**: **PASS**
  - `@notebook/shared`: `18/18` tests (`98.21%` lines/stmts, `95.83%` branches, `100%` functions).
  - `@notebook/api`: `17/17` tests (`98.79%` stmts, `98.78%` lines, `94.68%` branches, `97.22%` functions; `postgres-pad-repository.ts`: `98.27%`, `pad-service.ts`: `100%`, `migrator.ts`: `100%`, `app.ts`: `100%`, `config.ts`: `100%`).
  - `@notebook/web`: `5/5` tests (`95.61%` stmts, `95.41%` lines).
- **G1 Real PostgreSQL Integration (`pnpm --offline --filter @notebook/api test:integration`)**: **BLOCKED LOCALLY** — fails explicitly with `DATABASE_URL environment variable is required to run real PostgreSQL integration tests.` because Docker Desktop and PostgreSQL are absent from Windows `PATH`. Never mocked or skipped silently; CI runs against `postgres:17-alpine` in `g1-postgres-integration`.
- **G2 Dependencies Audit (`pnpm audit --audit-level=high`)**: **PASS** (`No known vulnerabilities found`).
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`95,332 B` gzipped JS vs `122,880 B` cap).

---

## 2. Adversarial & Security Cases Verified (`app.inject()` + Unit)

- Path normalization & reserved prefixes (`/api/pads/api/secret`, `/../etc/passwd`, `?lastUpdate=-5`) rejected cleanly with `400`.
- `POST` exceeding `512 KB` UTF-8 bytes (`524,289` B) and oversized JSON envelopes (`550 KB`) rejected cleanly with `413 PAYLOAD_TOO_LARGE`.
- Unexpected repository rejection returns sanitized `500` JSON without leaking SQL/connection strings.
- Security response headers (`X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`) verified on REST and SPA responses; `/api/*`, `/raw/*`, `/export/*`, `/ws/*` return `404` JSON instead of SPA fallback.
- `LIKE` escaping helper verified against `_`, `%`, and `\` literals (`my_app/` -> `my\_app/%`).
