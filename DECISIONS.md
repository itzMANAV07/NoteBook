# Architecture Decision Records & Iteration Log

Format per ADR: `ADR-NNN Title` — Status (`proposed`, `accepted`, `superseded`), Date, Context, Decision, Alternatives considered, Consequences.

---

## ADR-001 TypeScript strict monorepo with pnpm workspaces

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: NoteBook shares path normalization logic, Zod validation schemas, and API response contracts between the React client (`apps/web`) and Fastify server (`apps/api`).
- **Decision**: Use a single TypeScript (`strict: true`) monorepo managed with `pnpm` workspaces (`apps/web`, `apps/api`, `packages/shared`). Pin TypeScript to `5.9.3` (below `6.1.0`) for full compatibility with `typescript-eslint` v8 and ESLint 9 flat config.
- **Alternatives considered**: Separate repos for frontend/backend (causes contract drift); npm workspaces (slower/less strict phantom dependency isolation); TypeScript 7 (`tsgo`, breaks `typescript-eslint` AST plugins).
- **Consequences**: Shared types and validators live in `packages/shared`, guaranteeing single-source schema validation across client, server, and tests.

## ADR-002 Sync v1 is debounced POST plus conditional polling with optimistic version check; Yjs over WebSocket is deferred to M7

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: NoteBook needs immediate Dontpad-style autosave and multi-tab refresh without the operational complexity of CRDT WebSocket clustering in MVP milestones.
- **Decision**: Implement `SyncStrategy` abstraction (`PollingSync` in M3, `YjsSync` in M7). Sync v1 uses debounced `POST` (500–1000 ms + flush on `beforeunload`/`visibilitychange`) carrying `baseVersion` (returning HTTP `409` with current body/version on conflict) and conditional polling every 1–2 s while tab is visible using `lastUpdate` (returning `{ changed: false }` without `body` when unchanged).
- **Alternatives considered**: WebSockets/CRDT from Day 1 (higher complexity for M1–M4); blind last-write-wins without version checks (causes silent data loss).
- **Consequences**: Clean MVP delivery with non-destructive conflict notices; `SyncStrategy` interface enables swapping in `YjsSync` in M7 without rewriting UI components.

## ADR-003 PostgreSQL with `path` primary key, `parent_path` index and `text_pattern_ops` index

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Pads are looked up by exact path, sidebar lists direct children via `parent_path`, and ZIP export queries all descendants under a path prefix (even when paths contain `_` or database locale is UTF-8).
- **Decision**: Store pads in PostgreSQL with `path TEXT PRIMARY KEY`, a B-tree index on `parent_path`, and a B-tree index on `path text_pattern_ops`. Escape `%`, `_`, and `\` in `LIKE` queries (`ESCAPE '\'`) or use `starts_with()`.
- **Alternatives considered**: `ltree` extension (restricts valid characters like `-` without encoding); standard B-tree on UTF-8 locale (cannot accelerate prefix `LIKE` queries).
- **Consequences**: Fast exact reads, fast direct-child sidebar queries, and index-backed subtree scans for `.zip` exports, while preventing `_` wildcard matching bugs.

