# Milestone M5 Architecture Handoff — Security Hardening & Abuse Controls

- **Role**: 2. Architect
- **Milestone**: M5 — Hardening (Day 7)
- **Date**: 2026-12-15
- **ADR References**: `ADR-007`, `ADR-016`, `ADR-017`
- **Reference Docs**: [redis-rate-limiting.md](../../references/redis-rate-limiting.md), [http-security-headers.md](../../references/http-security-headers.md), [owasp-top10.md](../../references/owasp-top10.md), [owasp-asvs-notes.md](../../references/owasp-asvs-notes.md)

---

## 1. Shared Contracts & Validation (`packages/shared`)

1. Extend [pad-schemas.ts](../../packages/shared/src/pad-schemas.ts):
   - `AbuseReportReasonSchema = z.enum(['illegal_content', 'malware_phishing', 'harassment_doxxing', 'copyright', 'spam', 'other'])`
   - `CreateAbuseReportSchema = z.strictObject({ padPath: NormalizedPathSchema, reason: AbuseReportReasonSchema, details: z.string().trim().max(1000).default('') })`
   - `AbuseReportResponseSchema = z.strictObject({ id: z.string().min(1), status: z.literal('received'), createdAt: z.string().min(1) })`
2. Extend [contracts.ts](../../packages/shared/src/contracts.ts) (ISP-segregated):
   - `AbuseReportRepository`: `createReport(input: { padPath: string; reason: AbuseReportReason; details: string; reporterHash: string }): Promise<{ readonly id: string; readonly createdAt: string }>`
   - `PadRetentionStore`: `pruneExpiredPads(cutoffEpochMs: number, batchSize: number): Promise<number>`

---

## 2. Backend Security & Rate-Limiting Architecture (`apps/api`)

### 2.1 Migrations (`apps/api/migrations/002_create_abuse_reports_and_ttl_index.sql`)

- `abuse_reports` table (`id BIGSERIAL PRIMARY KEY`, `pad_path TEXT NOT NULL`, `reason TEXT NOT NULL`, `details TEXT NOT NULL DEFAULT ''`, `reporter_hash TEXT NOT NULL`, `status TEXT NOT NULL DEFAULT 'open'`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`).
- `idx_pads_updated_at_ms ON pads (updated_at_ms)` enabling fast batched range pruning for `PAD_TTL_DAYS`.

### 2.2 Rate Limiting (`RateLimiter` + `RateLimitStore` Adapters)

- **`RateLimiter`** (`apps/api/src/services/rate-limiter.ts`):
  - Depends strictly on `RateLimitStore` (`packages/shared`) — DIP.
  - Exposes `check(bucket: 'write' | 'zip' | 'abuse' | 'read', clientIp: string): Promise<RateLimitDecision & { readonly limit: number }>` with strict defaults:
    - `write` (`POST /api/pads/*`): `60` req / `60_000 ms`
    - `zip` (`GET /export/*.zip`): `10` req / `60_000 ms`
    - `abuse` (`POST /api/abuse-reports`): `5` req / `60_000 ms`
    - `read` (`GET /api/pads/*`, `/api/subpages/*`, `/raw/*`): `240` req / `60_000 ms`
- **`RedisRateLimitStore`** (`apps/api/src/rate-limit/redis-rate-limit-store.ts`):
  - Uses `ioredis@6.1.1` atomic Lua sorted-set sliding window (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, `PEXPIRE`).
- **`InMemoryRateLimitStore`** (`apps/api/src/rate-limit/in-memory-rate-limit-store.ts`):
  - Uses `Clock` with exact rolling timestamp window cleanup for unit/dev/E2E when `REDIS_URL` is absent.

### 2.3 Hardening Middleware, Security Headers, `/robots.txt` & Proxy Cap

- **`apps/api/src/app.ts`**:
  - Configure `trustProxy` cleanly via `BuildAppOptions`.
  - Default `onSend` sets `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and strict default `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`) unless overridden (keeping `default-src 'none'; sandbox` on `/raw/*`).
  - Attach `Strict-Transport-Security: max-age=31536000; includeSubDomains` when `enableHsts` or TLS proxy header (`x-forwarded-proto === 'https'`).
  - Serve `GET /robots.txt` (`User-agent: *\nDisallow: /\n`, `Content-Type: text/plain; charset=utf-8`).
  - Redact sensitive request/response fields in Pino logger (`req.body`, `req.headers.authorization`, `req.headers.cookie`, `res.body`).
- **Proxy 512 KB & Edge Cap** (`deploy/nginx/notebook.conf`):
  - Enforces `client_max_body_size 528k;` + edge rate-limit zones + TLS/proxy headers in front of Fastify.

### 2.4 Abuse Reporting & TTL Pruning

- `AbuseReportService` + `POST /api/abuse-reports` (`apps/api/src/routes/abuse-routes.ts`): hashes `request.ip` via keyed SHA-256 (`ABUSE_IP_SALT` / fallback ephemeral secret) before storage.
- `PadPruner` (`apps/api/src/services/pad-pruner.ts`) + CLI script `apps/api/src/jobs/prune-pads.ts` (`pnpm --filter @notebook/api prune`): deletes expired rows in bounded batches (`500` rows per transaction/query) using `idx_pads_updated_at_ms`.

---

## 3. Frontend Updates (`apps/web`)

1. Remove inline `style={{ ... }}` attributes in `RootLanding.tsx` & `SubpagesSidebar.tsx` (replace with CSS classes `.landing-note`, `.sidebar-note` in `tokens.css`).
2. Extend `SubpagesSidebar.tsx` with collapsible `Report abuse` form calling `POST /api/abuse-reports`, keeping initial gzipped JS `<= 122,880 B` (`G5`).
3. Ensure `PollingSync` / `FetchPadSyncTransport` preserve unsaved drafts cleanly on `429 RATE_LIMIT_EXCEEDED`.

---

## 4. CI & Security Verification (`G0`–`G5`)

- Add `redis:7.4-alpine` alongside `postgres:17-alpine` in CI integration tests (`RedisRateLimitStore` Lua test + `AbuseReportRepository` + `pruneExpiredPads` SQL tests).
- Add `g2-semgrep` CI job running official `semgrep/semgrep` container (`semgrep scan --config p/owasp-top-ten --config p/typescript --error`).
- Comprehensive security suite (`security-hardening.test.ts` + E2E Playwright `robots.txt` / abuse report / rate limit / strict CSP / zero console CSP error verification) keeping coverage `>= 90%` on `RateLimiter`, `PadRepository`, `ExportService`, and `PathNormalizer`.
