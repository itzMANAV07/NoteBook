Source URL(s): https://owasp.org/Top10/ and https://owasp.org/www-project-top-ten/
Retrieval date: 2026-12-15
Library / Spec version: OWASP Top 10:2021 and OWASP Top 10:2025
Verified: yes

# OWASP Top 10 Reference

NoteBook's `PLAN.md` maps controls to the OWASP Top 10:2021 numbering (A01–A10), while OWASP Top 10:2025 updated category ordering and merged SSRF into Broken Access Control. Both mappings are tracked below so audits cover every category.

## OWASP Top 10:2021 (Baseline Mapping Used in `STANDARDS_GATES.md`)

- **A01:2021 Broken Access Control**: Reserved prefixes, strict `PathNormalizer`, zero filesystem path construction from user paths, Zip-Slip safe archive entry names.
- **A02:2021 Cryptographic Failures**: HTTPS only, HSTS, optional M7 client-side AES-GCM encryption with key stored solely in URL fragment (`#`).
- **A03:2021 Injection**: Parameterized SQL queries, `LIKE` wildcard escaping (`%`, `_`, escape char) or `starts_with()`, text-only rendering (no `dangerouslySetInnerHTML`), strict CSP.
- **A04:2021 Insecure Design**: Abuse controls designed upfront — `512 KB` payload cap, rate limits, TTL pruning, abuse report endpoint.
- **A05:2021 Security Misconfiguration**: CSP, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex`, `Referrer-Policy`, no stack traces exposed to clients.
- **A06:2021 Vulnerable and Outdated Components**: Pinned versions, `pnpm audit` / `osv-scanner` in CI (G2), Trivy image scan (G6).
- **A07:2021 Identification and Authentication Failures**: No login by design; optional M7 password lock uses proper key derivation/hashing.
- **A08:2021 Software and Data Integrity Failures**: Committed `pnpm-lock.yaml`, clean CI checkout, signed/verified container builds.
- **A09:2021 Security Logging and Monitoring Failures**: Structured JSON logs with request IDs, never log pad content or secret fragments, monitor error/abuse spikes.
- **A10:2021 Server-Side Request Forgery (SSRF)**: Server makes zero user-controlled outbound HTTP requests.

## OWASP Top 10:2025 Updates

- **A01:2025 Broken Access Control** (now incorporates SSRF)
- **A02:2025 Security Misconfiguration**
- **A03:2025 Software Supply Chain Failures** (expanded from A06:2021)
- **A04:2025 Cryptographic Failures**
- **A05:2025 Injection**
- **A06:2025 Insecure Design**
- **A07:2025 Authentication Failures**
- **A08:2025 Software or Data Integrity Failures**
- **A09:2025 Security Logging and Alerting Failures**
- **A10:2025 Mishandling of Exceptional Conditions** (fail closed on validation, DB, rate-limiter, and streaming errors without leaking internals).
