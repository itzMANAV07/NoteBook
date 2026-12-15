# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite + React + CodeMirror 6 (`apps/web`), Node + Fastify (`apps/api`), shared Zod/normalizer (`packages/shared`), PostgreSQL 17 (`path` PK, `parent_path` index, `text_pattern_ops`), Redis 7 (M5+ rate limiting & M6+ write coalescing), pnpm workspaces, Vitest, Playwright + `@axe-core/playwright`, Docker Compose.
- **Hosting target**: TBD before M6 (Open Question — simplest target is container host + managed PostgreSQL + Cloudflare edge).

## Current State

- **Active milestone**: **M0 Governance bootstrap (Day 0)** — completed, awaiting human approval before starting M1.
- **Last green commit**: None yet (`git init` run `2026-12-15`; files ready to stage/commit upon M0 approval).
- **What is next**:
  1. Human reviews `m0-walkthrough.md` artifact and approves M0.
  2. Start **M1 (Router and editor shell)** on branch `milestone/m1-router-editor-shell`: Designer handoff -> human design approval -> Architect handoff -> Developer (`PathNormalizer` tests first + shell) -> QA.

## Working Commands

- `git init` — verified (`git version 2.56.1.windows.1`).
- `node -v` — verified (`v26.14.0`; `PLAN.md` targets Node 22+ in CI/Docker).
- `pnpm -v` — verified (`12.29.0` installed globally at `%APPDATA%\npm`).
- `pnpm gates:fast` — verified green in M0 (`prettier --check .`, `eslint .`, workspace `typecheck`, workspace `test:unit`).
- `pnpm audit --audit-level=high` — verified green (`No known vulnerabilities found`).
- `pnpm secrets:check` — fails locally until `gitleaks` CLI is installed on Windows; runs in GitHub Actions via `gitleaks/gitleaks-action@v3`.

## Conventions That Are Easy to Forget

- Follow five-role order per milestone (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (no `dangerouslySetInnerHTML`, no `fs` path joining from user input).
- Every `references/` doc must carry `Source URL(s)`, `Retrieval date`, `Library / Spec version`, and `Verified` header lines.

## Gotchas

- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; always escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` with a `text_pattern_ops` index (see `ADR-003`).
- **Trailing/repeated slashes & case**: `/MyPad//` must normalize to `mypad` (`ADR-004`). Reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) must never resolve to pads.
- **Polling payload**: Conditional `GET` with `lastUpdate` must return `{ changed: false }` **without** resending `body` when unchanged (`ADR-002`).
- **Empty pads & lazy provisioning**: Do not insert a DB row when visiting an empty pad; saving empty text deletes the row.
- **pnpm v12 offline sandbox**: `pmOnFail: ignore` in `pnpm-workspace.yaml` prevents `pnpm` from attempting registry lookups for `packageManager` inside offline sandboxes.
- **TypeScript + ESLint compatibility**: `typescript-eslint` v8 supports TypeScript `<6.1.0`; TypeScript 7.x (`tsgo`) is incompatible with standard `typescript-eslint` v8 AST tooling, so TS is pinned to `5.9.3`, and `eslint` is pinned to `9.39.2` for `eslint-plugin-jsx-a11y@6.10.2`.
- **Missing external spec & local binaries**: Separate `dontpad-behavior.md` research text was not attached (`references/dontpad-behavior.md` is `Verified: partial` from Master Plan PDF + public conventions); `docker` and `gitleaks` are not currently installed on Windows `PATH`.

## Open Questions for the Human

1. **Hosting target (before M6)**: Confirm target platform (e.g., container host + managed Postgres + Cloudflare).
2. **Docker / local binaries**: Confirm whether Docker Desktop (needed before M2 integration tests) and `gitleaks` CLI (needed for local `pnpm secrets:check`) will be installed locally on Windows.
3. **Optional M7 scope**: Confirm priority on Yjs real-time sync, client-side AES-GCM Private Link mode, and optional pad password lock after M5/M6.

## Glossary

- **pad**: A collaborative plain-text document addressed by a normalized URL path.
- **path**: Canonical lowercase slash-separated pad identifier and primary key (`a-z0-9-_/`, max depth 10, max length 255).
- **parent_path**: Immediate parent folder path of a pad (empty string `""` for top-level pads), indexed for sidebar subpage queries.
- **lastUpdate**: Server modification timestamp (epoch ms) sent by polling clients to avoid re-downloading unchanged pad bodies.
- **version**: Monotonically increasing per-pad integer revision used for optimistic concurrency (`409 Conflict` on mismatch).
- **lazy provisioning**: Deferring database row creation until non-empty content is saved; deleting the row if saved content becomes empty.
