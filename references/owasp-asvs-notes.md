Source URL(s): https://owasp.org/www-project-application-security-verification-standard/
Retrieval date: 2026-12-15
Library / Spec version: OWASP ASVS v4.0.3 and v5.0
Verified: yes

# OWASP ASVS Verification Notes for NoteBook

ASVS provides testable verification controls backing the OWASP Top 10 categories. NoteBook targets ASVS Level 1/2 controls relevant to a public unauthenticated text service.

## 1. Input Validation & Output Encoding (ASVS v4 V5 / ASVS v5 V1 & V2)

- **Positive allowlisting**: Validate every request body, route parameter, and querystring via shared Zod schemas (`packages/shared`) before reaching service logic.
- **Length & depth bounds**: Enforce `<= 255` char paths, `<= 10` depth segments, allowed charset `[a-z0-9\-_/]`, and `<= 512 KB` body caps at both proxy and Fastify.
- **SQL & LIKE safety**: Use parameterized queries exclusively. Escape `%`, `_`, and escape characters in `LIKE` prefix patterns, or prefer `starts_with()`.
- **Output encoding**: Render all pad bodies and path breadcrumbs as plain text in React (never `dangerouslySetInnerHTML`); serve `/raw/*.txt` with `Content-Type: text/plain; charset=utf-8` and `X-Content-Type-Options: nosniff`.

## 2. API & Web Service Security (ASVS v4 V13 / ASVS v5 V4)

- **Strict HTTP message validation**: Reject malformed JSON, oversized payloads (`413`), and invalid schema shapes (`400`) without echoing stack traces.
- **Single-origin design (ADR-006)**: Fastify serves both API and SPA from one origin; no permissive wildcard CORS headers.
- **Abuse & resource limits**: Apply sliding-window rate limiting strictly on write (`POST`) and subtree archive (`GET /export/*.zip`) routes.

## 3. HTTP Security Headers & Browser Protections (ASVS v4 V14.4 / ASVS v5 V3.2 & V3.4)

- Enforce `Content-Security-Policy` (no `unsafe-inline` scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Robots-Tag: noindex, nofollow`, and `Strict-Transport-Security` (behind TLS).
- Set `Content-Disposition: attachment` and sanitized Zip-Slip-safe filenames on `/export/*.zip`.
