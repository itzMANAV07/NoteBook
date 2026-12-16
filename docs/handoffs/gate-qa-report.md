# Disguise Gate QA Report (`gate-qa-report.md`)

- **Role**: 4. QA
- **Branch**: `feat/disguise-gate`
- **Spec Reference**: [docs/gate-spec.md](../gate-spec.md) (`§15.1`–`§15.8`)
- **Implementation Plan**: Approved (`STEP 2a`/`2b` gate)
- **Date**: 2026-12-16

---

## 1. Automated Gate Matrix (`G0`–`G5`)

| Gate   | Check                                                                                      | Result                                                                                                                                                                                                                                                                                                                                               |
| :----- | :----------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G0** | Format, Lint, Strict TypeScript                                                            | **PASS** (`prettier --check .`, `eslint .`, `tsc` strict across `shared`, `web`, `api`, `worker`, `e2e`)                                                                                                                                                                                                                                             |
| **G1** | Unit & Component Coverage (`Vitest`)                                                       | **PASS** — `112/112` tests across 26 files (`@notebook/shared` `20/20` @ `98.7%` lines, `@notebook/web` `45/45` @ `94.32%` lines, `@notebook/api` `40/40` @ `93.63%` lines, `@notebook/worker` `7/7` @ `95.16%` lines)                                                                                                                               |
| **G2** | Security Hardening & Headers                                                               | **PASS** — HTTP `200`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-cache` on `/` HTML, `no-store` on `/api/config`, strict CSP (`no unsafe-inline`), zero `/api/pads/*` or `/api/subpages/*` requests while gated, typed code never sent except destination navigation                                                                     |
| **G3** | WCAG 2.2 AA (`@axe-core/playwright`), Contrast, Keyboard, Reduced Motion, `200%` / `320px` | **PASS** — `0` serious/critical/other violations in Dark (`#000`/`#fff`, `21.0:1`) and Light (`#fff`/`#000`, `21.0:1`), `continue` bounding box `>= 24x24px` and keyboard `Tab -> Enter`, `Esc` return, `aria-live="polite"` error region, `animationName: none` under `prefers-reduced-motion`, zero overflow at `320x640` (`deviceScaleFactor: 2`) |
| **G4** | Playwright E2E Functional + Full Existing Regression Suite                                 | **PASS** — `12/12` tests green (`4/4` `e2e/tests/gate.spec.ts` + `8/8` `e2e/tests/notebook.spec.ts`)                                                                                                                                                                                                                                                 |
| **G5** | Performance / Bundle Budget (`scripts/check-bundle-size.mjs`)                              | **PASS** — Initial JS `339,648 B` raw / **`101,022 B` gzipped** (`<= 122,880 B` limit)                                                                                                                                                                                                                                                               |

_Note: `gitleaks`, `semgrep`, PostgreSQL/Redis Docker integration, and `trivy` execute in GitHub Actions (binaries/daemons absent locally on Windows)._

---

## 2. Disguise Gate Scenarios Verified (`e2e/tests/gate.spec.ts` & Unit)

1. Fresh browser contexts on `/` and `/xyz` return HTTP `200` (`404 Not Found` title, `404`, `This page could not be found.`) with zero `/api/pads/*` or `/api/subpages/*` calls.
2. `Tab` focuses `continue`; `Enter` opens auto-focused monospace underline `<input>` (`Pad code` visually hidden label, no visible heading); `Escape` returns cleanly to `notfound`.
3. Empty submit is ignored (`no-op`); invalid or reserved paths (`api`, `ws`, `raw`, `export`, `assets`) render `"Invalid code"` in polite `aria-live` without network traffic.
4. Valid code (`my-pad`) normalizes via `@notebook/shared`'s `normalizePath`, writes strictly `sessionStorage['passed'] === '1'` in `first-visit` (nothing in `strict`), switches title to `NoteBook`, and uses `history.replaceState` so Browser Back never lands back on the `404`.
5. Reload stays unlocked in `first-visit`, re-locks in `strict`, and a new closed/reopened browser context shows the `404` gate again in `first-visit`.
6. `GATE_DEEPLINK=ask` asks for code on `/xyz`, while `GATE_DEEPLINK=pass` unlocks `/xyz` directly on `continue`.
7. `GATE_RELOCK_MINUTES` visibility timeout relocks after exceeding `N` minutes using injectable `Clock` (unit + `App` integration).
8. Dark/Light desktop (`1440x900`) and mobile (`320x640`) visual screenshots inspected cleanly.