## ADR-004 Paths are lowercased and normalized, as the research spec states

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: URL paths act as the pad primary key and sharing link; inconsistent trailing slashes or mixed casing create duplicate fragmented pads.
- **Decision**: `PathNormalizer` lowercases all characters, strips leading/trailing slashes, collapses repeated slashes, restricts characters to `[a-z0-9\-_/]`, enforces max depth `10` and max length `255`, and rejects reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`). Revisit only if case-sensitive Dontpad parity is explicitly requested later.
- **Alternatives considered**: Preserving case sensitivity (fragments pads on `/MyPad` vs `/mypad` and complicates URL sharing).
- **Consequences**: Canonical single pad per logical path; client/URL routing redirects or normalizes deterministically on both frontend and backend.

## ADR-005 No authentication; privacy by URL obscurity; abuse controls mandatory

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Core product UX requires zero signup/login so any URL immediately opens an editable pad. Public anonymous text hosts attract spam, malware staging, and scraping.
- **Decision**: Ship without authentication (`Auth: none`), while treating abuse controls (M5: 512 KB payload cap, strict Redis rate limits on `POST` and `.zip`, `noindex`/`robots.txt`, `nosniff`/`text/plain` on raw, strict CSP, abuse report endpoint, TTL pruning) as mandatory before any public launch.
- **Alternatives considered**: Requiring user accounts (violates Dontpad core product premise); adding security controls after launch (unacceptable abuse risk).
- **Consequences**: Frictionless UX combined with defense-in-depth operational safety; M7 optionally adds client-side AES-GCM encryption and optional pad password lock.

## ADR-006 Fastify serves the API and the built SPA from one origin (no CORS)

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Splitting frontend and API origins requires CORS configuration, preflight latency, and extra deployment coordination.
- **Decision**: In production/staging and unified builds, Fastify (`apps/api`) serves both JSON/export routes (`/api/*`, `/raw/*`, `/export/*`, `/ws/*`) and the built Vite SPA assets (`@fastify/static`) from a single origin. During local dev, Vite proxies API requests to Fastify.
- **Alternatives considered**: Separate CDN origin + API domain with CORS allowlists.
- **Consequences**: Zero CORS surface in production, simpler CSP (`default-src 'self'`), and a single deployable container artifact.

## ADR-007 Redis introduced in M5/M6 for rate limiting and write coalescing, behind interfaces so it is optional in dev

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Distributed rate limiting (M5), write coalescing (M6), and multi-node Yjs Pub/Sub (M7) require shared low-latency state, whereas early milestones (M1–M4) and unit tests should not break if Redis is absent.
- **Decision**: Define `RateLimitStore` (and write-coalescing/pub-sub interfaces) in the domain layer; inject an in-memory adapter during early dev/unit tests and inject the Redis (`ZSET` + Lua sliding window) adapter from M5/M6 onward.
- **Alternatives considered**: Hard dependency on Redis from M1 (slows M1–M4 iteration); Postgres-based rate limiting (adds unnecessary DB write load).
- **Consequences**: Clean testability and graceful local development while providing atomic distributed enforcement in staging/production.

## ADR-008 How Antigravity loads `AGENTS.md` in this version

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Master Plan Section 1 & STEP 1 require verifying how this Antigravity version discovers project rules (`AGENTS.md`) and ensuring `AGENTS.md` is active.
- **Decision**: Verified directly from Antigravity's built-in `agy-customizations` docs (`docs/rules.md`, `SKILL.md`) and `antigravity.google/docs/rules.md`: Antigravity 2.x automatically walks upward from the current working directory to the `.git` repository root and loads `<repo-root>/AGENTS.md` unconditionally into context (capped at 24 KB per file and deduplicated within the 20,000-token rules budget). Legacy static `.md` workflows are deprecated in favor of Skills (`.agents/skills/*/SKILL.md`) and Dynamic Workflows (`run_workflow`). Therefore, keeping a single concise `AGENTS.md` (< 24 KB) at `d:\Hackathon Projects\NoteBook\AGENTS.md` makes project rules effective automatically without duplicating files into `.agents/rules/`.
- **Alternatives considered**: Copying `AGENTS.md` into `.agents/rules/agents.md` (unnecessary duplication consuming double rules budget, though deduplicated by path).
- **Consequences**: `AGENTS.md` is live on every conversation turn in this workspace; operational workflows stay documented in `WORKFLOWS.md` and `docs/ROLES.md`.

## ADR-009 Plain `<textarea>` editor in M1 (`PadEditor`), keeping `Editor` abstraction swappable for CodeMirror 6

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: `PLAN.md` §2 notes `Vite + React + CodeMirror 6 (or plain textarea in M1)`, while Gate G5 mandates `<= 120 KB` gzipped initial JS for MVP and Gate G3 requires strict WCAG 2.2 AA accessibility.
- **Decision**: Implement M1's `PadEditor` as an accessible, full-viewport controlled `<textarea>` behind a clean component boundary (`value`, `onChange`, `ariaLabel`, `readOnly`). CodeMirror 6 can be layered behind this same boundary or code-split later if syntax/line-number features are needed without breaking the 120 KB initial bundle budget.
- **Alternatives considered**: Bundling CodeMirror 6 directly into M1 initial chunk (adds bundle overhead before backend/sync exist).
- **Consequences**: Smaller initial bundle (`<< 120 KB` gzipped), native screen-reader/IME/zoom support out of the box, and clean upgrade seam if CodeMirror 6 is introduced later.

## ADR-010 Canonical `PathNormalizer` rules & `classifyRoute` separation

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: `/` (root path) must serve a usable entry experience without creating a DB pad with empty string primary key `""`, whereas `/api/*`, `/raw/*`, `/export/*`, `/ws/*`, `/assets/*`, `/robots.txt`, `/favicon.ico` must never resolve as pads, and client/server must agree identically on valid paths.
- **Decision**: Export both `normalizePath(raw): Result<NormalizedPadPath, PathNormalizationError>` (which rejects empty paths with `EMPTY_PATH` for API/DB safety) and `classifyRoute(pathname)` (which treats `/` as `{ kind: 'root' }`, valid normalized paths as `{ kind: 'pad', needsCanonicalRedirect }`, and invalid/reserved paths as `{ kind: 'invalid', error }`).
- **Alternatives considered**: Allowing `""` as a stored pad path (breaks `parent_path` distinction between root-level pads and the root itself).
- **Consequences**: Clean separation between root landing UI and valid stored pad keys, with zero ambiguity across `apps/web`, `apps/api`, and `packages/shared`.

## ADR-011 Store exact epoch millisecond `updated_at_ms` alongside `updated_at TIMESTAMPTZ`

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Sync v1 conditional polling passes `lastUpdate` (integer epoch milliseconds) to avoid resending unchanged pad bodies (`GET /api/pads/*?lastUpdate=...`). Deriving epoch milliseconds dynamically from PostgreSQL `TIMESTAMPTZ` can introduce microsecond truncation or rounding mismatches against JavaScript integer timestamps.
- **Decision**: Store `updated_at_ms BIGINT NOT NULL` (from injected `Clock.nowMs()`) alongside `updated_at TIMESTAMPTZ NOT NULL` on the `pads` table, returning and comparing exact integer `updated_at_ms` values.
- **Alternatives considered**: Converting `TIMESTAMPTZ` with `EXTRACT(EPOCH FROM updated_at) * 1000` on every read (risks floating-point rounding drift and spurious `changed: true` polls).
- **Consequences**: Exact integer conditional polling (`changed: false` reliably omits `body`) and deterministic `Clock` injection in unit tests.

## ADR-012 Conditional `413` on oversized JSON body + `apps/api` dependency injection boundary

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: `SavePadBodySchema` checks UTF-8 byte length of `body <= 524,288` (`512 KB`), while Fastify parses JSON payloads and unit tests must run rapidly even when PostgreSQL is separated into integration tests.
- **Decision**: Wrap Fastify in `buildApp({ padRepo, clock, webDistDir })` so route/service unit tests inject a mock/in-memory `PadRepository` via `fastify.inject()`, while `PostgresPadRepository` runs dedicated integration tests against real PostgreSQL. Fastify `bodyLimit` caps total HTTP JSON envelope at `540,672` bytes (`512 KB + 16 KB` overhead) and Zod enforces exact `524,288` UTF-8 bytes on `body`, mapping both to HTTP `413`.
- **Alternatives considered**: Coupling routes directly to a module-level `pg.Pool` singleton (breaks unit testability and violates Dependency Inversion).
- **Consequences**: Fast, isolated route/service tests and clean separation from PostgreSQL integration tests.

## ADR-013 Single-flight `PollingSync` serialization & `fetch(..., { keepalive: true })` unload flush

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Rapid typing overlapping a debounced `POST` or `visibilitychange` flush would fire concurrent `POST`s with identical `baseVersion`, triggering false self-`409` conflicts. Additionally, `navigator.sendBeacon` defaults to `text/plain` unless wrapped in a `Blob` and offers less predictable `application/json` handling with Fastify.
- **Decision**: Serialize writes inside `PollingSync` via a single-flight lock (coalescing any edits made during an in-flight `POST` into one follow-up write after it returns), pause polling while `document.visibilityState !== 'visible'`, and flush dirty state on `beforeunload`/`visibilitychange` with `fetch(..., { method: 'POST', headers: { 'content-type': 'application/json' }, keepalive: true })`.
- **Alternatives considered**: Unserialized concurrent `POST`s (causes false self-409s); `sendBeacon` with `Blob` (less consistent JSON content-type/response inspection).
- **Consequences**: Zero self-induced 409 conflicts under fast typing, instant background flush on tab close/switch, and clean unit testability via injected transport & fake timers.

## ADR-014 `e2e/` Playwright harness supports real PostgreSQL or local ephemeral `PadRepository`

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Playwright E2E and `@axe-core/playwright` (`G3`/`G4`) must test the built Vite SPA served by Fastify (`buildApp`), while local Windows hosts without Docker still need to execute full two-tab browser sync, conflict, offline, and accessibility E2E suites.
- **Decision**: `e2e/server.ts` launches `buildApp` serving `apps/web/dist`, injecting `PostgresPadRepository` + migrations when `DATABASE_URL` is set (as in CI `postgres:17-alpine`) and an in-memory `PadRepository` when `DATABASE_URL` is unset locally.
- **Alternatives considered**: Hard-requiring Docker for any Playwright E2E run (would block local browser/a11y verification on Windows without Docker).
- **Consequences**: Identical Fastify HTTP/SPA/REST behavior tested in Playwright both locally and in CI with PostgreSQL.

## ADR-015 Strict raw/export suffix validation, non-colliding `.txt` ZIP entry naming, and private root subpages guard

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Milestone M4 introduces `GET /api/subpages/*`, `GET /raw/{path}.txt`, and `GET /export/{path}.zip`. Arbitrary URL suffixes (e.g., `/raw/pad.html`), ZIP entry directory-vs-file collisions when both `project` and `project/todo` contain text, Zip-Slip traversal payloads, and root-level pad enumeration would undermine privacy by URL obscurity (`ADR-005`) or security (`OWASP A01`/`A05`).
- **Decision**:
  1. `GET /api/subpages/*` normalizes the parent pad path with `normalizePath` (rejecting empty root `""` and reserved paths with `400`), returning direct children `{ subpages: string[] }` ordered lexicographically using the `idx_pads_parent_path` index.
  2. `GET /raw/*` requires the `.txt` suffix and `GET /export/*` requires the `.zip` suffix before stripping the extension and passing the remaining path through `normalizePath`; malformed/missing extensions return `400`.
  3. `/export/{path}.zip` strips any ancestor folder before the requested root slug (so `/export/team/backend.zip` yields `backend.txt` and `backend/api.txt`), appends `.txt` to every pad entry so folders never collide with files (since `.` is disallowed in pad names), validates every entry via `toSafeZipEntryName` (`references/zip-slip.md`), caps total exported entries (`10,000`) and uncompressed size (`50 MiB`), and streams via `reply.send(archive)`.
- **Alternatives considered**: Enumerating root pads on `/api/subpages/`; omitting `.txt` on exported files (which collides when both `a` and `a/b` have content); returning `404` on empty exports instead of empty `.txt` / valid empty `.zip`.
- **Consequences**: Zero Zip-Slip or file/directory collision edge cases, strict privacy by URL obscurity (`ADR-005`), and consistent lazy-pad semantics across REST, raw `.txt`, and `.zip`.

## ADR-016 Atomic Redis Lua sliding-window `RateLimitStore` with `InMemoryRateLimitStore` dev fallback

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Milestone M5 requires strict rate limiting on write (`POST /api/pads/*`), archive (`GET /export/*.zip`), and abuse (`POST /api/abuse-reports`) endpoints backed by Redis across horizontally scaled API workers (`ADR-007`), while keeping local dev/unit testing runnable without Docker/Redis.
- **Decision**: Implement `RateLimiter` depending solely on `RateLimitStore` (`packages/shared`), backed by `RedisRateLimitStore` (`ioredis@6.1.1` running an atomic Lua `ZREMRANGEBYSCORE` + `ZCARD` + `ZADD` + `PEXPIRE` script per `references/redis-rate-limiting.md`) when `REDIS_URL` is configured, and `InMemoryRateLimitStore` cleanly in dev/tests (`trustProxy` configurable per environment).
- **Alternatives considered**: Coupling routes directly to `@fastify/rate-limit` (would hide `RateLimiter` / `RateLimitStore` SOLID boundaries and duplicate Redis connections needed for M6/M7).
- **Consequences**: `>= 90%` testable rate-limit policy & sliding-window math (`G1`), zero fixed-window burst loopholes across workers, and shared `ioredis` readiness for M6 write coalescing and M7 pub/sub.

## ADR-017 Reverse-proxy + app `512 KB` body caps, no-inline CSP, abuse reports, and indexed batched TTL pruning

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Public unauthenticated pads require strict anti-abuse guardrails (`OWASP A01`/`A03`/`A04`/`A05`/`A09`): dual-layer `512 KB` payload enforcement, crawl prevention (`/robots.txt` + `X-Robots-Tag`), zero inline script/style execution under strict CSP, anonymous abuse submission without leaking reporter IPs, and safe expired-pad cleanup without full-table deletes.
- **Decision**:
  1. Enforce `client_max_body_size 528k` at the reverse proxy (`deploy/nginx/notebook.conf`) alongside Fastify `bodyLimit` + `524_288`-byte UTF-8 rejection (`413`).
  2. Emit strict no-inline `Content-Security-Policy` on HTML/API responses (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`), preserve `default-src 'none'; sandbox` on `/raw/*.txt`, eliminate inline React `style={{...}}` props, and serve `GET /robots.txt` (`Disallow: /`).
  3. Add forward-only migration `002_create_abuse_reports_and_ttl_index.sql` creating `abuse_reports` (storing salted SHA-256 `reporter_hash`, never raw IPs) + `idx_pads_updated_at_ms`, wired to `POST /api/abuse-reports` and `PadPruner` batched deletes (`PAD_TTL_DAYS`, default `90`).
- **Alternatives considered**: Storing raw IP addresses in `abuse_reports`; full-table `DELETE` sweeps without an index on `updated_at_ms`; allowing `unsafe-inline` styles in CSP.
- **Consequences**: Complete OWASP A01–A10 hardening, automated cleanup safe at large scale, and clean `semgrep/semgrep` + security suite CI verification.

## ADR-018 Version-preserving Redis write coalescing (`CoalescingPadRepository`)

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Milestone M6 requires Redis write coalescing (flushing dirty pads to PostgreSQL every 3–5 s and on shutdown/disconnect) without breaking `409 Conflict` optimistic concurrency, `/raw` or `/export/*.zip` read consistency, or monotonic Postgres versions.
- **Decision**: Wrap `PostgresPadRepository` in a `CoalescingPadRepository` decorator backed by `WriteBufferStore` (`RedisWriteBufferStore` via `ioredis`), add optional `targetVersion` parameter on `PadWriter.savePad` so N coalesced edits (`v3 -> v4 -> v5 -> v6`) persist atomically in a single SQL `UPDATE`/`INSERT` while still checking `WHERE version = flushBaseVersion`, serve buffered updates on `getPad`/`listSubpages`/`listSubtree`, and flush all dirty pads synchronously before `app.close()` completes.
- **Alternatives considered**: Blindly incrementing Postgres version `+1` regardless of buffered intermediate edits (would desync client/server `version` tokens and trigger spurious `409`s); read-behind only from Postgres (would show stale content on second tabs during the 4 s buffer window).
- **Consequences**: Identical `PadRepository` contract (`LSP`), drastic PostgreSQL write amplification reduction under active typing, instant client feedback, and zero lost edits on graceful shutdown.

## ADR-019 Multi-stage containerization, pre-start migrations, Prometheus metrics, and gated production rollout

- **Status**: accepted
- **Date**: 2026-12-15
- **Context**: Production deployment (`M6` / `G6`) requires reproducible non-root containers, Trivy CVE gating, automated staging smoke tests, structured error/abuse spike monitoring, documented Cloudflare edge configuration, backup/restore drills, and safe zero-downtime rollbacks.
- **Decision**: Build a multi-stage `node:22-alpine` `Dockerfile` (`pnpm --filter @notebook/api deploy --prod` + built SPA), pair it with `nginx:1.30-alpine` (`deploy/nginx/notebook.conf`), run forward-only migrations prior to `api` boot (`docker-compose.prod.yml`), expose Prometheus counters on `GET /api/metrics` + DB/Redis-aware readiness on `GET /api/health`, run `aquasecurity/trivy-action@v0.36.0` + `scripts/smoke-test.mjs` in CI (`g6-docker-and-trivy`), and enforce GitHub Environment approval before production promotion (`deploy.yml`).
- **Alternatives considered**: Auto-deploying `main` directly to production without manual gate (prohibited by `PLAN.md` §13 & `WORKFLOWS.md` §4); running migrations lazily inside request handlers.
- **Consequences**: Verifiable immutable image artifacts, backward-compatible `001`/`002` migrations supporting n/n-1 image rollbacks (`docs/RUNBOOK.md`), and full release-checklist traceability.

## ADR-020 Native Cloudflare Workers + Static Assets + D1 adapter (`@notebook/worker`)

- **Status**: accepted
- **Date**: 2026-12-16
- **Context**: Following user approval to deploy natively on Cloudflare (`myself-manav` `workers.dev` account with `0` external VPS/Docker hosts or custom domains), NoteBook's Fastify/PostgreSQL/Redis server cannot run in-process `CoalescingPadRepository` timers inside stateless Workers.
- **Decision**: Keep `apps/api` intact for container/Postgres/Redis deployments while adding a sibling `@notebook/worker` workspace (`apps/worker/`) adhering strictly to NoteBook's DIP contracts (`PadRepository`, `AbuseReportRepository`, `RateLimitStore`): `D1PadRepository` (range-query subtree lookup `[prefix/, prefix0)` avoiding SQLite `LIKE` wildcards, optimistic `409` concurrency, empty deletion), atomic `D1RateLimitStore`, WebCrypto `D1AbuseReportRepository`, Zip-Slip-safe `fflate` `.zip` archives, bounded streaming request parsing, Workers Static Assets SPA routing (`run_worker_first: true`), and `cf@1.1.0` programmatic `cloudflare.config.ts` (`Build Output v1`).
- **Alternatives considered**: Rewriting `apps/api` to Cloudflare Workers-only (would break M2–M6 PostgreSQL/Redis integration contracts); Cloudflare Containers (requires local Docker engine and external Postgres/Redis strings).
- **Consequences**: Both Docker/PostgreSQL (`apps/api`) and zero-server Cloudflare Workers + D1 (`apps/worker`) deployments share one `@notebook/shared` + `@notebook/web` codebase.

## ADR-021 Client-side Disguise Gate state machine, runtime `/api/config`, HTML `no-cache` headers, and `GATE_MODE=off` rollback

- **Status**: accepted
- **Date**: 2026-12-16
- **Context**: Section 15 ([docs/gate-spec.md](docs/gate-spec.md)) adds a fake-`404` Disguise Gate with hidden code entry reusing `PathNormalizer`, runtime configurability (`GATE_MODE`, `GATE_DEEPLINK`, `GATE_RELOCK_MINUTES`) across both `apps/api` and `apps/worker`, zero pad leaks while gated, no browser Back-button return to `404`, and `no-cache` root HTML delivery. _(Numbered `ADR-021` rather than `ADR-009` because `ADR-001`–`ADR-020` already exist in this file.)_
- **Decision**:
  1. Model the gate as a pure reducer (`useGateState` over `gate-state.ts`) supporting `notfound` -> `entry` -> `replaceState` pad navigation using `@notebook/shared`'s `normalizePath`, keeping `<title>404 Not Found</title>` in `index.html` and withholding `<PadEditor>` mount and `/api/pads/*` fetches until unlocked.
  2. Deliver runtime gate settings via identical read-only `GET /api/config` endpoints (`200`, `Cache-Control: no-store`) in `apps/api` and `apps/worker` rather than inline `<script>` injection so zero-inline CSP (`script-src 'self'`) stays intact.
  3. Serve root/SPA `index.html` with `Cache-Control: no-cache` in both runtimes while keeping `/assets/*` immutable caching, write strictly `sessionStorage.setItem('passed', '1')` in `first-visit`/`root-only` (nothing in `strict`), and track visibility relock via `visibilitychange` + injectable `Clock`.
- **Alternatives considered**: Inline `<script>` config injection into `index.html` (violates strict CSP without nonce/hash generation on every HTML response); build-time Vite `VITE_*` variables (forbidden by §15.8 because toggling requires rebuild instead of config/variable change).
- **Consequences**: Instant runtime toggling and rollback via `GATE_MODE=off`, identical behavior across Docker/Node and Cloudflare Workers, zero DB/API breaking changes, and full unit + Playwright/axe testability.

---

## Iteration Log

### 2026-12-15 — M0 Governance Bootstrap

- **What was tried**: Inspected `d:\Hackathon Projects\NoteBook` (completely empty; no `.git`, no `PLAN.md`, no `references/dontpad-behavior.md`), checked local toolchain (`git 2.56.1`, `node v26.14.0`, `npm`/`npx`, Python 3.11; `corepack`, `pnpm`, `docker`, `gitleaks` missing from `PATH`), audited `Ponytail` and `RTK`, fetched official docs via `search_web`, installed `pnpm@12.29.0` and audited G0 `devDependencies`, and executed `pnpm gates:fast`, `pnpm secrets:check`, and `pnpm audit`.
- **What failed / surprised**:
  1. External `dontpad-behavior.md` research text was not attached alongside the Master Plan PDF -> paused at STEP 0 for user confirmation, then consolidated `references/dontpad-behavior.md` from PDF specs + public Dontpad conventions (`Verified: partial`).
  2. `corepack`, `docker`, and `gitleaks` are absent from `PATH` on this Windows host (Node 26 omits corepack).
  3. `pnpm@12.29.0` attempted a 70s network fetch for `"packageManager"` inside the offline sandbox until `pmOnFail: ignore` was added to `pnpm-workspace.yaml`.
  4. `typescript@7.x` (`tsgo`) is incompatible with `typescript-eslint` v8 (`<6.1.0` peer range), and `eslint-plugin-jsx-a11y@6.10.2` targets ESLint `<=9.x`. Also `tseslint.config()` is deprecated in favor of `defineConfig()` from `eslint/config`, and `strictTypeChecked` needed scoping strictly to `**/*.{ts,tsx}` so untyped JS configs (`eslint.config.mjs`) pass without false errors.
  5. `tsc -p tsconfig.base.json --noEmit` with `"files": []` throws `TS18002` when no workspace `.ts` files exist yet; root `"typecheck"` now runs `pnpm -r --if-present typecheck` so M0 passes with zero app code and M1+ typecheck each workspace.
- **What changed**: Pinned `typescript@5.9.3` and `eslint@9.39.2` in audit and `package.json`; added `pmOnFail: ignore` to `pnpm-workspace.yaml`; updated `eslint.config.mjs` to `defineConfig()` with TS-scoped `strictTypeChecked`; documented verified Antigravity rules loading (`ADR-008`); rejected `Ponytail` and `RTK` in `docs/SKILLS_MCP_AUDIT.md` with official source justification; generated `pnpm-lock.yaml` (`pnpm audit --audit-level=high` clean).

### 2026-12-15 — M1 Router and Editor Shell

- **What was tried**: Implemented `@notebook/shared` (`PathNormalizer`, Zod v4 schemas, SOLID interfaces) and `@notebook/web` (Vite 8 + React 19 catch-all router, breadcrumbs, collapsible sidebar, light/dark WCAG 2.2 AA tokens, controlled `<textarea>` editor), and ran G0/G1/G5 plus a live Chrome QA walkthrough against `http://127.0.0.1:4173`.
- **What failed / surprised**:
  1. Running `pnpm -r` or `pnpm --filter` inside the no-network sandbox stalled attempting lockfile/supply-chain registry metadata checks; passing `--offline` resolved immediately (`~6s`).
  2. `packages/shared/vitest.config.ts` and `apps/web/vite.config.ts` triggered `projectService` / `strictNullChecks` errors under ESLint until dedicated `tsconfig.node.json` files were added and matched in `eslint.config.mjs`.
  3. `@types/react@19.3.4` deprecated `FormEvent` in favor of `SubmitEvent<HTMLFormElement>`.
  4. `window.history.replaceState(null, '', '///')` throws `SecurityError` in jsdom because `///` parses as a protocol-relative URL; root-slash normalization is tested directly via `classifyRoute('///')`.
  5. QA browser run caught a `404` for `/favicon.ico` on initial load.
