# Disguise Gate Staging Deployment Handoff (`gate-deploy-handoff.md`)

- **Role**: 5. Deployer
- **Branch**: `feat/disguise-gate`
- **Target Stage**: **Staging Complete — Waiting for Explicit Human Approval Before Production**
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

## 3. Production Cutover & Rollback Plan (Blocked Pending Human Approval)

1. **Production Step 1 (Initial No-Regression Deploy)**: After human approval, deploy `notebook` production Worker (`GATE_MODE=off`, `notebook-db`) and run `node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-open`.
2. **Production Step 2 (Enable Gate)**: After explicit approval to enable `first-visit` on production, update `GATE_MODE=first-visit` on `notebook` and purge Cloudflare cache for `/` (`docs/RUNBOOK.md` §6, `docs/CLOUDFLARE.md` §5).
3. **Instant Rollback**: Set `GATE_MODE=off` cleanly in runtime config / Cloudflare Worker vars without rebuilding `@notebook/web` and purge `/`, or roll back to the previous Worker Version ID.
