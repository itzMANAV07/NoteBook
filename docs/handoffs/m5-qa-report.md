# Milestone M5 QA Report

- **Role**: 4. QA
- **Milestone**: M5 — Hardening
- **Date**: 2026-12-15
- **Exit Gate Status**: Unit (`@notebook/shared`, `@notebook/api`, `@notebook/web`), `RateLimiter` (`>= 90%` G1 coverage), `RedisRateLimitStore` unit Lua checks, `PadPruner`, `AbuseReportService`, OWASP security test suite, reverse-proxy `528k` config, bundle budget (`G5`), Playwright E2E (`G3`), and WCAG 2.2 AA `@axe-core/playwright` (`G4`) all **PASS** cleanly on branch `milestone/m5-hardening`. Real PostgreSQL + Redis `7.4` integration tests and Semgrep (`semgrep/semgrep` OWASP + TypeScript) are wired in `.github/workflows/ci.yml` (`redis`, `postgres`, `semgrep` absent locally on Windows).

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline typecheck`)**: **PASS** (0 Prettier diffs, 0 ESLint errors/warnings including `jsx-a11y` & `security`, 0 strict TypeScript errors across workspaces + `e2e/`).
- **G1 Unit & Coverage (`pnpm --offline -r test:coverage`)**: **PASS** (`>= 80%` overall, `>= 90%` on `PathNormalizer`, `PostgresPadRepository`, `ExportService`, and `RateLimiter`)
  - `@notebook/shared`: `18/18` tests (`98.33%` lines, `95.83%` branches, `100%` functions).
  - `@notebook/api`: `35/35` tests (`92.84%` lines, `85.39%` branches; `RateLimiter` `95.23%`, `InMemoryRateLimitStore` `100%`, `RedisRateLimitStore` `92.85%`, `ExportService` `94.11%`, `AbuseReportService` `100%`, `PadPruner` `100%`, `PostgresPadRepository` `98.3%`).
  - `@notebook/web`: `28/28` tests across 6 files (`96.56%` lines, `88.96%` branches; `SubpagesSidebar` `98.57%`).
- **G2 Security & Audit**: **PASS** (`security-hardening.test.ts`, `abuse-reports.test.ts`, `rate-limiter.test.ts`)
  - `pnpm audit --audit-level=high`: exit code `0` (`0` high/critical; `2` upstream moderate advisories inside transitive `archiver > readdir-glob > minimatch`).
  - Strict sliding-window `429 RATE_LIMIT_EXCEEDED` + `Retry-After` + `X-RateLimit-*` verified on `POST /api/pads/*`, `GET /export/*.zip`, and `POST /api/abuse-reports` + `trustProxy` isolation.
  - Reverse-proxy `deploy/nginx/notebook.conf` (`client_max_body_size 528k;`) + Fastify `bodyLimit` / `524,288`-byte UTF-8 rejection verified.
  - `GET /robots.txt` (`Disallow: /`), `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, strict no-inline `Content-Security-Policy`, `/raw/*.txt` sandbox CSP, conditional HSTS, and salted SHA-256 reporter IP hashing verified.
- **G3 Playwright E2E & G4 Accessibility (`pnpm --offline e2e`)**: **PASS** (`8/8` Chromium tests green, `27.0s`)
  - Verified `/robots.txt`, strict CSP header (`script-src 'self'`, `style-src 'self'`, zero `unsafe-inline`, zero browser CSP console errors), collapsible `Report abuse` submission (`Abuse report received`), and `0` WCAG 2.2 AA violations.
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`99,045 B` gzipped JS vs `122,880 B` limit; Vite reports `332.35 kB` raw / `100.07 kB` kB-unit gzip).

---

## 2. Notable Findings & Fixes During M5 QA

1. **Zero inline `style={{...}}` compliance under strict CSP**: Audit found 4 inline React `style={{ marginTop: ... }}` props (`RootLanding.tsx` and `SubpagesSidebar.tsx`); replaced with CSS classes `.landing-note` and `.sidebar-note` in `tokens.css` so strict `style-src 'self'` executes with zero console violations.
2. **Semgrep Action deprecation**: Replaced legacy `returntocorp/semgrep-action@v1` in CI/audit with official `semgrep/semgrep` container job (`g2-semgrep`) running `p/owasp-top-ten` and `p/typescript` with `--error`.