- **What changed**: Added `tsconfig.node.json` configs + `@types/node@26.6.12` (audited), switched form handlers to `SubmitEvent<HTMLFormElement>`, added inline SVG `<link rel="icon">` data URI to `apps/web/index.html`, and added `scripts/check-bundle-size.mjs` (`94,320 B` gzipped vs `122,880 B` G5 cap).

### 2026-12-15 — M2 Postgres and REST

- **What was tried**: Implemented `@notebook/api` (Fastify 5, `@fastify/static@11`, `pg@8`, forward-only `001_create_pads.sql` migration, `PostgresPadRepository`, `PadService`, single-origin SPA fallback, and `g1-postgres-integration` CI service container).
- **What failed / surprised**:
  1. `pnpm install` blocked `esbuild@0.28.2` (`tsx` dependency) with `ERR_PNPM_IGNORED_BUILDS` until `allowBuilds: { esbuild: true }` was added to `pnpm-workspace.yaml`.
  2. Root `typecheck` needed `tsc -p packages/shared/tsconfig.json` before `pnpm -r typecheck` so `apps/api` sees updated `packages/shared/dist` declarations.
  3. Passing union `readonly string[]` logger config into `Fastify(...)` selected Fastify's `Http2SecureServer` overload; typing `BuildAppOptions['logger']` as `FastifyServerOptions['logger']` resolved standard `http.Server` typing cleanly.
  4. `@typescript-eslint/no-duplicate-type-constituents` forbids `| undefined` on optional function parameters (`lastUpdate?: number`) while object properties still require `| undefined` under `exactOptionalPropertyTypes: true`.
  5. Real PostgreSQL integration tests cannot execute locally because neither `docker` nor `psql` is installed on Windows; `afterAll` was hardened so missing `DATABASE_URL` exits with one clean message instead of a secondary `pool.end()` TypeError.
