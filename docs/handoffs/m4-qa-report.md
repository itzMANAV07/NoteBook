# Milestone M4 QA Report

- **Role**: 4. QA
- **Milestone**: M4 — Subpages, ZIP, raw
- **Date**: 2026-12-15
- **Exit Gate Status**: Unit (`@notebook/shared`, `@notebook/api`, `@notebook/web`), Zip-Slip adversarial validation, SQL `LIKE` escaping with `_`, streaming ZIP `fflate` extraction, header verification, bundle budget (`G5`), Playwright E2E (`G3`), and WCAG 2.2 AA `@axe-core/playwright` (`G4`) all **PASS** cleanly on branch `milestone/m4-subpages-zip-raw`. `pnpm audit --audit-level=high` exits `0` (zero high/critical CVEs; 2 transitive `moderate` `minimatch` advisories sit inside `archiver -> readdir-glob`, unused by NoteBook). Real PostgreSQL integration tests run in CI (`postgres:17-alpine`) because Docker and PostgreSQL are absent locally.

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline typecheck`)**: **PASS** (0 Prettier diffs, 0 ESLint errors/warnings, 0 strict TypeScript errors across `@notebook/shared`, `@notebook/api`, `@notebook/web`, and `@notebook/e2e`).
- **G1 Unit & Coverage (`pnpm --offline -r test:coverage`)**: **PASS** (`>= 80%` overall, `>= 90%` on `PathNormalizer`, `PostgresPadRepository`, `ExportService`)
  - `@notebook/shared`: `18/18` tests (`98.24%` lines, `95.83%` branches, `100%` functions).
  - `@notebook/api`: `25/25` tests (`96.67%` lines, `90.36%` branches; `export-service.ts` `94.11%` lines, `pad-service.ts` `100%` lines, `postgres-pad-repository.ts` `98.24%` lines).
  - `@notebook/web`: `26/26` tests across 6 files (`96.33%` lines, `89.65%` branches; `SubpagesSidebar.tsx` `97.95%` lines, `transport.ts` `100%` lines).
- **G2 Security & Audit**: **PASS**
  - `pnpm audit --audit-level=high`: exit code `0` (`0` high/critical; `2` upstream moderate advisories on transitive `archiver > readdir-glob > minimatch`).
  - **Zip-Slip**: `ExportService` (`toSafeZipEntryName`, `toSafeDownloadFilename`) rejects `../`, `..\`, `/abs`, `C:\`, `\0`, `..`, `%2e%2e`, out-of-root paths, and illegal extension suffixes (`.html`, `.tar`, `.rar`).
  - **Raw Security Headers**: `GET /raw/{path}.txt` emits `Content-Type: text/plain; charset=utf-8`, `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, and `Referrer-Policy: no-referrer`.
  - **`LIKE` Escaping (`_`)**: Verified literal `_` isolation in `PostgresPadRepository` unit SQL checks (`my\\_app/%`) and extended real PostgreSQL integration spec (`my_app` vs `myxapp` / `my_app_sibling`).
- **G3 Playwright E2E & G4 Accessibility (`pnpm --offline e2e`)**: **PASS** (`7/7` Chromium tests green, `17.4s`)
  - Direct subpage list excludes grandchildren and `myxapp` decoys, updates cleanly after deleting child pad, navigates via SPA link, serves `/raw/e2e_proj/child_one.txt` verbatim, downloads & unzips `/export/e2e_proj.zip` via `fflate`, and passes WCAG 2.2 AA `@axe-core/playwright` (`0` violations) on populated sidebar in Light & Dark themes.
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`98,429 B` gzipped JS vs `122,880 B` cap).

---

## 2. Notable Findings & Fixes During M4 QA

1. **Pre-load race on quick SPA link -> immediate clear**: Clicking a populated child link (`e2e_proj/child_one`) and immediately clearing `<textarea>` before initial `GET /api/pads/...` resolves triggers `PollingSync`'s protective `409`/conflict guard rather than silently overwriting server v1 with baseVersion 0; Playwright E2E now awaits loaded body value before clearing.
2. **`Subpages` vs `Refresh subpages` ARIA matching**: Adding `aria-label="Refresh subpages"` alongside the header `Subpages` toggle broke substring regex `/subpages/i` in unit lookup; updated toggle selector to `/^subpages$/i` while preserving descriptive accessible button labels.
