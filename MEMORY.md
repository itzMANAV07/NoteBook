# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`) + `PollingSync` (`apps/web`), Node + Fastify 5 + `@fastify/static` + `pg` 8 (`apps/api`), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17 (`pads` PK + `parent_path` + `text_pattern_ops`), Redis 7 (M5+), pnpm 12 workspaces, Vitest 5, Playwright 1.66 + `@axe-core/playwright`, Docker Compose.
- **Hosting target**: TBD before M6 (Open Question — simplest target is container host + managed PostgreSQL + Cloudflare edge).

## Current State

- **Active milestone**: **M3 Sync and autosave (Days 4 to 5)** — implementation, unit/coverage gates, Playwright E2E, WCAG 2.2 AA axe checks, CI `g3-g4-e2e-and-a11y` job, and QA report complete on `milestone/m3-sync-autosave`; awaiting human approval for M3 walkthrough before M4 (`Subpages, ZIP, raw`).
- **Last green commit**: `818b777` (`main` — M2 Postgres and REST merged cleanly).
- **What is next**:
  1. Human approves M3 walkthrough -> merge `milestone/m3-sync-autosave` into `main` cleanly (`--no-ff` or `--ff-only` per workflow).
  2. Plan and begin **M4 Subpages, ZIP, raw**: `GET /api/subpages/*` using `parent_path` index + escaped `LIKE`, `GET /raw/{path}.txt`, streaming `GET /export/{path}.zip` with Zip-Slip protection, and wire sidebar subpages + export links in `apps/web`.

## Working Commands

- `pnpm --offline -r test:coverage` — verified green (`@notebook/shared` 18/18 @ `98.21%` lines, `@notebook/api` 17/17 @ `98.78%` lines, `@notebook/web` 23/23 @ `96.16%` lines / `89.82%` branches).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline typecheck` — verified green (0 errors, 0 warnings across workspaces + `e2e/`).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`97,962 B` gzipped JS vs `122,880 B` G5 cap).
- `pnpm --offline e2e` — verified green (`6/6` Chromium E2E + `@axe-core/playwright` WCAG 2.2 AA tests via `e2e/global-setup.ts`).
- `pnpm audit --audit-level=high` — verified green (`No known vulnerabilities found`).
- `pnpm --offline --filter @notebook/api test:integration` — requires `DATABASE_URL` pointing to real PostgreSQL (Docker/Postgres not installed locally on Windows; runs in CI `postgres:17-alpine`).

## Conventions That Are Easy to Forget

- Follow five-role order per milestone (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (no `dangerouslySetInnerHTML`, no `fs` path joining from user input).
- Every `references/` doc must carry `Source URL(s)`, `Retrieval date`, `Library / Spec version`, and `Verified` header lines.
- Use `SubmitEvent<HTMLFormElement>` instead of deprecated `FormEvent` with `@types/react@19.3.4`.
- Store/compare exact integer `updated_at_ms BIGINT` for conditional polling (`ADR-011`) and convert `pg` `BIGINT` string returns via `Number(...)`.
- Under `@typescript-eslint/unbound-method`, extract `vi.fn()` helpers into local variables before `expect(fn).not.toHaveBeenCalled()` when attached to interface objects.

## Gotchas

- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; always escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` with `text_pattern_ops` (`ADR-003`).
- **Trailing/repeated slashes & case**: `/MyPad//` normalizes to `mypad` (`ADR-004`). Reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) are rejected by `PathNormalizer`.
- **Polling payload**: Conditional `GET` with `lastUpdate` returns `{ changed: false }` **without** resending `body` when unchanged (and when `lastUpdate === 0` on absent pads).
- **Empty pads & lazy provisioning**: Do not insert a DB row when visiting an empty pad; saving empty text deletes the row.
- **Playwright `webServer` on Windows sandbox**: Playwright's `webServer` teardown uses `taskkill /T /F`, which hangs inside the Windows sandbox; `e2e/global-setup.ts` starts/closes Fastify in-process via `startE2EServer()` (`app.server.closeAllConnections()` + `app.close()`) and works cleanly both locally and in CI.
- **SPA vs `/api/*` 404s**: Reserved prefixes (`/api`, `/raw`, `/export`, `/ws`) intentionally return JSON 404 from Fastify rather than serving `index.html`; SPA invalid-path tests should navigate to non-reserved invalid pad URLs such as `/bad!path`.
- **pnpm v12 offline sandbox & build scripts**: Pass `--offline` inside the no-network sandbox; `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml` permits `tsx` / `esbuild` builds; root `typecheck` compiles `packages/shared` and `apps/api` before running `pnpm -r typecheck`.
- **Missing local binaries**: `docker`, `psql`, and `gitleaks` are absent on Windows `PATH`; real Postgres integration & Postgres-backed E2E run in CI (`postgres:17-alpine`).

## Open Questions for the Human

1. **Docker / PostgreSQL**: Will Docker Desktop or local PostgreSQL 17 be installed on Windows before M6 staging rehearsals?
2. **gitleaks CLI**: Will `gitleaks` be installed locally on Windows, or run only in CI (`gitleaks/gitleaks-action@v3`)?
3. **Hosting target (before M6)**: Confirm target platform (e.g., container host + managed Postgres + Cloudflare).

## Glossary

- **pad**: A collaborative plain-text document addressed by a normalized URL path.
- **path**: Canonical lowercase slash-separated pad identifier and primary key (`a-z0-9-_/`, max depth 10, max length 255).
- **parent_path**: Immediate parent folder path of a pad (empty string `""` for top-level pads), indexed for sidebar subpage queries.
- **lastUpdate**: Server modification timestamp (epoch ms) sent by polling clients to avoid re-downloading unchanged pad bodies.
- **version**: Monotonically increasing per-pad integer revision used for optimistic concurrency (`409 Conflict` on mismatch).
- **lazy provisioning**: Deferring database row creation until non-empty content is saved; deleting the row if saved content becomes empty.