- **What changed**: Audited and installed `fastify@5.12.9`, `@fastify/static@11.0.0`, `pg@8.23.1`, `@types/pg@8.23.1`, `tsx@4.23.16`, and `zod@4.6.7` in `apps/api`; achieved `98.78%` line coverage across `apps/api` unit/route tests and wired `postgres:17-alpine` in `.github/workflows/ci.yml`.

### 2026-12-15 — M3 Sync and autosave

- **What was tried**: Implemented `PollingSync` (`SyncStrategy`), `FetchPadSyncTransport`, non-destructive `StatusBanner` (conflict resolution with `Keep mine`, `Use server version`, `Copy my draft`, collapsible `View server text`; `Offline` / `Error` banners with `Retry now`), Vite `/api` dev proxy, `@notebook/api/lib` export (`buildApp`, `createPool`, `runMigrations`, `PostgresPadRepository`), and `e2e/` Playwright + `@axe-core/playwright` test workspace (`G3`/`G4`).
- **What failed / surprised**:
  1. Initial `apps/web` unit coverage stood at `78.76%` branches (`< 80%` G1 threshold) until fallback banner, clipboard, malformed payload, `browserVisibilitySource()`, and dirty-poll conflict branches were added (`89.82%` branches / `96.16%` lines).
  2. Playwright Chromium binary cache held build `1255` instead of `1259` required by `@playwright/test@1.66.0` (resolved via `playwright install chromium`).
  3. Testing `/api/forbidden` in E2E returned Fastify JSON 404 rather than React `<InvalidPathView />` because `/api/*` is a reserved server prefix; testing `/bad!path` exercises the actual SPA `<InvalidPathView />`.
  4. Playwright's `webServer` process-tree teardown invokes Windows `taskkill /T /F`, which hangs inside the Windows command sandbox; replacing `webServer` with `e2e/global-setup.ts` (`startE2EServer()` with `app.server.closeAllConnections()` + `app.close()`) shuts Fastify down cleanly on both Windows sandbox and Linux CI.
