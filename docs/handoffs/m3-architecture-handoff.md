# Milestone M3 Architecture Handoff

- **Role**: 2. Architect
- **Milestone**: M3 — Sync and autosave
- **Date**: 2026-12-15
- **Exit Gate**: Plan reviewed; ADRs written (`ADR-013`, `ADR-014`).

---

## 1. Architecture & SOLID Boundaries

```text
apps/web/src/
├── sync/
│   ├── transport.ts         # PadSyncTransport interface + FetchPadSyncTransport (keepalive + Zod validation)
│   └── polling-sync.ts      # PollingSync implements SyncStrategy (debounced POST, single-flight lock, polling, conflict, backoff)
├── components/
│   └── StatusBanner.tsx     # Non-destructive Conflict / Offline / Error banner with plain-text server diff preview
└── __tests__/
    └── polling-sync.test.ts # Deterministic Vitest unit tests using fake timers + fake transport

e2e/
├── package.json             # @notebook/e2e (@playwright/test, @axe-core/playwright)
├── tsconfig.json
├── playwright.config.ts     # Launches Fastify webServer on http://127.0.0.1:4174
├── server.ts                # Serves built apps/web/dist + REST API (Postgres if DATABASE_URL set, else ephemeral InMemoryPadRepository)
└── tests/
    └── notebook.spec.ts     # Persistence, 2-tab sync, 409 conflict preservation, offline backoff, empty pad, WCAG 2.2 AA axe + keyboard
```

---

## 2. `PollingSync` Design (`ADR-013`)

1. **Dependencies injected via constructor** (Dependency Inversion):
   - `transport: PadSyncTransport` (`getPad`, `savePad`, `savePadKeepalive`)
   - `visibility: VisibilitySource` (`isVisible()`, `onVisibilityChange(cb)`, `onBeforeUnload(cb)`, `onOnline(cb)`)
   - `timings?: { debounceMs?: number; pollIntervalMs?: number; maxBackoffMs?: number }` (defaults: `700 ms`, `1500 ms`, `15_000 ms`)
2. **Single-Flight Write Serialization**:
   - Tracks `dirty`, `latestBody`, `editSeq`, `baseVersion`, `lastUpdate`, `inFlightSave`, and `conflictState`.
   - At most **one** `POST` runs at a time (`inFlightSave`). If the user edits while a `POST` is active (`editSeq` advances), completion immediately schedules/runs the next save using the newly returned `version`, preventing self-inflicted `409` races.
3. **Conflict & Poll Guard**:
   - Polling (`1500 ms`) runs **only** when `visibility.isVisible()` is true, `conflictState === null`, `!inFlightSave`, and `!offlineBackoffActive`.
   - When `GET ?lastUpdate=...` returns `changed: true`:
     - If `!dirty && !inFlightSave`: applies `remote_update` seamlessly.
     - If `dirty` and `serverVersion !== baseVersion`: emits `conflict` instead of overwriting user's local edits.
4. **Conflict Resolution Actions**:
   - `resolveConflict('keep_local')`: re-attempts `POST` with `baseVersion = conflictState.serverVersion`.
   - `resolveConflict('accept_server')`: clears `dirty`, sets `baseVersion = conflictState.serverVersion`, `lastUpdate = conflictState.lastUpdate`, emits `remote_update` and `status`.
5. **Unload & Visibility Flush**:
   - `visibilitychange` (`hidden`) pauses polling and triggers `flush(true)` (keepalive `POST` if `dirty` and not conflicted).
   - `beforeunload` triggers `flush(true)` using `fetch(..., { keepalive: true })`.
6. **Offline Backoff**:
   - Network failure or `5xx` transitions to `offline`, schedules exponential retry (`1s -> 2s -> 4s -> 8s -> 15s`), and hooks `online` event for immediate recovery.

---

## 3. Dev Proxy & E2E Harness (`ADR-014`)

- **`apps/web/vite.config.ts`**: Add `server.proxy['/api'] = 'http://127.0.0.1:3000'` so `pnpm dev` runs Vite HMR (`5173`) + Fastify (`3000`) seamlessly on one logical origin.
- **`e2e/server.ts`**: Starts `buildApp` from `@notebook/api` serving `apps/web/dist`. Uses real `PostgresPadRepository` when `DATABASE_URL` is configured (as in CI `postgres:17-alpine`), or an ephemeral in-memory `PadRepository` when running browser E2E locally without Docker.
- **`packages/shared/src/contracts.ts`**: Add optional `resolveConflict?: (resolution: 'keep_local' | 'accept_server') => Promise<void>` and `retryNow?: () => Promise<void>` to `SyncStrategy` (backward-compatible with `LocalShellSync` and future `YjsSync`).
