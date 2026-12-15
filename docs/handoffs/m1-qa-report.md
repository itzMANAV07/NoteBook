# Milestone M1 QA Report

- **Role**: 4. QA
- **Milestone**: M1 — Router and editor shell
- **Date**: 2026-12-15
- **Target URL**: `http://127.0.0.1:4173` (production Vite preview build)
- **Exit Gate Status**: Core M1 checks & browser flows pass (`G0`, `G1`, `G5` bundle budget); automated Playwright + `@axe-core/playwright` (`G3`/`G4`) and `Semgrep`/`Trivy` (`G2`/`G6`) arrive in their target milestones (`M3`–`M6`).

---

## 1. Automated Gate Evidence

- **G0 Static (`pnpm --offline format:check`, `pnpm --offline lint`, `pnpm --offline -r typecheck`)**: **PASS** (0 Prettier diffs, 0 ESLint errors/warnings including `eslint-plugin-security` & `eslint-plugin-jsx-a11y`, 0 TypeScript errors under strict flags).
- **G1 Tests & Coverage (`pnpm --offline -r test:coverage`)**: **PASS**
  - `@notebook/shared`: `17/17` tests passed (`98.07%` statements/lines, `95.83%` branches, `100%` functions; `path-normalizer.ts`: `97.56%` >= `90%` threshold; `pad-schemas.ts`: `100%`).
  - `@notebook/web`: `5/5` tests passed (`95.41%` lines, `95.61%` statements, `93.22%` branches, `97.5%` functions; all UI components `100%`).
- **G5 Bundle Size (`pnpm --offline check:bundle`)**: **PASS** (`94,320 B` gzipped JS vs `122,880 B` / `120 KiB` limit).

---

## 2. Exploratory Browser Walkthrough Findings (`http://127.0.0.1:4173`)

1. **Root Landing (`/`)**: Rendered cleanly; submitting `Team//Sprint_1/` normalized URL to `/team/sprint_1`.
2. **Direct URL Canonicalization (`/My_Team//Backend-Notes/`)**: Immediately redirected to `/my_team/backend-notes` with breadcrumbs `NoteBook / my_team / backend-notes` and `Empty pad` live status.
3. **Editor & XSS Safety**: Typing `Hello NoteBook <script>alert(1)</script>` updated status to `Local shell` and rendered literally as plain text inside `<textarea aria-label="Pad editor for my_team/backend-notes">` with zero script execution.
4. **Collapsible Sidebar & Subpage Creation**: `Subpages` button toggled `aria-expanded` (`true` <-> `false`) and panel visibility; entering `todo` navigated to `/my_team/backend-notes/todo` and updated breadcrumbs and M4 export preview paths.
5. **Themes (Light & Dark)**: Cycling `Theme: Auto` -> `Theme: Light` -> `Theme: Dark` rendered clean contrast in both modes.
6. **Keyboard Skip Link & `640px` Responsive Viewport**: `Tab` revealed visible `Skip to pad editor` link top-left; `Enter` moved focus directly into `#pad-editor`. At `640x720`, header wrapped cleanly and sidebar stacked below with zero horizontal overflow or clipped controls.
7. **Reserved/Invalid Path (`/api/pads`)**: Displayed `Invalid pad path` (`Path prefix "api" is reserved and cannot be used as a pad.`), no editor rendered, and `Go to home` returned to `/`.

### Findings Filed & Resolved

- **Finding 1 (Fixed)**: Initial load logged `404 Not Found` for `GET /favicon.ico`. **Resolution**: Developer added an inline SVG `<link rel="icon">` data URI to `apps/web/index.html` (permitted under M5 CSP `img-src 'self' data:`) so browsers do not issue a missing `/favicon.ico` request.
- **Finding 2 (Deferred / Noted)**: Theme toggle currently resets to `Theme: Auto` on full browser reload (`localStorage` persistence optional in M3 if desired).