- **What changed**: Audited `@playwright/test@1.66.0` and `@axe-core/playwright@4.14.1` in `docs/SKILLS_MCP_AUDIT.md`; recorded `ADR-013` and `ADR-014`; kept initial JS bundle at `97,962 B` gzipped (`<= 122,880 B` G5 cap); added `g3-g4-e2e-and-a11y` CI job with `postgres:17-alpine`; verified 58 unit tests + 6 Playwright E2E/axe tests green.

### 2026-12-15 — M4 Subpages, ZIP, raw

- **What was tried**: Added `SubpagesResultSchema` (`packages/shared`), `PadService.listSubpages`, `GET /api/subpages/*`, `ExportService` (`archiver@8.0.0` `ZipArchive` streaming, `toSafeZipEntryName`, `toSafeDownloadFilename`, entry/byte export limits), `GET /raw/*.txt`, `GET /export/*.zip`, live `SubpagesSidebar` with direct child links + `Refresh` + export links, Vite `/raw`/`/export` dev proxy, and `fflate`-verified ZIP download + `_`-isolation E2E tests.
- **What failed / surprised**:
  1. `archiver@8.0.0` drops the legacy default-export factory `archiver('zip', ...)` in favor of named `ZipArchive` (`import { ZipArchive } from 'archiver'`) whose `finalize()` resolves only once the underlying ZIP stream finishes draining; calling `void archive.finalize().catch(...)` and passing `archive` directly to `reply.send(archive)` avoids stream deadlock while keeping Fastify `onSend` hooks intact.
  2. `pnpm audit --audit-level=high` exits `0`, while `pnpm audit` reports 2 upstream `moderate` advisories inside unused transitive `archiver > readdir-glob > minimatch`.
  3. Header toggle `Subpages` overlapped regex `/subpages/i` once sidebar added `aria-label="Refresh subpages"`; unit tests use `/^subpages$/i`.
  4. Clicking a populated child pad link and clearing text before initial `GET` resolves correctly enters `PollingSync`'s non-destructive conflict guard; E2E tests assert initial load before edit/clear.
