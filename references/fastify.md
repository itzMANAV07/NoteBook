Source URL(s): https://fastify.dev/docs/latest/ , https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/ , https://github.com/fastify/fastify-static , https://github.com/fastify/fastify-rate-limit
Retrieval date: 2026-12-15
Library / Spec version: Fastify v5.x (`v5.12.x`), `@fastify/rate-limit >=10.x`
Verified: yes

# Fastify Reference (v5.x)

## 1. Runtime & Core Routing

- Fastify `v5.x` requires Node.js `20+` (NoteBook targets Node 22+; verified locally on Node 26).
- Uses `find-my-way` under the hood for radix-tree routing.
- **Security warning on decoded route parameters**: Fastify percent-decodes parameters/wildcards (`request.params['*']`). Never pass raw route params into `path.join`, `fs.readFile`, or filesystem operations; always normalize with `PathNormalizer` and treat normalized paths strictly as database keys.

## 2. Schema Validation

- Fastify compiles JSON Schemas at startup via Ajv (`ajv`) for fast validation of `body`, `querystring`, `params`, and `headers`, plus fast serialization.
- For NoteBook, every request input is validated using shared Zod schemas from `packages/shared` (either via custom Fastify validator compiler / `fastify-type-provider-zod` if audited in M2, or explicit Zod `safeParse` in route validation hooks).

## 3. Serving the Built SPA (`@fastify/static`)

- Register `@fastify/static` pointing at the built `apps/web/dist` directory:
  ```ts
  await fastify.register(fastifyStatic, {
    root: distDir,
    prefix: '/assets/', // or serve index.html via catch-all non-reserved pad route
  });
  ```
- Keep API (`/api/*`), WebSocket (`/ws/*`), raw (`/raw/*`), export (`/export/*`), `robots.txt`, and `favicon.ico` routes registered before/separate from the SPA catch-all route so reserved prefixes never collide with pad paths.

## 4. Rate Limiting (`@fastify/rate-limit`)

- `@fastify/rate-limit >=10.x` targets Fastify `^5.x`.
- Emits standard `x-ratelimit-limit`, `x-ratelimit-remaining`, `retry-after` headers and returns `429 Too Many Requests` when exceeded.
- Supports custom Redis store injection (`redis` option) or per-route overrides (`config: { rateLimit: { max, timeWindow } }`), aligning with `RateLimitStore` interface inversion (ADR-007).
