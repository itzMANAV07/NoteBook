# Milestone M6 Design Handoff — Deploy & Scale UX Continuity

- **Role**: 1. Designer
- **Milestone**: M6 — Deploy & scale (Days 8 to 10)
- **Date**: 2026-12-15
- **Gate Target**: Exit gate before Architecture (`m6-architecture-handoff.md`)

---

## 1. UX Invariants Under Redis Write Coalescing & Edge Caching

1. **Zero perceived change in autosave & concurrency UX**:
   - Even while Redis buffers rapid saves for 3–5 s before flushing to PostgreSQL, `POST /api/pads/*` continues returning authoritative `{ status: 'saved', version, lastUpdate }` or `409 Conflict` immediately so the `SaveStatusBadge` (`Saved` / `Conflict`), two-tab polling, and non-destructive `StatusBanner` remain instantaneous and consistent.
2. **Instant cross-tab visibility for buffered writes**:
   - Buffered writes in Redis are served seamlessly on `GET /api/pads/*`, `/api/subpages/*`, `/raw/{path}.txt`, and `/export/{path}.zip`, ensuring reloads or second tabs never appear to lose recent saved edits prior to the 4 s Postgres flush.
3. **Abuse Contact Visibility (`WORKFLOWS.md` Release Checklist)**:
   - Expose operator `abuseContactEmail` (via public `GET /api/health` metadata or optional footer/contact hint inside `SubpagesSidebar` `Report abuse` disclosure, configured via `ABUSE_CONTACT_EMAIL`) cleanly without bloating the JS bundle (`<= 120 KB` gzipped, `G5`).
4. **CDN Cache & Availability Hygiene**:
   - Cloudflare bypasses edge cache for `/api/*`, `/raw/*`, `/export/*`, and SPA HTML routes while permitting immutable content-hashed `/assets/*` caching so UI deployments take effect immediately on reload with zero stale asset mismatch.