- **What changed**: Audited and installed `archiver@8.0.0`, `@types/archiver@8.0.0`, and dev-only `fflate@0.8.3`; recorded `ADR-015`; updated `docs/handoffs/m4-qa-report.md` and `MEMORY.md`; verified 69 unit tests (`ExportService` `94.11%` lines) + 7 Playwright E2E/axe tests + `98,429 B` gzipped JS bundle (`<= 122,880 B`).

### 2026-12-15 — M5 Hardening

- **What was tried**: Audited & installed `ioredis@6.1.1`; added `002_create_abuse_reports_and_ttl_index.sql` (`abuse_reports` + `idx_pads_updated_at_ms`), `RedisRateLimitStore` (atomic Lua sorted set), `InMemoryRateLimitStore`, `RateLimiter` (`write`/`zip`/`abuse`/`read` tiers + `429`/`Retry-After`), `AbuseReportService` (keyed SHA-256 IP hash + `POST /api/abuse-reports`), `PadPruner` batched TTL CLI job, `/robots.txt`, strict no-inline CSP, `deploy/nginx/notebook.conf` (`528k` proxy cap), sidebar `Report abuse` panel, OWASP security suite, CI `redis:7.4-alpine` + `g2-semgrep` jobs, and M5 E2E tests.
- **What failed / surprised**:
  1. Legacy `returntocorp/semgrep-action@v1` is deprecated in favor of the official `semgrep/semgrep` container CLI (`semgrep scan --config p/owasp-top-ten --config p/typescript --error`).
  2. Four inline React `style={{ marginTop: ... }}` props remained in `RootLanding.tsx` & `SubpagesSidebar.tsx`; replaced with CSS token classes so strict `style-src 'self'` produces zero browser CSP warnings.
