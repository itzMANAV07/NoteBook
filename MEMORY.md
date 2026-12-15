# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`) + `PollingSync` (`apps/web`), Node + Fastify 5 + `@fastify/static` + `pg` 8 (`apps/api`), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17 (`pads` PK + `parent_path` + `text_pattern_ops`), Redis 7 (M5+), pnpm 12 workspaces, Vitest 5, Playwright 1.66 + `@axe-core/playwright`, Docker Compose.
- **Hosting target**: TBD before M6 (Open Question — simplest target is container host + managed PostgreSQL + Cloudflare edge).

## Current State

- **Active milestone**: **M5 Hardening (Day 7)** — implemented, tested (`81` unit tests, `8` Playwright E2E + axe tests), and documented (`docs/handoffs/m5-qa-report.md`) on `milestone/m5-hardening`; ready to commit/merge into `main` and begin **M6 Deploy & scale**.
- **Last green commit**: `2c2f251` (`main` — M4 Subpages, ZIP, raw merged cleanly).
- **Local preview**: Running on `http://127.0.0.1:3000` (M5 hardened server + in-memory repository daemon outside sandbox).
- **What is next**:
  1. Human approves **M5 walkthrough** -> commit on `milestone/m5-hardening`, merge to `main`, and start **M6 Deploy & scale** (`Dockerfile`, production compose, Redis write coalescing, smoke checks, monitoring, runbook, CI/CD).
  2. Push verified repository to `https://github.com/itzMANAV07/NoteBook` once M6 is complete cleanly (production deploy stays gated on explicit human approval).

## Working Commands

- `pnpm --offline -r test:coverage` — verified green (`@notebook/shared` 18/18 @ `98.33%` lines, `@notebook/api` 35/35 @ `92.84%` lines / `RateLimiter` `95.23%`, `@notebook/web` 28/28 @ `96.56%` lines / `88.96%` branches).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline typecheck` — verified green (0 errors, 0 warnings across workspaces + `e2e/`).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`99,045 B` gzipped JS vs `122,880 B` G5 cap).
- `pnpm --offline e2e` — verified green (`8/8` Chromium E2E + `@axe-core/playwright` WCAG 2.2 AA tests via `e2e/global-setup.ts`).
- `pnpm audit --audit-level=high` — exits `0` (`0` high/critical; `2` upstream moderate advisories inside transitive `archiver > readdir-glob > minimatch`).
- `pnpm --offline --filter @notebook/api test:integration` — requires `DATABASE_URL` + `REDIS_URL` (absent locally on Windows; runs in CI `postgres:17-alpine` + `redis:7.4-alpine`).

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
- **`archiver@8.0.0` streaming**: Uses named `ZipArchive` (not default factory export); call `void archive.finalize().catch(...)` and pass `archive` directly to Fastify `reply.send(archive)` rather than awaiting `finalize()` pre-send (`ADR-015`).
- **Strict CSP (`style-src 'self'`)**: Never use inline React `style={{...}}` attributes in components; add CSS utility classes in `tokens.css` so browsers emit zero CSP violations (`ADR-017`).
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
