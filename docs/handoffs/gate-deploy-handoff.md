# Disguise Gate Staging Deployment Handoff (`gate-deploy-handoff.md`)

- **Role**: 5. Deployer
- **Branch**: `feat/disguise-gate`
- **Target Stage**: **Complete — Production Switched to `GATE_MODE=first-visit` and Verified**
- **Date**: 2026-12-16

---

## 1. Cloudflare Staging Environment Deployed

- **Staging Worker**: `notebook-staging` -> **https://notebook-staging.myself-manav24.workers.dev**
- **Worker Version ID**: `d5f3352f-9c6f-46cb-946b-4ea5bf178628` (`469.43 KiB` / `101.55 KiB` gzipped)
- **Staging D1 Database**: `notebook-db-staging` (`a3746892-84af-40e6-a4ae-5c81be15cd0d`, initialized with `apps/worker/migrations/0001_init.sql`)
- **Runtime Config Vars on Staging**:
  - `GATE_MODE = "first-visit"`
  - `GATE_DEEPLINK = "ask"`
  - `GATE_RELOCK_MINUTES = "0"`

---

## 2. Live Staging Verification Executed

1. **HTTP / Headers / Export / API Smoke (`scripts/smoke-test.mjs --base-url https://notebook-staging.myself-manav24.workers.dev --expect-gate`)**:
   - `GET /` returned `200`, `text/html`, `Cache-Control: no-cache`, `X-Robots-Tag: noindex, nofollow`, strict CSP (`no unsafe-inline`), `<title>404 Not Found</title>`.
   - `GET /api/config` returned `200`, `Cache-Control: no-store`, `{ gateMode: "first-visit", gateDeeplink: "ask", gateRelockMinutes: 0 }`.
   - `GET /api/health`, `/robots.txt`, `POST/GET /api/pads/*`, `/raw/*.txt`, `/export/*.zip`, and cleanup deletion all passed.
2. **Headless Chromium Interactive Staging Verification**:
   - Verified `/` displays `404` / `This page could not be found.` with `<title>404 Not Found</title>` and `noindex`.
   - Verified `Tab` reaches `continue`, `Enter` opens code entry, typing a pad slug opens `<textarea>`, saves (`Saved`), and cleans up cleanly (`Empty pad`).
   - Verified fresh `/xyz` displays `404` gate with **zero** `/api/pads/*` or `/api/subpages/*` network calls before unlock.

---

## 3. Production Step 1 (`GATE_MODE=off`, Deployed & Verified Zero-Regression)

- **Production Worker**: `notebook` -> **https://notebook.myself-manav24.workers.dev**
- **Worker Version ID**: `268376bf-dcd0-4869-b50b-de699b54a2fa` (`469.43 KiB` / `101.55 KiB` gzipped)
- **Production D1 Database**: `notebook-db` (`f390adeb-3b8f-4112-877d-67e4de6914f7`)
- **Runtime Config Vars**: `GATE_MODE = "off"`, `GATE_DEEPLINK = "ask"`, `GATE_RELOCK_MINUTES = "0"`
- **Verification Executed**:
  - `node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-open` passed (`GET /` `200`, `Cache-Control: no-cache`, `GET /api/config` returning `gateMode: "off"`, `/api/health`, `/robots.txt`, `/api/pads/*`, `/raw/*.txt`, `/export/*.zip`, cleanup deletion).
  - Headless Chromium zero-regression smoke passed (`/` renders `<NoteBook>` heading + `<title>NoteBook</title>` directly, direct pad open/save/reload persistence/delete clean).

---

## 4. Production Step 2 (`GATE_MODE=first-visit` Live Cutover & Cache Verification)

- **Worker**: `notebook` -> **https://notebook.myself-manav24.workers.dev**
- **Updated Version ID**: `28aa36c1-570c-4c9f-a038-bf0b504e2dac` (deployed without rebuilding web assets: `No updated asset files to upload`, keeping existing immutable assets and changing `GATE_MODE` to `"first-visit"`)
- **Cloudflare CDN / Edge Cache Status**: Inspected `/zones?account.id=445c5957b251ca87e13dd54bad52ff8f` (`zones: []`; served directly via `workers.dev` with `Cache-Control: no-cache` on `/` HTML and `Cache-Control: no-store` on `/api/config`). Custom-domain Single-URL Purge steps remain documented in [docs/RUNBOOK.md](../RUNBOOK.md) and [docs/CLOUDFLARE.md](../CLOUDFLARE.md).
- **Live Verification Executed**:
  - `node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-gate` passed (`<title>404 Not Found</title>`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-cache`, `/api/config` `no-store` returning `gateMode: "first-visit"`, `/api/health`, `/robots.txt`, `/api/pads/*`, `/raw/*.txt`, `/export/*.zip`, cleanup deletion).
  - Live headless Chromium smoke passed (`/` fake `404`, `Tab -> continue -> Enter`, pad create/save/reload/empty cleanup, fresh `/xyz` showing `404` gate with zero `/api/pads/*` requests).
- **Instant Rollback**: Run `GATE_MODE=off pnpm --filter @notebook/worker build && pnpm --filter @notebook/worker exec cf deploy --prebuilt` (no `@notebook/web` rebuild needed) or roll back to Version `268376bf-dcd0-4869-b50b-de699b54a2fa` (`GATE_MODE=off`) and purge `/` if behind a custom zone.
