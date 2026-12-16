# NoteBook

NoteBook is a loginless, auto-saving public notepad where the normalized URL path is the primary key, virtual folder hierarchy, and sharing link (`/team/notes`), with live subpage navigation, raw plain-text exports (`/raw/<path>.txt`), and streaming `.zip` subtree exports (`/export/<path>.zip`).

## Security Notice: Disguise Gate (`Section 15`)

NoteBook includes an optional **Disguise Gate** landing screen (`404 Not Found` with a low-key `continue` trigger that opens a `Pad code` input backed by `normalizePath`).

**The gate is a disguise, not security.**

- There is no password, no secret, and no server-side passcode check: the typed code is simply the destination pad path.
- Anyone who knows or receives a direct pad URL can still read and write the pad via `/api/pads/*`, `/raw/*`, or `/export/*`—only browser page navigation is disguised.
- On a direct deep link (`/xyz`), the pad path remains visible in the browser address bar even while the fake `404` is shown.
- While locked, the web client fetches zero pad data and renders zero pad text or NoteBook UI; `/api/*`, `/raw/*`, and `/export/*` keep honest HTTP status codes.

## Runtime Gate Settings (`GET /api/config`)

All Disguise Gate controls are **runtime configuration** (not baked into the client bundle) exposed cleanly by both `apps/api` and `apps/worker` at `GET /api/config`:

| Variable              | Values                                      | Default       | Behavior                                                                                                                                                                                                                                                                     |
| :-------------------- | :------------------------------------------ | :------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GATE_MODE`           | `first-visit`, `strict`, `root-only`, `off` | `first-visit` | Controls when the fake `404` gate appears (`first-visit` stores `sessionStorage['passed'] = '1'` per tab session; `strict` stores nothing; `root-only` gates `/` only; `off` disables the gate). Note: production Cloudflare initial deploy defaults to `off` until enabled. |
| `GATE_DEEPLINK`       | `ask`, `pass`                               | `ask`         | On direct deep links (`/xyz`), `ask` requires typing the code; `pass` opens that URL directly when clicking `continue`.                                                                                                                                                      |
| `GATE_RELOCK_MINUTES` | `0..1440`                                   | `0` (`off`)   | Re-locks an unlocked tab back to `404` when hidden via Page Visibility longer than `N` minutes.                                                                                                                                                                              |

## Development & Gates

- Install dependencies: `pnpm install`
- Run local dev servers (PostgreSQL/Redis via `docker-compose.yml`, API + Vite web): `pnpm dev`
- Run full local verification gates (`format:check`, `lint`, `typecheck`, `build`, `check:bundle`, unit + integration tests, E2E + axe): `pnpm gates`
- Run smoke checks: `node scripts/smoke-test.mjs --base-url <url> [--expect-gate | --expect-open]`

## Documentation Map

- [PLAN.md](PLAN.md) & [docs/gate-spec.md](docs/gate-spec.md) — Architecture plan and Disguise Gate Section 15 spec
- [AGENTS.md](AGENTS.md) — Engineering, SOLID, security, and WCAG 2.2 AA rules
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records (`ADR-001`–`ADR-021`)
- [WORKFLOWS.md](WORKFLOWS.md) — Development, testing, Cloudflare staging/production deploy, and rollback workflows
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — Production operations, cache purge, incident triage, and rollback
- [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md) — Cloudflare Worker + D1 + staging/production setup
