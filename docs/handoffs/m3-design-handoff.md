# Milestone M3 Design Handoff (Sync, Conflict & Offline UX)

- **Role**: 1. Designer
- **Milestone**: M3 — Sync and autosave
- **Date**: 2026-12-15
- **Exit Gate**: Human approves the M3 sync/conflict UX design before Developer implementation starts.

---

## 1. Sync & Status Flows

1. **Initial Pad Load (`/<path>`)**:
   - Editor displays non-blocking load/ready state while `GET /api/pads/{path}` runs (`Saved` if existing non-empty content loaded; `Empty pad` if `version === 0`).
   - If the user begins typing before initial load completes and server already holds non-empty content, surface the non-destructive **Conflict Banner** instead of silently overwriting local typing.
2. **Debounced Autosave (`500`–`1000 ms`, `700 ms` default)**:
   - Typing transitions badge to `↻ Saving...` while debouncing/saving and `✓ Saved` on `200 OK` (or `○ Empty pad` when clearing content deletes the row).
   - Switching tabs (`visibilitychange` -> `hidden`) or closing/reloading (`beforeunload`) flushes dirty edits immediately using `fetch(..., { keepalive: true })`.
3. **Background Polling (`1`–`2 s`, `1500 ms` default)**:
   - Runs **only while the tab is visible**.
   - Clean tab receives remote changes automatically (`Saved`).
4. **Non-Destructive Conflict Notice (`409 Conflict` or Dirty Poll Collision)**:
   - **Never clears or overwrites the user's editor text.**
   - Displays a high-contrast inline `StatusBanner` (`role="region"`, `aria-label="Sync conflict"`) directly above `#pad-editor` inside `.main-pane` (header stays fixed height with zero header shift):
     - Message: `"Another edit updated this pad (v{serverVersion}). Your unsaved draft is preserved below."`
     - Actions (all `>= 36x36px` buttons with `:focus-visible` rings):
       1. **`Keep mine`** (`btn-primary`): saves local editor text onto `serverVersion`.
       2. **`Use server version`**: replaces editor text with `serverBody` and syncs to `serverVersion`.
       3. **`Copy my draft`**: copies current local text to clipboard with inline `"Copied"` confirmation.
       4. **`View server text`** (collapsible `<details>` preview showing `serverBody` strictly as plain `<pre>` text — zero `dangerouslySetInnerHTML`).
5. **Offline & Retry Backoff**:
   - Network failure or `5xx` transitions badge to `⚠ Offline — retrying` and renders a non-blocking banner with a `Retry now` button while exponential backoff (`1s -> 2s -> 4s -> 8s -> 15s`) and browser `online` listener auto-recover.

---

## 2. Accessibility & Theme Details

- All status badges (`Saving...`, `Saved`, `Empty pad`, `Conflict`, `Offline — retrying`, `Save error`) combine icon + text inside `<div role="status" aria-live="polite">`.
- Conflict and error banners use `>= 4.5:1` text contrast in both light (`#FFF8C5` / `#6E4A00` conflict, `#FFEBE9` / `#82071E` error) and dark (`#2B2111` / `#F2CC60` conflict, `#31181C` / `#FFA198` error) palettes.
- Plain `<pre>` server comparison block wraps long lines (`white-space: pre-wrap; word-break: break-word`) so `200%` zoom / `320px` viewports never overflow horizontally.
