Source URL(s): Master Plan PDF (Sections 2–4, 13); public verification via https://github.com/search?q=dontpad (client/API convention docs)
Retrieval date: 2026-12-15
Library / Spec version: Product Spec v1 (NoteBook)
Verified: partial (Original external `dontpad-behavior.md` research attachment was not supplied; consolidated from Master Plan PDF product requirements + verified public Dontpad API/behavior conventions)

# Dontpad Behavior & NoteBook Product Specification

## 1. Core Product Model

- **Zero-auth, URL-as-key**: Opening any URL path immediately renders an editable notepad. No sign-up, no login, and no manual Save button. Privacy comes solely from URL obscurity (plus M5/M7 optional protections).
- **Virtual folder tree**: Slashes (`/`) in the URL define nested pads (e.g., `/project/backend/todo` is a distinct pad whose `parent_path` is `project/backend`).
- **Lazy provisioning**: Visiting an empty/non-existent path displays an empty editor without inserting a database row. A row is persisted **only** when non-empty content is saved; saving empty content deletes the database row.

## 2. Path Normalization & Reserved Routes (ADR-004)

- Lowercase all path characters.
- Strip leading/trailing slashes and collapse repeated slashes (`//` -> `/`).
- Allowed characters: `[a-z0-9\-_/]` (Note: `_` is a valid path character!).
- Limits: maximum path depth `10` segments, maximum normalized length `255` characters.
- Reserved top-level prefixes (cannot be used as pads): `api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`.

## 3. Sync & Polling Protocol (Sync v1)

- **Autosave**: Debounce edits (`500`–`1000 ms`), and flush pending edits on `beforeunload` and `visibilitychange` (tab hidden).
- **Conditional polling**: Poll server every `1`–`2 s` **only while the tab is visible**, passing the client's known `lastUpdate` timestamp (epoch ms) or `version`.
  - When unchanged, the server returns `{ changed: false }` **without** resending `body`.
  - When changed, the server returns `{ changed: true, body, lastUpdate, version }`.
- **Optimistic concurrency**:
  - `POST` writes carry the client's `baseVersion` (or `0` for newly provisioned pads).
  - On version mismatch, the server returns `409 Conflict` with `{ currentBody, currentVersion, lastUpdate }`.
  - The client must **never** silently overwrite the user's unsaved text; it displays a non-destructive conflict notice allowing the user to compare/keep/merge or adopt server content.

## 4. Subpages & Exports

- **Direct subpages**: Sidebar lists direct children of the current pad using `parent_path` queries (not arbitrary recursive prefix scans for sidebar display).
- **Breadcrumbs**: Navigable path segments above the editor.
- **Raw text export**: `GET /raw/{path}.txt` serves plain text (`Content-Type: text/plain; charset=utf-8`, `X-Content-Type-Options: nosniff`).
- **Streaming ZIP export**: `GET /export/{path}.zip` streams all non-empty pads in the subtree `{path}` and `{path}/...` with Zip-Slip safe relative entry names and proper `LIKE` wildcard escaping (handling `_` literally).

## 5. Mandatory Abuse & Security Controls (M5)

- `512 KB` maximum payload cap at both reverse proxy and Fastify app.
- Rate limits (strict on `POST` saves and `GET /export/*.zip`).
- `X-Robots-Tag: noindex, nofollow` headers + `robots.txt` disallowing crawling.
- Strict CSP, `nosniff`, `Referrer-Policy`, no pad content logged, abuse report endpoint, and TTL pruning job.
