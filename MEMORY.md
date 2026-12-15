# NoteBook Memory (Persistent Project Context)

> Keep under 300 lines. Facts only (no speculation). Never store secrets or personal data. Update at the end of every task.

## Project Snapshot

- **What it is**: Loginless, auto-saving public notepad clone of Dontpad (`NoteBook`), where normalized URL paths act as primary key, virtual folder hierarchy, and shareable link.
- **Stack**: TypeScript (strict), Vite 8 + React 19 + `<textarea>` (`PadEditor`, swappable for CodeMirror 6) (`apps/web`), Node + Fastify (`apps/api`, M2), shared Zod 4/normalizer (`packages/shared`), PostgreSQL 17 (M2+), Redis 7 (M5+), pnpm 12 workspaces, Vitest 5, Playwright + `@axe-core/playwright` (M3+), Docker Compose.
- **Hosting target**: TBD before M6 (Open Question — simplest target is container host + managed PostgreSQL + Cloudflare edge).

## Current State

- **Active milestone**: **M1 Router and editor shell (Day 1)** — Developer & QA checks complete (`packages/shared` + `apps/web`), awaiting human approval before M2.
- **Last green commit**: `1568e80` (`main` — M0 governance bootstrap; M1 work ready on branch `milestone/m1-router-editor-shell`).
- **What is next**:
  1. Human reviews & approves M1 deliverables (`m1-walkthrough.md`).
  2. Start **M2 (Postgres and REST)**: Designer/Architect contracts -> PostgreSQL schema + migrations (`pads` table, `parent_path` index, `text_pattern_ops` index) -> Fastify REST API (`GET ?lastUpdate`, `POST` with optimistic `version` / `409` / delete on empty) -> real Postgres integration tests.

## Working Commands

- `pnpm --offline -r test:coverage` — verified green (`@notebook/shared` 17/17 tests, 98.07% coverage; `@notebook/web` 5/5 tests, 95.41% coverage).
- `pnpm --offline format:check` & `pnpm --offline lint` & `pnpm --offline -r typecheck` — verified green (0 errors).
- `pnpm --offline -r build && pnpm --offline check:bundle` — verified green (`94,320 B` gzipped JS vs `122,880 B` G5 cap).
- `pnpm --dir apps/web --offline preview` — verified in Chrome on `http://127.0.0.1:4173`.
- `pnpm audit --audit-level=high` — verified in M0 (`No known vulnerabilities found`); re-run with `BypassSandbox: true` after package additions.

## Conventions That Are Easy to Forget

- Follow five-role order per milestone (`Designer -> Architect -> Developer -> QA -> Deployer`), writing handoffs under `docs/handoffs/`.
- Never install a package, skill, or MCP server without adding it to `docs/SKILLS_MCP_AUDIT.md` first.
- All pad content and paths must be rendered strictly as text (no `dangerouslySetInnerHTML`, no `fs` path joining from user input).
- Every `references/` doc must carry `Source URL(s)`, `Retrieval date`, `Library / Spec version`, and `Verified` header lines.
- Use `SubmitEvent<HTMLFormElement>` instead of deprecated `FormEvent` with `@types/react@19.3.4`.

## Gotchas

- **PostgreSQL `LIKE` with `_`**: `_` is a valid path character AND a single-char `LIKE` wildcard; always escape `\`, `%`, `_` (`ESCAPE '\'`) or use `starts_with()` with a `text_pattern_ops` index (see `ADR-003`).
- **Trailing/repeated slashes & case**: `/MyPad//` normalizes to `mypad` (`ADR-004`). Reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) are rejected by `PathNormalizer`.
- **Polling payload**: Conditional `GET` with `lastUpdate` must return `{ changed: false }` **without** resending `body` when unchanged (`ADR-002`).
- **Empty pads & lazy provisioning**: Do not insert a DB row when visiting an empty pad; saving empty text deletes the row.
- **pnpm v12 offline sandbox**: Running `pnpm -r` or `pnpm --filter` inside the no-network sandbox stalls trying to verify lockfile/supply-chain metadata unless `--offline` is passed; `pmOnFail: ignore` in `pnpm-workspace.yaml` handles `packageManager` checks.
- **ESLint `projectService` & config files**: `apps/web/vite.config.ts` and `packages/shared/vitest.config.ts` require dedicated `tsconfig.node.json` files referenced in `eslint.config.mjs` so `strictTypeChecked` rules (`strictNullChecks`) work properly.
- **jsdom `replaceState('///')`**: `window.history.replaceState` treats `'///'` as an invalid protocol-relative URL in jsdom; test `'///'` normalization via `classifyRoute('///')` directly.
- **Missing external spec & local binaries**: `references/dontpad-behavior.md` is `Verified: partial`; `docker` and `gitleaks` are not currently installed on Windows `PATH` (`docker` is needed starting in M2).

## Open Questions for the Human

1. **Docker / PostgreSQL (needed for M2)**: How should PostgreSQL run locally on Windows for M2 integration tests (install Docker Desktop or local PostgreSQL)?
2. **gitleaks CLI**: Will `gitleaks` be installed locally on Windows for `pnpm secrets:check`, or run only in CI (`gitleaks/gitleaks-action@v3`)?
3. **Hosting target (before M6)**: Confirm target platform (e.g., container host + managed Postgres + Cloudflare).

## Glossary

- **pad**: A collaborative plain-text document addressed by a normalized URL path.
- **path**: Canonical lowercase slash-separated pad identifier and primary key (`a-z0-9-_/`, max depth 10, max length 255).
- **parent_path**: Immediate parent folder path of a pad (empty string `""` for top-level pads), indexed for sidebar subpage queries.
- **lastUpdate**: Server modification timestamp (epoch ms) sent by polling clients to avoid re-downloading unchanged pad bodies.
- **version**: Monotonically increasing per-pad integer revision used for optimistic concurrency (`409 Conflict` on mismatch).
- **lazy provisioning**: Deferring database row creation until non-empty content is saved; deleting the row if saved content becomes empty.
