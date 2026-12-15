# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`) (`apps/web`), Node + Fastify 5 + `@fastify/static` + `pg` 8 (`apps/api`), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17 (`pads` PK + `parent_path` + `text_pattern_ops`), Redis 7 (M5+), pnpm 12 workspaces, Vitest 5, Playwright (M3+), Docker Compose.
- **Hosting target**: TBD before M6 (Open Question — simplest target is container host + managed PostgreSQL + Cloudflare edge).

## Current State

- **Active milestone**: **M2 Postgres and REST (Days 2 to 3)** — implementation, unit/route tests, migrations, and CI Postgres job complete on `milestone/m2-postgres-rest`; awaiting human approval (and local Docker/Postgres availability to execute `test:integration` locally) before M3.
- **Last green commit**: `c7d11c9` (`main` — M1 router and editor shell).
- **What is next**:
  1. Human reviews `m2-walkthrough.md` and approves M2 (optionally runs `test:integration` against Docker/Postgres or relies on CI `postgres:17-alpine`).
  2. Start **M3 (Sync and autosave)**: Designer & Architect handoffs -> `PollingSync` (`SyncStrategy`) debounced POST + `beforeunload`/`visibilitychange` flush + visible-tab conditional polling -> non-destructive conflict notice + offline backoff -> Playwright 2-tab E2E + `@axe-core/playwright` (`G3`/`G4`).

## Working Commands

- `pnpm --offline -r test:coverage` — verified green (`@notebook/shared` 18/18 @ 98.21%, `@notebook/api` 17/17 @ 98.78%, `@notebook/web` 5/5 @ 95.41%).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline typecheck` — verified green (0 errors, 0 warnings).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`95,332 B` gzipped JS vs `122,880 B` G5 cap).
- `pnpm audit --audit-level=high` — verified green (`No known vulnerabilities found`).
- `pnpm --offline --filter @notebook/api test:integration` — requires `DATABASE_URL` pointing to real PostgreSQL (Docker/Postgres not installed locally on Windows).

## Conventions That Are Easy to Forget

- Follow five-role order per milestone (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (no `dangerouslySetInnerHTML`, no `fs` path joining from user input).
- Every `references/` doc must carry `Source URL(s)`, `Retrieval date`, `Library / Spec version`, and `Verified` header lines.
- Use `SubmitEvent<HTMLFormElement>` instead of deprecated `FormEvent` with `@types/react@19.3.4`.
- Store/compare exact integer `updated_at_ms BIGINT` for conditional polling (`ADR-011`) and convert `pg` `BIGINT` string returns via `Number(...)`.

## Gotchas

- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; always escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` with `text_pattern_ops` (`ADR-003`).
- **Trailing/repeated slashes & case**: `/MyPad//` normalizes to `mypad` (`ADR-004`). Reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) are rejected by `PathNormalizer`.
- **Polling payload**: Conditional `GET` with `lastUpdate` returns `{ changed: false }` **without** resending `body` when unchanged (and when `lastUpdate === 0` on absent pads).
- **Empty pads & lazy provisioning**: Do not insert a DB row when visiting an empty pad; saving empty text deletes the row.
- **pnpm v12 offline sandbox & build scripts**: Pass `--offline` inside the no-network sandbox; `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml` permits `tsx` / `esbuild` builds; root `typecheck` compiles `packages/shared` first so `apps/api` sees updated `.d.ts` declarations.
- **Missing local binaries**: `docker`, `psql`, and `gitleaks` are absent on Windows `PATH`; real Postgres integration tests run in CI (`postgres:17-alpine`) until Docker/Postgres is installed locally.

## Open Questions for the Human

1. **Docker / PostgreSQL**: Will Docker Desktop or local PostgreSQL 17 be installed on Windows before M3 Playwright multi-tab E2E (`M3` tests full browser <-> Fastify <-> Postgres)?
2. **gitleaks CLI**: Will `gitleaks` be installed locally on Windows, or run only in CI (`gitleaks/gitleaks-action@v3`)?
3. **Hosting target (before M6)**: Confirm target platform (e.g., container host + managed Postgres + Cloudflare).

## Glossary

- **pad**: A collaborative plain-text document addressed by a normalized URL path.
- **path**: Canonical lowercase slash-separated pad identifier and primary key (`a-z0-9-_/`, max depth 10, max length 255).
- **parent_path**: Immediate parent folder path of a pad (empty string `""` for top-level pads), indexed for sidebar subpage queries.
- **lastUpdate**: Server modification timestamp (epoch ms) sent by polling clients to avoid re-downloading unchanged pad bodies.
- **version**: Monotonically increasing per-pad integer revision used for optimistic concurrency (`409 Conflict` on mismatch).
- **lazy provisioning**: Deferring database row creation until non-empty content is saved; deleting the row if saved content becomes empty.
