Source URL(s): https://www.w3.org/TR/WCAG22/ and https://www.w3.org/WAI/WCAG22/quickref/
Retrieval date: 2026-12-15
Library / Spec version: W3C WCAG 2.2 (Level A & Level AA)
Verified: yes

# WCAG 2.2 Level AA Checklist for NoteBook

WCAG 2.2 is cumulative with 2.0 and 2.1. Automated `axe-core` catches ~30–50% of issues; manual keyboard and zoom walkthroughs are required for Gate G3.

## 1. New Mandatory WCAG 2.2 AA Criteria

- **SC 2.4.11 Focus Not Obscured (Minimum) (AA)**: When any interactive element (editor, breadcrumb, sidebar link, toggle button, conflict action) receives keyboard focus, it must not be entirely hidden by sticky headers, toolbars, or banners.
- **SC 2.5.8 Target Size (Minimum) (AA)**: Interactive controls (sidebar toggle, copy link, export button, conflict banner buttons, theme toggle) must be at least `24 x 24 CSS px` or maintain at least 24 px diameter spacing clearance (inline prose links excepted).

## 2. Core Contrast, Focus, and Keyboard Criteria (AA)

- **SC 1.4.3 Contrast (Minimum) (AA)**: Text contrast >= `4.5:1` (normal text) and >= `3:1` (large text >=18pt / 14pt bold) in both light and dark modes.
- **SC 1.4.11 Non-text Contrast (AA)**: UI component borders, icons, and focus indicators meet >= `3:1` contrast against adjacent backgrounds.
- **SC 2.4.7 Focus Visible (AA)**: Visible `:focus-visible` ring on all focusable elements.
- **SC 2.4.1 Bypass Blocks (A)**: Skip-to-editor link (`Skip to pad editor`) as the first focusable element.
- **SC 1.4.4 / 1.4.10 Reflow & Zoom (AA)**: Usable at `200%` zoom and `320px` CSS width without horizontal overflow or clipped controls.
- **SC 1.4.1 Use of Color (A)**: Save status (`Saved`, `Saving`, `Conflict`, `Offline`) must include explicit text/icon indicators, never color alone.
- **SC 4.1.2 / 4.1.3 Name, Role, Value & Status Messages (AA)**:
  - Editor has explicit accessible name (`aria-label` / `aria-labelledby`).
  - Save/sync state updates announced politely via `aria-live="polite"` (or `role="status"`).
- **Reduced Motion**: Respect `@media (prefers-reduced-motion: reduce)` for all transitions/animations.
