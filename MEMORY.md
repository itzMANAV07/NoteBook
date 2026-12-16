# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`) + `PollingSync` (`apps/web`), Node + Fastify 5 + `@fastify/static` + `pg` 8 + `ioredis` 6 + `archiver` 8 (`apps/api`), Cloudflare Workers + Static Assets + D1 (`apps/worker`, `cf@1.1.0`, `fflate`), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17, Redis 7, pnpm 12 workspaces, Vitest 5, Playwright 1.66 + `@axe-core/playwright`, multi-stage Docker + `nginx:1.30-alpine`.
- **Hosting targets**:
  - Docker + `docker-compose.prod.yml` (`nginx:1.30-alpine`, `migrate`, `api`, `postgres:17-alpine`, `redis:7.4-alpine`).
  - Cloudflare Workers + Static Assets + D1 (`apps/worker`): live D1 database `notebook-db` (`f390adeb-3b8f-4112-877d-67e4de6914f7`) provisioned & migrated on account `445c5957b251ca87e13dd54bad52ff8f` (`myself-manav.workers.dev`); `cf deploy --prebuilt --dry-run` verified (`awaiting cf auth login` or `CLOUDFLARE_API_TOKEN` for live upload).

## Current State

- **Completed milestones**: **M0–M6** plus **`@notebook/worker`** Cloudflare D1/Assets adapter ready for final authenticated `cf deploy`.
- **Local preview**: Running rebuilt M6 build on `http://127.0.0.1:3000` (with `CoalescingPadRepository` + `InMemoryWriteBufferStore` + `MetricsRegistry`, outside sandbox, verified via `scripts/smoke-test.mjs` and `/api/metrics`).
- **Remaining / Stretch**:
  - Live Cloudflare Worker upload requires local `pnpm --filter @notebook/worker exec cf auth login` (interactive browser OAuth) or `CLOUDFLARE_API_TOKEN`.
  - `M7 Stretch` (`Yjs` CRDT WebSocket sync & client-side `#key` WebCrypto AES-256-GCM encryption) intentionally deferred outside M0–M6 scope.
  - Real PostgreSQL + Redis integration tests, Semgrep (`g2-semgrep`), `gitleaks`, and Docker/Trivy `g6-docker-and-trivy` execute in GitHub Actions (Docker, `psql`, `semgrep`, and `gitleaks` are absent locally on Windows).

## Working Commands

- `pnpm --offline -r test:coverage` — verified green across all 4 workspaces (`@notebook/shared` `18/18` @ `98.33%` lines, `@notebook/web` `28/28` @ `96.56%` lines, `@notebook/api` `39/39` @ `93.50%` lines, `@notebook/worker` `7/7` @ `95.11%` lines / `87.90%` branches).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline typecheck` — verified green (`0` errors, `0` warnings across all workspaces + `e2e/` + `scripts/`).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`99,045 B` gzipped JS vs `122,880 B` G5 cap; Worker Build Output `v1` `468.46 KiB` / `101.26 KiB` gzipped).
- `pnpm --offline --filter @notebook/worker exec cf deploy --prebuilt --dry-run` — verified green (`env.DB (notebook-db)` + `env.ASSETS`).
- `pnpm --offline e2e` — verified green (`8/8` Chromium E2E + `@axe-core/playwright` WCAG 2.2 AA tests via `e2e/global-setup.ts`).
- `node scripts/smoke-test.mjs --base-url http://127.0.0.1:3000` — verified green against local preview (`GET /api/health`, `/robots.txt`, `/` SPA, save/read pad, `/raw/*.txt`, `/export/*.zip`, delete pad, security headers).
- `pnpm audit --audit-level=high` — exits `0` (`0` high/critical; `2` upstream moderate advisories).

## Conventions That Are Easy to Forget

- Follow five-role order per milestone (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (no `dangerouslySetInnerHTML`, no `fs` path joining from user input).
- Every `references/` doc must carry `Source URL(s)`, `Retrieval date`, `Library / Spec version`, and `Verified` header lines.
- Use `SubmitEvent<HTMLFormElement>` instead of deprecated `FormEvent` with `@types/react@19.3.4`.
- Store/compare exact integer `updated_at_ms BIGINT` for conditional polling (`ADR-011`) and convert `pg` `BIGINT` string returns via `Number(...)`.
- Under `@typescript-eslint/unbound-method`, extract `vi.fn()` helpers cleanly and parameterize Vitest mocks (`vi.fn<Interface['method']>(...)`) so ESLint `strictTypeChecked` passes with zero `any`.

## Gotchas

- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; always escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` with `text_pattern_ops` (`ADR-003`).
- **Coalesced monotonic versions**: `CoalescingPadRepository` passes `targetVersion` to `PostgresPadRepository.savePad` so N Redis-buffered edits flush in one SQL `INSERT`/`UPDATE` without losing `409 Conflict` monotonic versioning (`ADR-018`).
- **Polling payload**: Conditional `GET` with `lastUpdate` returns `{ changed: false }` **without** resending `body` when unchanged (and when `lastUpdate === 0` on absent pads).
- **Empty pads & lazy provisioning**: Do not insert a DB row when visiting an empty pad; saving empty text deletes the row.
- **`archiver@8.0.0` streaming**: Uses named `ZipArchive`; call `void archive.finalize().catch(...)` and pass `archive` directly to Fastify `reply.send(archive)` rather than awaiting `finalize()` pre-send (`ADR-015`).
- **Strict CSP (`style-src 'self'`)**: Never use inline React `style={{...}}` attributes in components; add CSS utility classes in `tokens.css` so browsers emit zero CSP violations (`ADR-017`).
- **Playwright `webServer` on Windows sandbox**: `e2e/global-setup.ts` starts/closes Fastify in-process (`startE2EServer()`) to avoid `taskkill /T /F` hangs in the Windows command sandbox.
- **pnpm v12 offline sandbox & build scripts**: Pass `--offline` inside the no-network sandbox; root `typecheck` compiles `packages/shared` and `apps/api` before running `pnpm -r typecheck`.
- **Missing local binaries**: `docker`, `psql`, `semgrep`, and `gitleaks` are absent on Windows `PATH`; CI runs those jobs on Ubuntu (`postgres:17-alpine`, `redis:7.4-alpine`, `semgrep/semgrep`, Trivy).

## Glossary

- **pad**: A collaborative plain-text document addressed by a normalized URL path.
- **path**: Canonical lowercase slash-separated pad identifier and primary key (`a-z0-9-_/`, max depth 10, max length 255).
- **parent_path**: Immediate parent folder path of a pad (empty string `""` for top-level pads), indexed for sidebar subpage queries.
- **lastUpdate**: Server modification timestamp (epoch ms) sent by polling clients to avoid re-downloading unchanged pad bodies.
- **version**: Monotonically increasing per-pad integer revision used for optimistic concurrency (`409 Conflict` on mismatch).
- **lazy provisioning**: Deferring database row creation until non-empty content is saved; deleting the row if saved content becomes empty.
