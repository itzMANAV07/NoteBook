# Milestone M3 QA Report

- **Role**: 4. QA
- **Milestone**: M3 — Sync and autosave
- **Date**: 2026-12-15
- **Exit Gate Status**: Unit (`@notebook/shared`, `@notebook/api`, `@notebook/web`), route/sync state machine, build, bundle budget (`G5`), dependencies audit (`G2`), Playwright two-tab/conflict/offline E2E (`G3`), and WCAG 2.2 AA `@axe-core/playwright` + keyboard/320px reflow checks (`G4`) all **PASS** cleanly on branch `milestone/m3-sync-autosave`. Real PostgreSQL integration & CI E2E-against-PostgreSQL (`DATABASE_URL`) run in CI (`postgres:17-alpine`) because Docker and PostgreSQL are absent on the local Windows host.

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline typecheck`)**: **PASS** (0 Prettier diffs, 0 ESLint errors/warnings across app & `e2e/`, 0 strict TypeScript errors across `@notebook/shared`, `@notebook/api`, `@notebook/web`, and `@notebook/e2e`).
- **G1 Unit & Coverage (`pnpm --offline -r test:coverage`)**: **PASS** (`>= 80%` all metrics)
  - `@notebook/shared`: `18/18` tests (`98.21%` stmts/lines, `95.83%` branches, `100%` functions).
  - `@notebook/api`: `17/17` tests (`98.79%` stmts, `98.78%` lines, `94.68%` branches, `97.22%` functions).
  - `@notebook/web`: `23/23` tests across 5 files (`95.97%` stmts, `89.82%` branches, `96.59%` functions, `96.16%` lines; `transport.ts` `100%`, `StatusBanner.tsx` `100%`, `polling-sync.ts` `95.34%` lines / `83.33%` branches).
- **G2 Dependencies Audit (`pnpm audit --audit-level=high`)**: **PASS** (`No known vulnerabilities found`, including `@playwright/test@1.66.0` and `@axe-core/playwright@4.14.1`).
- **G3 Playwright E2E (`pnpm --offline e2e`)**: **PASS** (`6/6` passed on Chromium `160.0.8195.19` against real `buildApp` serving `apps/web/dist`):
  1. Initial pad open, 700ms debounced autosave, and full reload persistence.
  2. Two-tab cross-browser sync within the polling interval via conditional `lastUpdate` GET.
  3. Simulated stale-tab race triggering `409 Conflict`, non-destructive preservation of local draft, collapsible `View server text` inspection, and `Keep mine` recovery propagated to Tab A.
  4. Emptying pad content clears row on server and keeps pad empty across reload (`Empty pad`).
  5. Offline editing (`context.setOffline(true)`) displays non-destructive `Offline` banner/badge, preserves draft, and automatically saves on reconnect (`context.setOffline(false)`).
- **G4 WCAG 2.2 AA Accessibility (`@axe-core/playwright` + keyboard/reflow)**: **PASS**
  - `0` violations across WCAG `2a`/`2aa`/`21a`/`21aa`/`22a`/`22aa` tags on `/`, `/bad!path` (`InvalidPathView`), active pad, active conflict banner, Light theme, and Dark theme.
  - Keyboard-only `Tab` -> `Skip to pad editor` -> `Enter` focuses `<textarea>` directly.
  - `320px` narrow viewport exhibits zero horizontal overflow (`scrollWidth <= innerWidth`).
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`97,962 B` gzipped JS vs `122,880 B` limit; Vite reports `327.82 kB` raw / `98.91 kB` kB-unit gzip).

---

## 2. Notable Findings & Fixes During M3 QA

1. **Invalid-path E2E route**: Testing `/api/forbidden` hits Fastify's reserved `/api/*` JSON 404 handler (`apps/api/src/app.ts`) rather than the React SPA `<InvalidPathView />`; switched the E2E a11y target for `<InvalidPathView />` to `/bad!path` (verified visible `Invalid pad path` heading + 0 axe violations).
2. **Windows sandbox `webServer` teardown**: Playwright's default `webServer` kills child processes on Windows via `taskkill /T /F`, which hangs inside the Windows sandbox; moved Fastify lifecycle cleanly into `e2e/global-setup.ts` calling `startE2EServer()` with `closeAllConnections()` + `app.close()`, making teardown instantaneous locally and in CI.
