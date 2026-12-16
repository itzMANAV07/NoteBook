# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link, protected by an optional client-side Disguise Gate (`Section 15`).
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`) + `PollingSync` + `GatePage` (`apps/web`), Node + Fastify 5 + `@fastify/static` + `pg` 8 + `ioredis` 6 + `archiver` 8 (`apps/api`), Cloudflare Workers + Static Assets + D1 (`apps/worker`, `cf@1.1.0`, `fflate`), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17, Redis 7, pnpm 12 workspaces, Vitest 5, Playwright 1.66 + `@axe-core/playwright`, multi-stage Docker + `nginx:1.30-alpine`.
- **Hosting targets**:
  - Docker + `docker-compose.prod.yml` (`nginx:1.30-alpine`, `migrate`, `api`, `postgres:17-alpine`, `redis:7.4-alpine`).
  - Cloudflare Workers + Static Assets + D1 (`apps/worker`):
    - **Production**: Worker `notebook` (`https://notebook.myself-manav24.workers.dev`, Version `28aa36c1-570c-4c9f-a038-bf0b504e2dac`), D1 `notebook-db` (`f390adeb-3b8f-4112-877d-67e4de6914f7`), live with `GATE_MODE=first-visit`, `GATE_DEEPLINK=ask`, `GATE_RELOCK_MINUTES=0` (and instant rollback path to `GATE_MODE=off` Version `268376bf-dcd0-4869-b50b-de699b54a2fa`).
    - **Staging**: Worker `notebook-staging` (`https://notebook-staging.myself-manav24.workers.dev`, Version `d5f3352f-9c6f-46cb-946b-4ea5bf178628`), D1 `notebook-db-staging` (`a3746892-84af-40e6-a4ae-5c81be15cd0d`), live with `GATE_MODE=first-visit`, `GATE_DEEPLINK=ask`, `GATE_RELOCK_MINUTES=0`.

## Current State

- **Completed milestones**: **M0–M6**, **`@notebook/worker`**, and **Section 15 Disguise Gate** shipped cleanly to Cloudflare **staging** (`first-visit`), **production** (`GATE_MODE=off` verified -> `GATE_MODE=first-visit` live and verified), and merged to `main`.
- **Stretch / CI-only**:
  - `M7 Stretch` (`Yjs` CRDT WebSocket sync & client-side `#key` WebCrypto AES-256-GCM encryption) intentionally deferred outside M0–M6 + Section 15 scope.
  - Real PostgreSQL + Redis integration tests, Semgrep (`g2-semgrep`), `gitleaks`, and Docker/Trivy `g6-docker-and-trivy` execute in GitHub Actions (Docker, `psql`, `semgrep`, and `gitleaks` are absent locally on Windows).

## Working Commands

- `pnpm --offline -r test:coverage` — verified green across all 4 workspaces (`@notebook/shared` `20/20` @ `98.7%` lines, `@notebook/web` `45/45` @ `94.32%` lines, `@notebook/api` `40/40` @ `93.63%` lines, `@notebook/worker` `7/7` @ `95.16%` lines / `88.12%` branches).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline typecheck` — verified green (`0` errors, `0` warnings across all workspaces + `e2e/` + `scripts/`).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`101,022 B` gzipped JS vs `122,880 B` G5 cap; staging Worker `469.43 KiB` / `101.55 KiB` gzipped).
- `pnpm --offline e2e` — verified green (`12/12` Chromium E2E + `@axe-core/playwright` WCAG 2.2 AA tests: `4` Disguise Gate + `8` M3–M5 specs).
- `node scripts/smoke-test.mjs --base-url https://notebook-staging.myself-manav24.workers.dev --expect-gate` — verified green against live Cloudflare staging (`first-visit`).
- `node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-gate` — verified green against live Cloudflare production (`first-visit`, following `GATE_MODE=off` zero-regression verification).

## Conventions That Are Easy to Forget

- Follow five-role order (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (`no dangerouslySetInnerHTML`, `no` filesystem path joining from user input).
- Runtime gate configuration (`GATE_MODE`, `GATE_DEEPLINK`, `GATE_RELOCK_MINUTES`) flows exclusively via `GET /api/config` (`no-store`) and HTML responses carry `Cache-Control: no-cache`; never bake `GATE_*` into Vite build env.
- While gated/loading, never call `/api/pads/*` or `/api/subpages/*`, never push `404` into browser history (`replaceState` on unlock), and store at most `sessionStorage['passed'] = '1'` (`nothing` in `strict`).
- Use `SyntheticEvent<HTMLFormElement>` / `SubmitEvent<HTMLFormElement>` instead of deprecated `FormEvent` with `@types/react@19.3.4`.
- Store/compare exact integer `updated_at_ms BIGINT` for conditional polling (`ADR-011`) and convert `pg` `BIGINT` string returns via `Number(...)`.

## Gotchas

- **React state & synchronous clocks (`useGateState`)**: Never run `clock.nowMs()` or side effects inside React `setState(prev => ...)` updaters; maintain a `stateRef` updated synchronously at event dispatch so rapid `visibilitychange` bursts measure exact elapsed time cleanly.
- **CSS underline-only focus on `<input class="gate-input">`**: Override `:focus-visible` with `outline: none; border-bottom-width: 2px;` on `.gate-input` while retaining `2px solid` `3px`-offset outlines on `.gate-continue` and `.gate-open`.
- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` (`ADR-003`).
- **`archiver@8.0.0` streaming**: Call `void archive.finalize().catch(...)` and pass `archive` directly to Fastify `reply.send(archive)` (`ADR-015`).
- **Strict CSP (`style-src 'self'`)**: Never use inline React `style={{...}}` attributes in components (`ADR-017`).
- **Playwright `webServer` on Windows sandbox**: `e2e/global-setup.ts` starts/closes Fastify in-process (`startE2EServer()`).
- **pnpm v12 offline sandbox**: Pass `--offline` inside the no-network sandbox.
- **Missing local binaries**: `docker`, `psql`, `semgrep`, and `gitleaks` are absent on Windows `PATH`; CI runs those jobs on Ubuntu.

## Glossary

- **Disguise Gate**: Optional client-side `404 Not Found` entry cover (`GATE_MODE`, `GATE_DEEPLINK`, `GATE_RELOCK_MINUTES`) backed by `normalizePath` (`ADR-021`); disguise only, not access-control security.
- **pad / path / parent_path**: Collaborative plain-text document, canonical lowercase slash-separated key (`a-z0-9-_/`, max depth 10, max length 255), and immediate parent path (`""` for root-level pads).
- **lastUpdate / version / lazy provisioning**: Server epoch-ms polling token, optimistic-concurrency revision (`409` on mismatch), and deferred row insert/empty-delete lifecycle.
