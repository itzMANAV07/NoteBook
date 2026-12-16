# Cloudflare Edge Configuration Guide

This runbook documents the required Cloudflare edge settings placed in front of NoteBook's Nginx reverse proxy (`deploy/nginx/notebook.conf`).

---

## 1. DNS & Proxy Mode

- Point apex (`A`/`AAAA`) or subdomain (`CNAME`) DNS records to the origin load balancer or container host.
- Enable **Proxied** (orange cloud) mode so Cloudflare DDoS mitigation, TLS termination, and WAF inspect traffic before reaching origin port `443`.
- Lock origin firewall ingress on TCP `80`/`443` exclusively to published Cloudflare IPv4/IPv6 ranges plus administrative/monitoring CIDR blocks.

## 2. TLS & Origin Trust

1. **SSL/TLS Encryption Mode**: Set to **Full (strict)**.
2. **Origin Certificate**: Issue a 15-year Cloudflare Origin CA certificate and mount it into the `proxy` container at `/etc/nginx/ssl` (see commented volume in `docker-compose.prod.yml`).
3. **Always Use HTTPS & HSTS**:
   - Enable **Always Use HTTPS** at Cloudflare edge.
   - NoteBook's Fastify app and Nginx config both emit `Strict-Transport-Security: max-age=31536000; includeSubDomains` for HTTPS requests (`enableHsts` in production or `X-Forwarded-Proto: https`). Enable HSTS only once HTTPS is verified end-to-end.
4. **Origin Client IP Preservation**:
   - Set `TRUST_PROXY=true` on the NoteBook API (`docker-compose.prod.yml`).
   - Add Cloudflare IP ranges with Nginx `set_real_ip_from <cloudflare-cidr>; real_ip_header CF-Connecting-IP;` so Fastify's per-IP sliding-window `RateLimiter` sees end-user IPs rather than Cloudflare edge PoP IPs.

## 3. Caching Rules (Zero Stale Pad or HTML Mismatch)

Because URLs are mutable collaborative pads and the SPA falls back on arbitrary non-reserved paths:

| Path Pattern                    | Edge Cache Rule                          | Rationale                                                                        |
| :------------------------------ | :--------------------------------------- | :------------------------------------------------------------------------------- |
| `/api/*`                        | **Bypass Cache**                         | Live pad reads, runtime `/api/config` (`no-store`), subpages, and health/metrics |
| `/raw/*`                        | **Bypass Cache**                         | Live `text/plain` exports of pads                                                |
| `/export/*`                     | **Bypass Cache**                         | Live streaming `.zip` tree exports                                               |
| `/assets/*`                     | **Cache Everything** (Edge TTL `1 year`) | Vite content-hashed static JS/CSS bundles (`immutable`)                          |
| `/*` (SPA HTML & `/robots.txt`) | **Bypass Cache** (`no-cache`)            | Always serve current `index.html` asset hashes & headers cleanly                 |

## 4. WAF & Rate-Limit Alignment

- **Request Size Cap**: Align Cloudflare's max request body policy (`>= 528 KB`) with `deploy/nginx/notebook.conf` (`client_max_body_size 528k;`) and Fastify (`bodyLimit = 524,288 B` + `16 KB` envelope), blocking multi-megabyte spam floods at the edge before origin bandwidth is consumed.
- **Managed WAF Rulesets**: Enable Cloudflare Managed Ruleset + OWASP Core Ruleset (monitor in log mode first if users store code/Markdown snippets inside pads so legitimate `POST /api/pads/*` text edits containing HTML/SQL examples are not falsely blocked).
- **Edge Rate Limiting (Defense-in-Depth)**: Configure coarse Cloudflare rate limits (e.g., `/export/*` burst throttling) to reinforce NoteBook's Redis-backed `RateLimiter`.

---

## 5. Serverless Deployment: Cloudflare Workers + Static Assets + D1

NoteBook also ships a dedicated zero-server Cloudflare Worker adapter (`@notebook/worker`) in `apps/worker/` using Cloudflare **Workers Static Assets** + **D1 (SQLite)** (`notebook-db`, UUID `f390adeb-3b8f-4112-877d-67e4de6914f7`) + `fflate` ZIP archiving while preserving `@notebook/shared` validation, optimistic concurrency, Zip-Slip checks, and strict security headers:

1. **Authenticate `cf` CLI once** (or configure `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_DEPLOY_ENABLED=true` in GitHub Actions for `.github/workflows/deploy-cloudflare.yml`):
   ```sh
   pnpm --filter @notebook/worker exec cf auth login
   ```
2. **Build & Deploy Staging (`GATE_MODE=first-visit`)**:
   - Staging Worker: `notebook-staging` (`https://notebook-staging.myself-manav24.workers.dev`), backed by staging D1 `notebook-db-staging` (`a3746892-84af-40e6-a4ae-5c81be15cd0d`).
   ```sh
   CF_DEPLOY_TARGET=staging pnpm --filter @notebook/worker deploy
   node scripts/smoke-test.mjs --base-url https://notebook-staging.myself-manav24.workers.dev --expect-gate
   ```
3. **Build & Deploy Production (`GATE_MODE=first-visit` default, or `GATE_MODE=off` for instant open rollback)**:
   ```sh
   pnpm --filter @notebook/worker deploy
   node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-gate
   ```
   To disable the gate without rebuilding `@notebook/web`:
   ```sh
   GATE_MODE=off pnpm --filter @notebook/worker build && pnpm --filter @notebook/worker exec cf deploy --prebuilt
   node scripts/smoke-test.mjs --base-url https://notebook.myself-manav24.workers.dev --expect-open
   ```
4. **Cloudflare Cache Purge for `/` After Mode Switch / Rollback**:
   - Whenever switching `GATE_MODE` on a custom domain (`off` <-> `first-visit`), purge `/` at Cloudflare edge (Caching -> Configuration -> Custom Purge -> `https://<domain>/`) so edge caches revalidate `Cache-Control: no-cache` immediately alongside `GET /api/config` (`no-store`).