- **What changed**: Recorded `ADR-016` and `ADR-017`; updated `docs/SKILLS_MCP_AUDIT.md`, `docs/handoffs/m5-qa-report.md`, and `MEMORY.md`; verified `81` unit tests (`RateLimiter` `95.23%` lines), `8/8` Playwright E2E + axe tests, and `99,045 B` gzipped JS (`<= 122,880 B`).

### 2026-12-15 — M6 Deploy & scale

- **What was tried**: Implemented version-preserving `CoalescingPadRepository` decorator (`WriteBufferStore`, `RedisWriteBufferStore` with atomic Lua `DELETE_IF_VERSION_LUA`, `InMemoryWriteBufferStore`, 4 s flush timer + graceful shutdown `close()`, optional `targetVersion` on `PadWriter.savePad` / `PostgresPadRepository`), `MetricsRegistry` (`/api/metrics` Prometheus text format + CIDR/bearer gating + DB/Redis readiness on `/api/health`), multi-stage non-root `node:22-alpine` `Dockerfile`, `.dockerignore`, `docker-compose.prod.yml` (`nginx:1.30-alpine`, `migrate`, `api`, `postgres:17-alpine`, `redis:7.4-alpine`), `scripts/smoke-test.mjs`, `deploy/monitoring/alerts.yml`, CI `g6-docker-and-trivy` (`aquasecurity/trivy-action@v0.36.0`), `.github/workflows/deploy.yml` (staging -> manual approval `production` gate), `docs/CLOUDFLARE.md`, `docs/RUNBOOK.md`, `docs/handoffs/m6-rollback-rehearsal.md`, and `docs/handoffs/m6-qa-report.md`.
- **What failed / surprised**:
  1. Strict `no-unsafe-argument` ESLint flagged `vi.fn(...)` callback parameters in `coalescing-pad-repository.test.ts` until typed via `vi.fn<RedisWriteBufferClient['...']>`.
  2. ESLint `no-undef` flagged global `fetch` inside plain ESM `scripts/smoke-test.mjs` until `/* global fetch */` was declared.
  3. Rebuilt live local preview (`local-preview-server.mjs`) wraps `CoalescingPadRepository` + `InMemoryWriteBufferStore` + `MetricsRegistry`, confirmed live via `scripts/smoke-test.mjs` and `/api/metrics`.
