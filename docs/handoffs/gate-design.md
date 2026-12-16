# Disguise Gate Design Handoff (`gate-design.md`)

- **Role**: 1. Designer
- **Spec Reference**: [docs/gate-spec.md](../gate-spec.md) (Sections 15.1, 15.2, 15.8)
- **Date**: 2026-12-16
- **Gate Target**: Exit gate before Architecture (`gate-architecture.md`) -> Human approval required before Development (`STEP 2c`)

---

## 1. Visual Theme Matrix (System `prefers-color-scheme`)

The Disguise Gate strictly follows `@media (prefers-color-scheme: dark | light)` using pure neutral monochrome surfaces so no NoteBook branding, header, sidebar, or editor theme chrome appears:

| Token               | Light Mode (`prefers-color-scheme: light`) | Dark Mode (`prefers-color-scheme: dark`) | Contrast Ratio                                                                        |
| :------------------ | :----------------------------------------- | :--------------------------------------- | :------------------------------------------------------------------------------------ |
| `--gate-bg`         | `#ffffff` (white)                          | `#000000` (black)                        | —                                                                                     |
| `--gate-fg`         | `#000000` (black)                          | `#ffffff` (white)                        | **21.0:1** (`>= 4.5:1` WCAG 2.2 AA)                                                   |
| `--gate-focus-ring` | `2px solid #000000` (`offset: 3px`)        | `2px solid #ffffff` (`offset: 3px`)      | **21.0:1** (`>= 3:1` WCAG 2.4.7 / 2.4.11)                                             |
| `--gate-error-fg`   | `#000000`                                  | `#ffffff`                                | **21.0:1** (never color-only: explicit text + `role="status"` / `aria-live="polite"`) |

> Note: Stealth of the `continue` trigger comes solely from small typography (`12.5px`, normal `400` weight) and bottom-right corner position—never reduced opacity or low contrast.

---

## 2. State Wireframes (`notfound` & `entry` in Light & Dark Modes)

### 2A. State 1: `notfound` (Fake 404 Screen)

Identical proportions across desktop (`1440x900`), mobile (`320x640`), Light (`#fff`/`#000`), and Dark (`#000`/`#fff`):

```text
+-------------------------------------------------------------------+
|  Page title: "404 Not Found"    Background: #000 (dark) / #fff (light)
|                                                                   |
|                                                                   |
|                                                                   |
|                               404                                 |
|                  (clamp(6rem, 28vw, 22rem), 300)                  |
|                                                                   |
|                   This page could not be found.                   |
|                                                                   |
|                                                                   |
|                                                                   |
|                                                        continue   |
+-------------------------------------------------------------------+
  (fixed bottom: max(1rem, env(safe-area-inset-bottom)),
   right: max(1rem, env(safe-area-inset-right)), 12.5px, >=24x24px box)
```

- **Elements permitted on screen**: ONLY `<main class="gate-screen">`, the `404` display numeral (`aria-hidden="false"` inside `<h1>` or `<h1>404</h1>` + `<p>`), `This page could not be found.`, and `<button type="button" class="gate-continue">continue</button>`.
- **Zero NoteBook markup**: No `<header>`, `<Breadcrumbs>`, `<PadEditor>`, `<SubpagesSidebar>`, or `<RootLanding>`.
- **Optional subtle animation**: Very gentle `404` opacity micro-flicker (`0.94`–`1.0`) under normal motion preferences; completely frozen (`animation: none;`) under `@media (prefers-reduced-motion: reduce)`.

### 2B. State 2: `entry` (Hidden Code Prompt)

Triggered when clicking `continue` (or pressing `Enter`/`Space` on focused `continue`) under `GATE_DEEPLINK=ask` (or on `/` under `GATE_DEEPLINK=pass`):

```text
+-------------------------------------------------------------------+
|  Page title: "404 Not Found"    Background: #000 (dark) / #fff (light)
|                                                                   |
|                                                                   |
|                                                                   |
|                       [__________________]  open                  |
|                       (auto-focused, mono,                        |
|                        underline only)                            |
|                                                                   |
|                          Invalid code                             |
|                     (only when invalid/reserved,                  |
|                      polite aria-live region)                     |
|                                                                   |
|                                                                   |
+-------------------------------------------------------------------+
```

- **State Transition**: `150ms ease` opacity transition (`@media (prefers-reduced-motion: reduce)` sets `transition: none`).
- **Input Control**:
  - Visually hidden `<label htmlFor="gate-code-input" class="gate-sr-only">Pad code</label>` (zero visible heading).
  - Single-line monospace `<input id="gate-code-input" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} />`.
  - Auto-focused via React `useEffect` + `ref.current?.focus()` on transition into `entry`.
  - Transparent background, `border: 0`, `border-bottom: 1px solid currentColor`, generous vertical padding (`>= 24px` touch target).
- **Open Control**:
  - Quiet lowercase `<button type="submit" class="gate-open">open</button>`, transparent background, no border/shadow, `min-width: 24px; min-height: 24px; padding: 0.375rem 0.5rem`, hover underline, clear `:focus-visible` outline.

---

## 3. Component Breakdown & Accessibility Checklist (WCAG 2.2 AA)

1. **`GatePage.tsx`**: Orchestrates `notfound` and `entry` views cleanly, manages `document.title` (`"404 Not Found"` while gated, restores `"NoteBook"` once unlocked), attaches `150ms` transition wrapper, and ensures zero pad/editor/sidebar children render while locked.
2. **`FakeNotFound.tsx`**: Pure presentational `404` + `"This page could not be found."` + bottom-right `continue` button (`padding` guarantees `>= 24x24 CSS px`).
3. **`CodeEntry.tsx`**: Form with visually-hidden `"Pad code"` `<label>`, auto-focused monospace underline input, quiet `open` submit button, `keydown` `Escape` handler returning cleanly to `notfound`, empty-submit guard (no-op), and polite `aria-live="polite"` error line (`"Invalid code"`).
4. **`gate.css`**: Scoped CSS variables & classes strictly enforcing `#000`/`#fff` themes, `clamp(6rem, 28vw, 22rem)` scaling (tested at `320x640` mobile & `200%` zoom with zero horizontal overflow), `env(safe-area-inset-*)` corner offsets, `:focus-visible` `3px` offset outlines, `24x24 CSS px` minimum hit targets, and `@media (prefers-reduced-motion: reduce)` overrides.
5. **Keyboard Walkthrough**:
   - Fresh load -> `Tab` focuses `continue` (`4.5:1+` contrast & `:focus-visible` ring) -> `Enter` transitions to `entry` -> input receives focus -> type invalid/reserved path -> `Enter` keeps focus cleanly and announces `"Invalid code"` -> type `my-pad` + `Enter` -> navigates to `/my-pad` (`replaceState`) and renders pad editor.
   - From `entry` -> `Esc` returns immediately to `notfound`.
6. **CSP Compatibility**: Zero inline `style={{...}}` props and zero inline `<script>` tags (`style-src 'self'` strictly preserved).
