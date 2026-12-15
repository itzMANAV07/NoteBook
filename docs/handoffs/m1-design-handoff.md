# Milestone M1 Design Handoff

- **Role**: 1. Designer
- **Milestone**: M1 — Router and editor shell
- **Date**: 2026-12-15
- **Exit Gate**: Human approves the design before Developer implementation starts.

---

## 1. UX Flows

1. **Direct URL Pad Entry (`/<path>`)**:
   - User opens any non-reserved URL (e.g., `/Team/Backend_Notes/`).
   - Client catch-all router runs `PathNormalizer`:
     - **Valid normalized path** (e.g., `team/backend_notes`): if raw URL differed in case or trailing/repeated slashes, canonicalize address bar via `window.history.replaceState` without full reload; render full-viewport editor immediately with breadcrumbs and collapsible subpage sidebar.
     - **Invalid path** (illegal characters, depth `> 10`, length `> 255`, or reserved prefix `api|ws|raw|export|assets|robots.txt|favicon.ico`): display a clear, non-technical error card explaining valid path syntax (`a-z`, `0-9`, `-`, `_`, `/`, max depth 10, max length 255) plus a link to `/` and quick-jump input.
2. **Root Entry (`/`)**:
   - Displays a focused, zero-clutter NoteBook landing card: quick URL path input (`Open or create pad` -> e.g., typing `my-notes` and pressing Enter opens `/my-notes`), short 1-sentence privacy note (`No login — anyone with the URL can read and edit`), and reserved/rules hint.
3. **Navigation via Breadcrumbs & Sidebar**:
   - Breadcrumbs above/in header link to `/` and every parent segment (`team` -> `/team`, `backend_notes` -> current page).
   - Collapsible sidebar (`aside`) lists direct subpages (static shell in M1, wired to `parent_path` API in M4) plus a quick-create subpage form (`Add subpage` under current pad) and M4 export placeholders (`/raw/{path}.txt`, `/export/{path}.zip`).

---

## 2. Wireframe & Layout Architecture

```text
[ Skip to pad editor ] (visible on focus)
+-------------------------------------------------------------------------------+
| NoteBook  /  team  /  backend_notes          [● Ready]  [Theme]  [Subpages ≡] |  <- 48px Header
+-------------------------------------------------------+-----------------------+
| [Optional non-destructive Conflict / Offline banner]  | Subpages (M1 static)  |
|                                                       | + Create subpage...   |
|  Full-viewport distraction-free <textarea>            | • (No subpages yet)   |
|  (fills 100% remaining height & width,                |                       |
|   zero layout shift, monospace/system readable font)  | Exports (M4 preview)  |
|                                                       | • Raw .txt (M4)       |
|                                                       | • Zip tree (M4)       |
+-------------------------------------------------------+-----------------------+
```

### Responsive Behavior & 200% Zoom

- **Desktop (`>= 768px`)**: CSS Grid (`1fr auto`), editor takes full remaining viewport height (`height: calc(100dvh - 48px)`), sidebar is `260px` wide when open and `0px` (`hidden` / `display: none`) when collapsed.
- **Mobile / `200%` Zoom (`< 768px` or narrow viewport)**: Sidebar defaults to collapsed; when toggled open, docks cleanly below the header/above or as an inline panel with `max-width: 100%` so controls never clip or overlap focused editor elements (WCAG 2.4.11) and zero horizontal scrollbar occurs (WCAG 1.4.10).

---

## 3. Component Inventory (`apps/web`)

