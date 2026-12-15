Source URL(s): https://redis.io/docs/latest/develop/use/patterns/distributed-locks/ , https://redis.io/glossary/rate-limiting/ , https://redis.io/docs/latest/develop/interact/pubsub/
Retrieval date: 2026-12-15
Library / Spec version: Redis 7.x
Verified: yes

# Redis Rate Limiting & Pub/Sub Reference

## 1. Atomic Sliding Window Rate Limiting (Sorted Set + Lua)

- Fixed-window counters suffer from boundary bursts (2x limit across window edge).
- A Redis Sorted Set (`ZSET`) + server-side Lua script provides an atomic sliding-window log rate limiter:
  1. `ZREMRANGEBYSCORE key 0 (now - windowMs)` — prune expired entries.
  2. `ZCARD key` — count requests inside active rolling window.
  3. If `count < limit`: `ZADD key now uniqueMember` and `PEXPIRE key windowMs`, return allowed (`1`) + remaining count.
  4. Else: return blocked (`0`).
- Executing inside a single Lua `EVAL`/`EVALSHA` call guarantees atomicity across concurrent Fastify workers without race conditions.
- **Scale note**: For very high request ceilings where `O(N)` member storage per key grows too large, a Sliding Window Counter (two rolling buckets + weighted calculation in Lua) uses `O(1)` memory per client.

## 2. Redis Adapter Behind `RateLimitStore` (ADR-007)

- Keep rate limiting behind the `RateLimitStore` interface so local dev/unit tests can inject an in-memory store while M5+ production/staging injects the Redis adapter.

## 3. Redis Pub/Sub & Write Coalescing (M6 / M7)

- **M6 Write Coalescing**: Buffer frequent pad saves in Redis and flush to PostgreSQL periodically (every 3–5 s) and on disconnect/flush, while preserving version consistency.
- **M7 Cross-instance Sync**: Redis Pub/Sub is fire-and-forget (transient, not persisted) — pair it with `y-websocket` rooms so multiple API instances broadcast live Yjs document updates and awareness events to connected clients.
