# NoteBook Engineering Rules (`AGENTS.md`)

## 1. Project & Directory Map

**NoteBook** is a loginless, auto-saving public notepad in the style of dontpad.com where the normalized URL path is the primary key, virtual folder path, and sharing link: visiting any non-reserved URL opens an editable pad immediately with no signup and no manual save button, while slashes form a navigable pad tree with raw `.txt` and streaming `.zip` exports, optimistic concurrency, and mandatory abuse controls.

```text
notebook/
├── AGENTS.md                 # Coding standards and engineering rules (auto-loaded by Antigravity)
├── MEMORY.md                 # Persistent project context and verified facts (<300 lines)
├── DECISIONS.md              # Architecture Decision Records (ADRs) and iteration log
├── WORKFLOWS.md              # Dev, test, debug, and deployment workflows
├── PLAN.md                   # Source-of-truth plan (Sections 5–13)
├── docs/
│   ├── SKILLS_MCP_AUDIT.md   # Least-privilege audit & role scoping matrix
│   ├── STANDARDS_GATES.md    # Quality gates (G0–G6), OWASP Top 10, a11y criteria
│   ├── ROLES.md              # Five-role pipeline and handoff rules
│   └── handoffs/             # Role handoff artifacts (design, architecture, qa, deploy)
├── references/               # Verified external docs with source URL, date, version
├── apps/
│   ├── web/                  # Vite + React + CodeMirror 6 client
│   └── api/                  # Node + Fastify server (serves API + built SPA)
├── packages/
│   └── shared/               # PathNormalizer, shared types, Zod schemas
├── e2e/                      # Playwright E2E + axe accessibility tests
├── .github/workflows/        # CI running every gate
└── docker-compose.yml        # Local PostgreSQL & Redis services
```

## 2. Commands

- Install dependencies: `pnpm install`
- Run dev servers (web + api in parallel): `pnpm dev`
- Run unit & integration tests: `pnpm test`
- Run linter: `pnpm lint`
- Run strict typecheck: `pnpm typecheck`
- Run E2E + accessibility tests: `pnpm e2e`
- Build all workspaces: `pnpm build`
- Run fast commit gates (`format:check`, `lint`, `typecheck`, `test:unit`): `pnpm gates:fast`
- Run full local gate suite: `pnpm gates`

## 3. Language Rules

- **TypeScript strict mode** everywhere (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`).
- **No `any`** without a justified inline comment explaining why an unknown/narrowed type is impossible.
- **No non-null assertions (`!`)** in application code.
- **Named exports** everywhere (except framework config entrypoints where default export is required by tool convention).
- Write **small, pure functions** with shallow nesting and early returns; use `async`/`await` (no dangling promises).
- Represent expected domain errors as **typed Result objects or typed error classes**; never throw raw strings or swallow errors silently.

## 4. SOLID Architecture Rules

- **Single Responsibility**: `PathNormalizer`, `PadService`, `ExportService`, and `RateLimiter` each own one cohesive responsibility.
- **Open/Closed & Liskov Substitution**: Client sync uses a `SyncStrategy` interface with `PollingSync` (M3) and `YjsSync` (M7) interchangeable without rewriting editor state orchestration.
- **Interface Segregation**: Expose narrow interfaces such as `PadReader` and `PadWriter` rather than bloated god interfaces.
- **Dependency Inversion**: Domain services depend only on interfaces (`PadRepository`, `Clock`, `RateLimitStore`); PostgreSQL and Redis adapters are injected solely at the application composition root (`apps/api`).

## 5. Validation

- Every HTTP request body, route parameter, and querystring must be validated with **Zod schemas** exported from `packages/shared`.
- Never trust client-supplied paths or base versions without schema + `PathNormalizer` validation.

## 6. Database Rules

- **Parameterized queries only** — never interpolate strings into SQL.
- Because `_` is a legal pad path character, **escape `LIKE` wildcards (`\`, `%`, `_`) with `ESCAPE '\'`** or use PostgreSQL `starts_with()` for prefix/subtree queries.
- Migrations are **forward-only** numbered `.sql` files, reviewed in PRs, and backward-compatible across one release window for zero-downtime rollbacks.

## 7. Security Rules

- Follow the full OWASP Top 10 mapping in [STANDARDS_GATES.md](docs/STANDARDS_GATES.md).
- **Never trust the path** and **never build filesystem paths from user input**. Pad paths are database keys only.
- **No `dangerouslySetInnerHTML`**: pad content and breadcrumbs are always rendered strictly as plain text.
- Raw exports (`/raw/{path}.txt`) must emit `Content-Type: text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff`; ZIP exports (`/export/{path}.zip`) must validate every entry name against Zip-Slip.

## 8. Frontend Rules

- Use semantic HTML (`<header>`, `<nav>`, `<main>`, `<aside>`, `<label>`), labelled controls (`aria-label` on editor), and polite live regions for save status (`Saved`, `Saving`, `Conflict`, `Offline`).
- Visible `:focus-visible` focus rings (`>= 3:1` contrast), keyboard-reachable sidebar toggle, skip-to-editor link, and `>= 24x24 CSS px` interactive targets (WCAG 2.2 AA).
- Never convey state by color alone; respect `prefers-reduced-motion` and `prefers-color-scheme` (dark + light modes).
- Keep initial JS bundle `<= 120 KB` gzipped for MVP (Gate G5).

## 9. Testing Rules

- Follow the **test pyramid**: many unit tests (Vitest), focused integration tests against real PostgreSQL via Docker, and critical-path E2E + axe accessibility tests (Playwright).
- **Tests first** for core business logic (`PathNormalizer`, version conflict handling, ZIP export / Zip-Slip, `RateLimiter`, `LIKE` escaping).
- Every bug fix begins with a failing reproduction test.

## 10. Git Rules

- Small, focused commits using **Conventional Commits** (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`, `ci:`).
- Work on **one milestone per branch** (`milestone/m1-...`, etc.).
- Every PR must complete the gate checklist in `.github/PULL_REQUEST_TEMPLATE.md`.

## 11. Dependency Rules

- **Pin exact versions** in `package.json`; prefer minimal dependencies.
- **Audit before install**: every new package, skill, or MCP server must be verified and added to [SKILLS_MCP_AUDIT.md](docs/SKILLS_MCP_AUDIT.md) (with official source URL and license check) before installation.

## 12. Agent Behavior Rules

- **Plan first**: produce an implementation plan artifact and wait for human approval before starting each milestone.
- **Ask when ambiguous**: if `PLAN.md` is ambiguous or conflicts with `references/`, ask instead of guessing.
- **Never fabricate APIs**: verify signatures and behavior in `references/` before coding.
- **Never edit `pnpm-lock.yaml` by hand** and **never disable checks, skip tests, or lower thresholds** to pass a gate.
- Summarize every milestone with real command output, diff summary, UI screenshots/recordings (when UI changes), and updated `MEMORY.md` / `DECISIONS.md`.

## 13. Definition of Done

A task or milestone is done only when:

1. All applicable gates (`G0`–`G6`) are green with real command output.
2. Required role handoffs in `docs/handoffs/` are completed in order (`Design -> Architecture -> Development -> QA -> Deployment`).
3. Any non-trivial technical decision is recorded as an ADR in [DECISIONS.md](DECISIONS.md).
4. [MEMORY.md](MEMORY.md) and affected docs are updated.