| Component         | Role / Semantics                                                | Notes                                                                                                      |
| :---------------- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `AppShell`        | `<header>`, `<main>`, `<aside>`, skip link                      | Manages theme (`system`/`light`/`dark`) and sidebar expanded state                                         |
| `SkipLink`        | `<a href="#pad-editor">`                                        | First tab stop; visible on `:focus-visible`                                                                |
| `Breadcrumbs`     | `<nav aria-label="Breadcrumb">` with `<ol>`                     | Home `/` link + clickable parent path segments; current segment has `aria-current="page"`                  |
| `SaveStatusBadge` | `<div role="status" aria-live="polite">`                        | Renders icon + text for all 6 states (`empty`, `ready`, `saving`, `saved`, `conflict`, `error`, `offline`) |
| `ThemeToggle`     | `<button type="button">` (`>= 36x36px`)                         | Cycles/toggles Light & Dark while defaulting to `prefers-color-scheme`                                     |
| `SidebarToggle`   | `<button aria-expanded aria-controls>` (`>= 36x36px`)           | Keyboard-reachable toggle for `<aside id="subpages-sidebar">`                                              |
| `SubpagesSidebar` | `<aside id="subpages-sidebar" aria-label="Subpages">`           | Static shell in M1 with subpage quick-jump input + M4 export preview links                                 |
| `PadEditor`       | `<textarea id="pad-editor" aria-label="Pad editor for {path}">` | Full-viewport controlled plain-text editor (plain `<textarea>` in M1 per `ADR-009`)                        |
| `StatusBanner`    | `<div role="alert">` (only when active)                         | Non-destructive conflict/error/offline notice slot (never clears editor text)                              |
| `RootLanding`     | `<section>` inside `<main>`                                     | Pad jumper form (`<label>` + `<input>` + submit button) for `/`                                            |
| `InvalidPathView` | `<section role="region" aria-labelledby>`                       | Clear validation error message & link back to `/`                                                          |

---

## 4. UI States Specification

| State                | Visual Indicator (Icon + Text — Never Color Alone) | Behavior                                                       |
| :------------------- | :------------------------------------------------- | :------------------------------------------------------------- |
| **Empty**            | `○ Empty pad`                                      | New/blank pad; zero DB row until non-empty content saved (M2+) |
| **Ready (M1 Shell)** | `○ Local shell`                                    | M1 editable shell before M2/M3 backend sync is wired           |
| **Saving (M3)**      | `↻ Saving...`                                      | Shown while debounced POST is in flight                        |
| **Saved (M3)**       | `✓ Saved`                                          | Shown when server confirms current version                     |
| **Conflict (M3)**    | `! Conflict` + non-destructive top banner          | Preserves user's local text; offers Copy/Keep Mine/Load Latest |
| **Error**            | `✕ Save error` + retry notice                      | Preserves local text; announces error cleanly                  |
| **Offline (M3)**     | `⚠ Offline — retrying`                             | Preserves local edits in memory/local buffer while retrying    |

---

## 5. Theme & Accessibility Checklist (WCAG 2.2 AA)

- **Color Palette & Contrast**:
  - **Light Mode**: Background `#FFFFFF`, Header/Sidebar `#F6F8FA`, Text `#1F2328` (`15.8:1`), Secondary `#57606A` (`5.9:1`), Focus Ring `#0969DA` (`4.5:1+` against `#FFFFFF` & `#F6F8FA`).
  - **Dark Mode**: Background `#0D1117`, Header/Sidebar `#161B22`, Text `#F0F6FC` (`16.9:1`), Secondary `#9DA7B3` (`6.7:1`), Focus Ring `#58A6FF` (`7.4:1+`).
- **Targets (SC 2.5.8)**: All interactive buttons (`ThemeToggle`, `SidebarToggle`, breadcrumb links/buttons) have minimum `36 x 36 CSS px` hit targets (`>= 24 x 24 px`).
- **Focus Not Obscured (SC 2.4.11)**: Static non-overlapping header (`48px`) outside scrollable editor body; `:focus-visible` `2px` solid ring with `2px` offset.
- **Reduced Motion**: `@media (prefers-reduced-motion: reduce)` sets `transition: none` and `animation: none`.
- **XSS Safety**: Pad text and breadcrumbs rendered strictly as text (`value` / text nodes), zero `dangerouslySetInnerHTML`.
