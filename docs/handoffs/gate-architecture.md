# Disguise Gate Architecture Handoff (`gate-architecture.md`)

- **Role**: 2. Architect
- **Spec Reference**: [docs/gate-spec.md](../gate-spec.md) (Sections 15.1, 15.2, 15.8)
- **Design Handoff**: [gate-design.md](gate-design.md)
- **ADR Reference**: `ADR-021` in [DECISIONS.md](../../DECISIONS.md) (renumbered from `ADR-009` because `ADR-001`–`ADR-020` already exist)
- **Date**: 2026-12-16
- **Exit Gate Target**: Human approval after Designer (`gate-design.md`) + Architect (`gate-architecture.md`, `ADR-021`, implementation plan) prior to Developer implementation (`STEP 2c`)

---

## 1. Pure Client State Machine (`useGateState` + `gate-state.ts`)

Separates pure, framework-free decision logic (`apps/web/src/gate/gate-state.ts`) from React lifecycle wiring (`apps/web/src/gate/useGateState.ts`) so every transition and timer rule is deterministically unit-testable with an injectable `Clock`:

```text
  [loading /api/config]
         │
         ├── GATE_MODE=off ───────────────────────────────────► [unlocked]
         ├── root-only & pathname !== '/' ────────────────────► [unlocked]
         ├── first-visit & sessionStorage['passed']==='1' ────► [unlocked]
         ▼
    [notfound] ──(continue + DEEPLINK=pass on non-'/')────────► [unlocked (replaceState)]
         │  ▲
   (continue)│  (Escape)
         ▼  │
     [entry] ──(submit valid code -> normalizePath)───────────► [unlocked (replaceState -> /{norm})]
         │
         └──(submit invalid/reserved -> "Invalid code"; empty submit -> no-op)

  While [unlocked] and GATE_RELOCK_MINUTES > 0:
    visibilitychange(hidden) records hiddenAtMs = clock.nowMs()
    visibilitychange(visible): if (now - hiddenAtMs > relockMinutes * 60_000):
      remove sessionStorage['passed'] -> return to [notfound]
```

### Invariants

1. **Zero Pad Access While Gated**: `App.tsx` checks `gateStatus === 'unlocked'` before starting `PollingSync`, calling `loadSubpages`, setting `document.title = 'NoteBook'`, or rendering `<PadEditor>`, `<Breadcrumbs>`, `<SubpagesSidebar>`, or `<RootLanding>`. While `configStatus === 'loading'` or `gateStatus !== 'unlocked'`, `syncStrategy.stop()` guarantees zero `/api/pads/*` or `/api/subpages/*` HTTP requests occur.
2. **History Replacement (`Back` Button Safety)**: Unlocking via `CodeEntry` (`replaceState(null, '', '/' + normalized)`) or `GATE_DEEPLINK=pass` (`replaceState` on the current URL) never pushes a history entry for the fake `404` view, so pressing Browser Back returns to the prior site/tab history instead of dropping back onto the `404`.
3. **Single Allowed Storage Key**: Only `sessionStorage` key `passed` with literal value `'1'` is ever written, and only in `first-visit` or `root-only` modes. `strict` mode clears/writes nothing. The typed pad code is held strictly in transient input state until submit and is never written to Web Storage, logs, or non-navigation network calls.
4. **Fail-Closed Config Fetch**: If `GET /api/config` fails or times out, client falls back safely to `{ gateMode: 'first-visit', gateDeeplink: 'ask', gateRelockMinutes: 0 }` (unless unit/test harness explicitly injects `initialGateConfig`).

---

## 2. Shared Contract & Cross-Runtime Configuration (`GET /api/config`)

### `@notebook/shared`

Add strict Zod schemas in `packages/shared/src/pad-schemas.ts` (or dedicated `gate-schemas.ts` re-exported from `index.ts`):

- `GateModeSchema = z.enum(['first-visit', 'strict', 'root-only', 'off'])`
- `GateDeeplinkSchema = z.enum(['ask', 'pass'])`
- `RuntimeGateConfigSchema = z.strictObject({ gateMode: GateModeSchema, gateDeeplink: GateDeeplinkSchema, gateRelockMinutes: z.number().int().min(0).max(1440) })`
- `DEFAULT_RUNTIME_GATE_CONFIG = { gateMode: 'first-visit', gateDeeplink: 'ask', gateRelockMinutes: 0 }`

### Identical Read-Only `GET /api/config` in `apps/api` and `apps/worker`

- **Response (`200 application/json; charset=utf-8`, `Cache-Control: no-store`)**:
  ```json
  {
    "gateMode": "first-visit",
    "gateDeeplink": "ask",
    "gateRelockMinutes": 0
  }
  ```
- **`apps/api`**:
  - Parses `GATE_MODE` (default `'first-visit'`), `GATE_DEEPLINK` (default `'ask'`), `GATE_RELOCK_MINUTES` (default `0`) in `loadConfig(env)` (`apps/api/src/config.ts`).
  - Exposes `GET /api/config` in `registerHealthRoutes` (or dedicated `registerConfigRoutes` alongside health).
- **`apps/worker`**:
  - Parses optional `WorkerEnv` vars `GATE_MODE`, `GATE_DEEPLINK`, `GATE_RELOCK_MINUTES` via a shared Zod parser helper (`@notebook/shared`).
  - Exposes identical `GET /api/config` route before fallback to `env.ASSETS`.
  - Updates `apps/worker/cloudflare.config.ts` + `bundle-worker.mjs` with mode-based non-secret `vars`:
    - `staging` (`cf deploy -m staging`): `GATE_MODE: 'first-visit'`, `GATE_DEEPLINK: 'ask'`, `GATE_RELOCK_MINUTES: '0'`, Worker `notebook-staging`, D1 `notebook-db-staging`.
    - `production` (default): `GATE_MODE: 'off'` for zero-regression initial rollout, ready to switch to `'first-visit'` without rebuilding JS/UI assets!

---

## 3. Caching Headers & Rollback Strategy

- **HTML Cache Headers**:
  - `apps/api`: Set explicit `Cache-Control: no-cache` on served `index.html` (`@fastify/static` `setHeaders` or `onSend` when `content-type` includes `text/html`), and set `Cache-Control: public, max-age=31536000, immutable` on hashed `/assets/*` files.
  - `apps/worker`: Update HTML response header override in `apps/worker/src/worker.ts` from `no-store` to `Cache-Control: no-cache`, keeping `/assets/*` long-lived immutable cache.
  - Retain `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and strict zero-inline CSP on all `/` and HTML responses (`apps/web/index.html` sets initial `<title>404 Not Found</title>` cleanly with zero inline scripts).
- **Rollback**:
  - **Runtime config rollback (instant, zero rebuild)**: Set `GATE_MODE=off` and restart container/service (`apps/api`) or update Worker variable / `cf` deploy (`apps/worker`) + purge Cloudflare `/` cache (when on custom domain; `no-cache` already forces edge/browser revalidation).
  - **Artifact rollback**: Redeploy previous immutable Docker SHA (`docs/RUNBOOK.md`) or rollback previous Cloudflare Worker Version ID via `cf`.
