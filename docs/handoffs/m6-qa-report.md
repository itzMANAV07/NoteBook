# Milestone M6 QA Report

- **Role**: 4. QA
- **Milestone**: M6 — Deploy & scale (Days 8 to 10)
- **Date**: 2026-12-15
- **Exit Gate Status**: `G0` static checks, `G1` unit/coverage suites (`85/85` across `21` files), `G2` `pnpm audit --audit-level=high`, `G3`/`G4` Playwright E2E + WCAG 2.2 AA axe (`8/8`), `G5` bundle budget (`99,045 B <= 122,880 B`), and live `scripts/smoke-test.mjs` + `/api/metrics` probe against rebuilt `http://127.0.0.1:3000` all **PASS** cleanly on branch `milestone/m6-deploy-scale`. Docker/Trivy (`g6-docker-and-trivy`), Postgres `17` + Redis `7.4` integration tests, Semgrep (`semgrep/semgrep`), and staging/prod workflows are wired cleanly in `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` (`docker`, `psql`, `semgrep`, and `gitleaks` are not installed on local Windows host).

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline typecheck`)**: **PASS** (`0` Prettier diffs, `0` ESLint errors/warnings, `0` TypeScript errors across `@notebook/shared`, `@notebook/web`, `@notebook/api`, and `e2e`).
- **G1 Unit & Coverage (`pnpm --offline --filter ... test:coverage`)**: **PASS**
  - `@notebook/shared`: `18/18` tests (`98.33%` lines, `95.83%` branches, `100%` functions; `path-normalizer.ts` `97.56%`).
  - `@notebook/web`: `28/28` tests across `6` files (`96.56%` lines, `88.96%` branches, `95.37%` functions).
  - `@notebook/api`: `39/39` tests across `13` files (`93.50%` lines, `84.89%` branches, `88.37%` functions; `postgres-pad-repository.ts` `98.33%`, `coalescing-pad-repository.ts` `92.07%`, `redis-write-buffer-store.ts` `100%`, `export-service.ts` `94.11%`, `rate-limiter.ts` `95.45%`, `metrics.ts` `100%`, `config.ts` `100%`).
- **G2 Audit (`pnpm audit --audit-level=high`)**: **PASS** (`0` high/critical; `2` upstream moderate advisories).
- **G3 Accessibility & G4 E2E (`pnpm --offline e2e`)**: **PASS** (`8/8` Chromium tests + `@axe-core/playwright` WCAG 2.2 AA green in `17.9s`).
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`99,045 B` gzipped JS vs `122,880 B` limit; Vite built `332.35 kB` raw / `100.07 kB` kB-unit gzip).
- **Live Server & Smoke Verification (`node scripts/smoke-test.mjs --base-url http://127.0.0.1:3000`)**: **PASS**
  - Verified `/api/health` (`200 { ok: true }`), `/robots.txt` (`Disallow: /`), `/` SPA (`text/html`, strict no-inline CSP), `POST /api/pads/*`, `GET /api/pads/*`, `/raw/*.txt` (sandbox CSP + `nosniff`), `/export/*.zip` (`PK\x03\x04` header + `nosniff`), and delete cleanup.
  - Verified `GET /api/metrics` (`200`, live `notebook_http_requests_total`, `notebook_pad_saves_total`, and `notebook_coalesced_buffered_total` counters).
- **G6 Container, Trivy & Staging/Prod Pipeline**:
  - `.github/workflows/ci.yml`: `g6-docker-and-trivy` builds multi-stage non-root `Dockerfile`, enforces `aquasecurity/trivy-action@v0.36.0` (`severity: CRITICAL,HIGH`, `exit-code: '1'`), runs `run-migrations.js` + `api` against `postgres:17-alpine` + `redis:7.4-alpine`, and runs `scripts/smoke-test.mjs`.
  - `.github/workflows/deploy.yml`: Builds immutable SHA image, deploys staging when enabled + smoke test, and gates `deploy-production` behind GitHub Environment `production` manual human approval.

---

## 2. Notable Findings & Fixes During M6 QA

1. **Vitest mock contextual typing under strict ESLint**: `vi.fn(...)` mocks on `RedisWriteBufferClient` methods in `coalescing-pad-repository.test.ts` needed explicit `vi.fn<RedisWriteBufferClient['...']>` generic parameterization to eliminate `@typescript-eslint/no-unsafe-argument` errors without disabling any ESLint rule.
2. **ESM script linting (`scripts/smoke-test.mjs`)**: Added `/* global fetch */` and pure ES module JavaScript syntax so `eslint .` passes cleanly with zero `no-undef` errors.
