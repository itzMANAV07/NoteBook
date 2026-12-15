# Milestone M2 Design Handoff (REST Error & Conflict Contract)

- **Role**: 1. Designer
- **Milestone**: M2 — Postgres and REST
- **Date**: 2026-12-15
- **Exit Gate**: Human approves the M2 contract & plan before Developer implementation starts.

---

## 1. UX Alignment for Backend REST Responses

M2 builds the PostgreSQL persistence layer and Fastify REST API (`apps/api`) ahead of M3 client sync integration. To guarantee zero rework when M3 connects `PollingSync` to the UI states approved in [m1-design-handoff.md](file:///d:/Hackathon%20Projects/NoteBook/docs/handoffs/m1-design-handoff.md), M2 REST responses must preserve clear, user-actionable semantics:

| HTTP Status               | Condition                               | API JSON Shape                                                    | Future M3 UI Behavior (`SaveStatusBadge` & `StatusBanner`)                                                   |
| :------------------------ | :-------------------------------------- | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| `200 OK` (`GET`)          | Unchanged (`lastUpdate` matched)        | `{ changed: false, version, lastUpdate }`                         | Keep current editor content untouched; stay `Saved` / `Empty pad`                                            |
| `200 OK` (`GET`)          | Updated or initial load                 | `{ changed: true, body, version, lastUpdate }`                    | Populate editor on initial load or apply non-conflicting remote refresh                                      |
| `200 OK` (`POST`)         | Saved non-empty or deleted empty        | `{ status: 'saved', deleted, version, lastUpdate }`               | Update status badge to `✓ Saved` (or `○ Empty pad` when `deleted: true`)                                     |
| `409 Conflict` (`POST`)   | Stale `baseVersion` mismatch            | `{ status: 'conflict', currentBody, currentVersion, lastUpdate }` | **Never overwrite editor text**; badge shows `! Conflict` + top banner offers Keep Mine / Load Latest / Copy |
| `400 Bad Request`         | Invalid/reserved path or bad schema     | `{ error: { code, message } }`                                    | Show `✕ Save error` or `InvalidPathView` with safe plain-text message                                        |
| `413 Content Too Large`   | Body exceeds `512 KB` (`524,288` bytes) | `{ error: { code: 'PAYLOAD_TOO_LARGE', message } }`               | Show non-destructive banner warning user to trim pad under `512 KB`                                          |
| `503 Service Unavailable` | Database temporarily unreachable        | `{ error: { code: 'SERVICE_UNAVAILABLE', message } }`             | Trigger M3 `⚠ Offline — retrying` exponential backoff without discarding text                                |

---

## 2. Single-Origin Serving Notes (ADR-006)

- Visiting any non-reserved browser path directly on the Fastify server (e.g., `http://127.0.0.1:3000/Team/Notes/`) serves the built `apps/web/dist/index.html` SPA shell (`200 OK`) with `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
- Requests to unknown `/api/*` routes return `404` JSON (`{ error: { code: 'NOT_FOUND', message } }`), never falling back to `index.html`.
- Requests to `/raw/*`, `/export/*`, and `/ws/*` return `404` JSON in M2 until implemented in M4/M7 so reserved prefixes never leak into the SPA pad view.
