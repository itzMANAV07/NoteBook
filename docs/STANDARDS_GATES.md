# Quality Standards & Gates

Every milestone and pull request is gated by objective, automated checks wired into `package.json` and `.github/workflows/ci.yml`. Failing a gate requires fixing the root cause — never disable a rule, skip a test, or lower a threshold.

## 1. Gate Matrix

| Gate                 | When              | Checks                                                                                                                                                              | Pass Criteria                                                                                                         |
| :------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------- |
| **G0 Static**        | Every commit & PR | Prettier (`format:check`), ESLint (`eslint-plugin-jsx-a11y`, `eslint-plugin-security`), `tsc --noEmit` strict, `gitleaks`                                           | Zero errors, zero warnings, zero leaked secrets                                                                       |
| **G1 Tests**         | Every PR          | Vitest unit and Docker Postgres integration suites                                                                                                                  | 100% pass; coverage `>= 80%` overall and `>= 90%` on `PathNormalizer`, `PadRepository`, ZIP export, and `RateLimiter` |
| **G2 Security**      | Every PR          | `pnpm audit` / `osv-scanner`, Semgrep OWASP rules, HTTP header tests, Zip-Slip test, `LIKE`-escape test (including `_`), `512 KB` payload cap test, rate limit test | Zero high or critical findings; all security assertions pass                                                          |
| **G3 Accessibility** | Every UI PR       | `@axe-core/playwright` (`wcag2a`–`wcag22aa`), keyboard-only walkthrough, color contrast check                                                                       | Zero serious or critical issues; WCAG 2.2 AA compliant                                                                |
| **G4 E2E**           | Every PR          | Playwright core user journeys (persistence, 2-tab sync, 409 conflict notice, subpage sidebar, ZIP export, empty pad deletion)                                       | 100% pass on Chromium (Firefox & WebKit nightly)                                                                      |
| **G5 Performance**   | Every PR          | Bundle size check (`vite build`), Lighthouse CI                                                                                                                     | Initial JS `<= 120 KB` gzipped (MVP); Lighthouse Performance `>= 95` & Accessibility `>= 95`                          |
| **G6 Release**       | Before deploy     | Docker image build, Trivy container scan, staging smoke test                                                                                                        | Zero high/critical vulnerabilities; staging smoke test green                                                          |

---

## 2. OWASP Top 10 Mapping

| Category                          | NoteBook Control & Verification                                                                                                                                    |
| :-------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A01 Broken Access Control**     | Reserved route prefix rejection, strict `PathNormalizer`, zero path-to-filesystem mapping, Zip-Slip safe entry-name validation                                     |
| **A02 Cryptographic Failures**    | HTTPS only with HSTS at edge; M7 Private Link mode uses browser WebCrypto AES-256-GCM with symmetric key strictly in URL fragment (`#`)                            |
| **A03 Injection**                 | Parameterized PostgreSQL queries only, `LIKE` wildcard escaping (`%`, `_`, `\`) or `starts_with()`, text-only rendering (no `dangerouslySetInnerHTML`), strict CSP |
| **A04 Insecure Design**           | Abuse controls designed in upfront: `512 KB` body cap, strict sliding-window rate limits, TTL pruning job, abuse report endpoint                                   |
| **A05 Security Misconfiguration** | Strict CSP, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy`, no stack traces returned to clients                           |
| **A06 Vulnerable Components**     | Pinned package versions in `package.json`, committed `pnpm-lock.yaml`, `pnpm audit` in CI (G2), Trivy image scan (G6)                                              |
| **A07 Authentication Failures**   | Not applicable in MVP (loginless by design); M7 optional pad password lock must use strong password hashing/KDF                                                    |
| **A08 Integrity Failures**        | Committed `pnpm-lock.yaml`, clean CI checkouts, pinned GitHub Actions, schema validation via Zod                                                                   |
| **A09 Logging & Monitoring**      | Structured JSON logs with `requestId` on every entry; **zero** pad content or fragment keys logged; alerts on error & abuse spikes                                 |
| **A10 SSRF**                      | Server performs zero user-controlled outbound network requests                                                                                                     |

_(Note: OWASP Top 10:2025 updates also fold SSRF into A01 and add A10 Mishandling of Exceptional Conditions — all validation, DB, and streaming errors must fail closed without leaking internals.)_

---

## 3. Accessibility Specifics (WCAG 2.2 AA)

- **Labelled editor**: Accessible name attached directly to editor textbox (`aria-label` / `EditorView.contentAttributes`).
- **Save status live region**: `aria-live="polite"` announcing `Saved`, `Saving`, `Conflict`, and `Offline` without stealing focus.
- **Visible focus & Focus Not Obscured**: Clear `:focus-visible` outlines (`>= 3:1` contrast); sticky header/banners never obscure focused elements (SC 2.4.11).
- **Target sizes**: Minimum `24 x 24 CSS px` for buttons/toggles (SC 2.5.8).
- **Keyboard-first**: Skip-to-editor link (`Skip to pad editor`), keyboard-reachable sidebar toggle, full breadcrumb navigation, no keyboard traps.
- **Visual & motion**: `>= 4.5:1` text contrast in both dark and light modes (`prefers-color-scheme`), non-color-only state indicators, honors `prefers-reduced-motion`, remains usable at `200%` browser zoom.
