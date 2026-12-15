# Milestone M4 Design Handoff — Subpages, Raw Text, and ZIP Export

- **Role**: 1. Designer
- **Milestone**: M4 — Subpages, ZIP, raw (Day 6)
- **Date**: 2026-12-15
- **Gate Target**: Exit gate before Architecture (`m4-architecture-handoff.md`)

---

## 1. UX Flows & Updated Sidebar Layout

Building directly on the M1/M3 workspace (`Breadcrumbs` + `StatusBanner` + `<main>` full-bleed editor + collapsible `SubpagesSidebar`):

```text
+--------------------------------------------------------------------------+
| NoteBook / team / sprint_1        [Saved] [Theme: Auto] [Subpages]       |
+---------------------------------------------------+----------------------+
|                                                   | Subpages   [Refresh] |
|  Editor (<textarea>)                              |                      |
|  - Active route updates on sidebar click cleanly  | New subpage name     |
|  - Unsaved edits flush before SPA navigation      | [ e.g. notes       ] |
|                                                   | [ Open subpage     ] |
|                                                   |                      |
|                                                   | Direct children (2): |
|                                                   | • backend            |
|                                                   | • frontend_notes     |
|                                                   |                      |
|                                                   | -------------------- |
|                                                   | Exports              |
|                                                   | [ Raw text (.txt)  ] |
|                                                   | [ Download ZIP     ] |
+---------------------------------------------------+----------------------+
```

### Key UX Rules

1. **Direct child subpages list**:
   - Displays only non-empty direct subpages (`parent_path = currentPath`) fetched from `/api/subpages/{currentPath}`.
   - Each item renders as a semantic `<a href="/{childPath}">` link displaying the child's relative segment name (e.g., `frontend_notes` for `team/sprint_1/frontend_notes`) strictly as plain text (no `dangerouslySetInnerHTML`).
   - Clicking a subpage link performs SPA navigation (`preventDefault` on regular left click without modifier keys; middle/Ctrl-click opens in a new tab naturally).
   - Empty list state: clear helper text `No subpages yet.` Loading state: `Loading subpages…`. Error/offline state: non-intrusive inline status message with manual `Refresh` action.
   - Because NoteBook follows privacy by URL obscurity (`ADR-005`), `/` root never lists all top-level pads (`SubpagesSidebar` is only rendered for active non-root pad paths).
2. **Manual `Refresh` control**:
   - Compact `Refresh` button beside the `Subpages` heading reloads direct children on demand; sidebar also refreshes automatically when opening a path or returning tab visibility.
3. **Raw Text & ZIP Export actions**:
   - **Raw text (`.txt`)**: `<a href="/raw/{currentPath}.txt" target="_blank" rel="noopener noreferrer">` opens plain UTF-8 text in a new tab without disturbing the active editor draft.
   - **Download ZIP (`.zip`)**: `<a href="/export/{currentPath}.zip" download="{leafSlug}.zip">` streams a `.zip` archive of `{currentPath}` and all non-empty descendants (`{currentPath}/...`) directly from Fastify.
4. **No M5 UI Premature Wiring**:
   - Keep M5 abuse report / lock controls out of M4 to maintain minimal surface clarity and keep initial bundle JS well under the `120 KB` gzipped limit (`G5`).

---

## 2. WCAG 2.2 AA & Visual Design Requirements

- **Interactive target sizing**: Subpage list links, `Refresh` button, `Raw text (.txt)`, and `Download ZIP` links all maintain `min-height: 2.25rem` (`36px >= 24x24 CSS px`) with clear padding and `0.25rem` vertical rhythm.
- **Keyboard & Focus**: All links/buttons are native HTML `<button>` / `<a href>` controls reachable via `Tab`, preserving visible `2px` `--focus-ring` outlines (`>= 3:1` contrast) in both Light and Dark themes.
- **Screen readers**:
  - Subpages list wrapped in `<nav aria-label="Direct subpages">` when items are present.
  - External/new-tab raw link conveys purpose clearly (`Raw text (.txt)`), with `aria-label` or visible label context cleanly separated.
  - Refresh button uses explicit `aria-label="Refresh subpages"` and polite/status feedback on failure (`role="status"`).
- **Reflow (`320px`) & `prefers-reduced-motion`**: Sidebar stacks cleanly beneath editor at `< 768px` (`tokens.css`) with zero horizontal overflow and no motion-dependent cues.