- **What changed**: Completed M6 across all workspaces with `85/85` unit tests (`98.33%` shared, `96.56%` web, `93.50%` api lines), `8/8` Playwright E2E/axe tests, `99,045 B` gzipped JS (`<= 122,880 B`), clean `pnpm audit --audit-level=high`, and updated `docs/handoffs/m6-qa-report.md` and `MEMORY.md`.

### 2026-12-16 — Cloudflare Workers + Static Assets + D1 Adapter (`@notebook/worker`)

- **What was tried**: Connected user-installed Cloudflare plugin MCP (`myself.manav24@gmail.com`, account `445c5957b251ca87e13dd54bad52ff8f`, `workers.dev` subdomain `myself-manav`), provisioned live D1 database `notebook-db` (`f390adeb-3b8f-4112-877d-67e4de6914f7`) and applied `apps/worker/migrations/0001_init.sql` schema (`pads`, `abuse_reports`, `rate_limits`), audited and pinned `cf@1.1.0` + `esbuild@0.28.2` + `fflate@0.8.3` (`allowBuilds: { esbuild: true, workerd: true }`), built `@notebook/worker` (`cloudflare.config.ts`, `D1PadRepository`, `D1RateLimitStore`, `D1AbuseReportRepository`, `fflate` Zip-Slip-safe export, bounded request reader, Workers Static Assets Build Output `v1` generator, `.github/workflows/deploy-cloudflare.yml`), and verified `cf deploy --prebuilt --dry-run`.
- **What failed / surprised**:
  1. `cf build` delegates bundling to `@cloudflare/vite-plugin` or `wrangler`, whereas emitting Build Output Specification `v1` (`config.json` + `worker.config.json` + `bundle/worker.js` + `assets/`) directly in `bundle-worker.mjs` passes `cf deploy --prebuilt --dry-run` (`468.46 KiB` / `101.26 KiB` gzipped) with zero extra framework plugins.
  2. Cloudflare MCP `execute` restricts outbound `fetch` strictly to `api.cloudflare.com`, while `cf auth whoami` confirmed local `cf` CLI is not yet interactively signed in (and `CLOUDFLARE_API_TOKEN` is unset), blocking final remote `cf deploy --prebuilt` upload until user authentication completes.
- **What changed**: Added `ADR-020`, `apps/worker`, `.github/workflows/deploy-cloudflare.yml`, updated `docs/CLOUDFLARE.md`, `docs/SKILLS_MCP_AUDIT.md`, and `MEMORY.md`.

### 2026-12-16 — Section 15 Disguise Gate

- **What was tried**: Implemented Section 15 (`docs/gate-spec.md`) on branch `feat/disguise-gate` across `@notebook/shared` (`RuntimeGateConfigSchema`, `DEFAULT_RUNTIME_GATE_CONFIG`, `parseRuntimeGateConfig`), `apps/api` & `apps/worker` (`GET /api/config` `no-store`, `Cache-Control: no-cache` on root HTML, staging Worker `notebook-staging` + `notebook-db-staging`), `apps/web` (`gate-state.ts`, `useGateState.ts`, `GatePage`, `FakeNotFound`, `CodeEntry`, `gate.css`, `<title>404 Not Found</title>`), `e2e/tests/gate.spec.ts`, `README.md`, `WORKFLOWS.md`, `docs/RUNBOOK.md`, `docs/CLOUDFLARE.md`, and `scripts/smoke-test.mjs`.
- **What failed / surprised**:
  1. Staging Worker deployment required separate staging D1 isolation (`notebook-db-staging`, UUID `a3746892-84af-40e6-a4ae-5c81be15cd0d`) so staging gate smoke tests do not touch production D1 (`notebook-db`).
  2. Storing mutable state transitions inside a React `setState(prev => ...)` updater caused `visibilitychange` relock timing under synchronous event bursts to evaluate `clock.nowMs()` lazily at render time; holding an imperative `stateRef` alongside `setGateState` fixed synchronous clock capture and kept side effects out of React updaters.
  3. `@types/react@19.3.4` deprecated `FormEvent` in `CodeEntry.tsx` -> switched to `SyntheticEvent<HTMLFormElement>`, and `@notebook/shared` omits `SystemClock` value export -> `useGateState.ts` uses local `BROWSER_SYSTEM_CLOCK`.
  4. Chromium rendered a default rectangular `:focus-visible` ring around `<input class="gate-input">` on auto-focus; styling `.gate-input:focus, .gate-input:focus-visible` with `outline: none; border-bottom-width: 2px;` preserved pure underline-only aesthetics while keeping `2px solid` `3px`-offset focus outlines on `continue` and `open`.
- **What changed**: Accepted `ADR-021`, provisioned and migrated `notebook-db-staging`, deployed `notebook-staging` (`GATE_MODE=first-visit`), and verified live HTTP + browser smoke checks cleanly prior to human approval for production.
