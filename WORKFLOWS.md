# NoteBook Workflows

## 1. Development Workflow

1. **Start local backing services** (M2+):
   ```powershell
   docker compose up -d db redis
   ```
2. **Create a milestone branch** (one milestone per branch from `main`):
   ```powershell
   git checkout -b milestone/m1-router-editor-shell
   ```
3. **Run local dev servers** (`apps/web` + `apps/api` in parallel):
   ```powershell
   pnpm dev
   ```
4. **Commit small, frequent Conventional Commits** after running fast gates:
   ```powershell
   pnpm gates:fast
   ```
   (`pnpm gates:fast` runs Prettier check, ESLint, `tsc --noEmit` strict, and Vitest unit tests.)

---

## 2. Testing Workflow

- **Unit tests (Vitest)**: Fast tests for `PathNormalizer`, Zod schemas, `PadService` optimistic concurrency logic, `ExportService` Zip-Slip sanitization, `LIKE` wildcard escaping, and `RateLimiter` (`pnpm test:unit`).
- **Integration tests (Vitest + Docker Postgres)**: Real SQL queries, migrations, `ON CONFLICT` / version increments, empty-pad deletion, and `text_pattern_ops` prefix scans against containerized PostgreSQL (`pnpm test:integration`).
- **End-to-End & Accessibility tests (Playwright + `@axe-core/playwright`)** (`pnpm e2e`):
  1. Open pad URL -> type text -> reload -> content persists.
  2. Two open tabs -> edit in Tab A -> Tab B receives change within polling interval (1–2 s).
  3. Concurrent edit conflict -> server returns `409` -> non-destructive conflict notice preserves user's local text.
  4. Nested paths -> sidebar lists direct subpages (`parent_path`) and breadcrumbs navigate parent pads.
  5. Export -> `/raw/{path}.txt` returns plain text with `nosniff`; `/export/{path}.zip` streams valid archive with safe entry names.
  6. Empty pad -> saving empty text removes row / does not store an empty row in Postgres.
  7. Accessibility pass -> `AxeBuilder` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22a`, `wcag22aa`), keyboard-only navigation, `200%` zoom, light/dark themes, `prefers-reduced-motion`.

---

## 3. Debugging Workflow

1. **Reproduce first with a failing test** (unit, integration, or Playwright). Never debug by guessing or disabling a check.
2. **Inspect structured JSON logs** (`apps/api`): filter by `requestId` (present on every log line; pad body content is **never** logged).
3. **Inspect DB state** (dev Docker Postgres only): check `path`, `parent_path`, `version`, and `updated_at` row state.
4. **Bisect regressions** with `git bisect` across small Conventional Commits.
5. **Record root cause** and resolution in `DECISIONS.md` -> Iteration log.

---

## 4. Deployment Workflow (Deployer Role Only)

1. **CI validation**: Push PR -> `.github/workflows/ci.yml` executes `G0`–`G5`.
2. **Build & scan (G6)**:
   - Build production Docker image (`apps/api` + built `apps/web` SPA).
   - Scan image with Trivy (`aquasecurity/trivy-action`) — zero high/critical CVEs allowed.
3. **Staging deployment & smoke tests**:
   - Run forward-only database migrations **before** starting new container revision.
   - Deploy to staging behind Cloudflare (TLS, WAF, edge rate limits, proxy 512 KB cap).
   - Run automated smoke test: create pad -> read pad -> export `.zip` -> assert security headers (`CSP`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`, `Referrer-Policy`).
4. **Human approval gate**: Stop and wait for explicit human approval before promoting to production.
5. **Rollback procedure**:
   - Redeploy previous verified immutable container image tag immediately.
   - All schema migrations must remain backward-compatible for at least one prior release so rollbacks do not break queries.

---

## 5. Release Checklist

- [ ] All gates `G0`–`G6` green with recorded real command/CI output.
- [ ] `DECISIONS.md` ADRs and Iteration log current.
- [ ] `MEMORY.md` updated and under 300 lines.
- [ ] `.env.example` documents every required variable (zero secrets committed).
- [ ] PostgreSQL automated backup & restore plan verified.
- [ ] Structured error/abuse spike monitoring and alerts configured.
- [ ] Abuse report endpoint and contact page live.
