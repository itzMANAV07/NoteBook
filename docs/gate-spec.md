# Section 15 — Disguise Gate Specification

> Authoritative product & runtime specification for the NoteBook Disguise Gate (Sections 15.1–15.8), adapted to NoteBook's actual monorepo layout (`apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `e2e`).

---

## 15.1 Behavior

- The gate is a small client-side state machine: `notfound` -> `entry` -> navigate to `/{code}`.
- **State `notfound`**:
  - Displays a giant `404` with the single line: `This page could not be found.` plus the bottom-right corner control (`continue`).
  - Nothing else is rendered on screen (no header, breadcrumbs, sidebar, or pad UI).
- **State `entry`**:
  - Same background as `notfound`, displaying one centered underline text input (with a visually hidden label `Pad code` and no visible heading) and a quiet `open` control.
  - Pressing `Enter` submits the code.
  - Pressing `Esc` returns cleanly to the `notfound` view.
  - Submitting an empty input does nothing.
- **Validation & Routing**:
  - The typed code passes through `@notebook/shared`'s `PathNormalizer` (`normalizePath`) — do **not** create a duplicate validator.
  - Valid code: navigate cleanly to `/{normalized}` (via `replace` history semantics so the Back button never returns to the fake 404).
  - Invalid or reserved path (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`, illegal characters, depth/length violation): display one generic message, `Invalid code`, in a polite `aria-live` status/alert region.
- **Not Authentication / Disguise Only**:
  - The typed code IS the destination pad path, **not** a password or secret.
  - There is **no** server-side code verification, **no** passcode, and **no** secret env variable for the code.
  - Only page navigation in the browser SPA is disguised. `/api/*`, `/raw/*`, `/export/*`, `/robots.txt`, and other non-page routes remain un-gated and keep their honest HTTP status codes.
  - Document clearly in root `README.md` that the gate is purely a visual disguise, not access control security: anyone with a pad URL can still read it directly via API or export routes.

---

## 15.2 Visual Spec

- **Theme**: Follows `prefers-color-scheme`:
  - **Dark mode**: `#000000` (pure black) background, `#ffffff` (pure white) text.
  - **Light mode**: `#ffffff` (pure white) background, `#000000` (pure black) text.
  - Identical layout and typography rules in both modes; only colors swap.
- **`404` Numerals**:
  - Size: `clamp(6rem, 28vw, 22rem)`, regular or light font weight (`300`–`400`), centered horizontally and vertically inside the viewport.
  - Subtitle: `This page could not be found.` directly below.
  - Optional very subtle opacity flicker animation on `404`, strictly disabled under `@media (prefers-reduced-motion: reduce)`.
- **`continue` Control**:
  - Plain lowercase text (`continue`), `12px`–`13px` (`0.75rem`–`0.8125rem`), normal weight (`400`, not bold), transparent background, no border, no box-shadow.
  - Text color matches full foreground contrast (`#ffffff` on dark, `#000000` on light; `21:1 >= 4.5:1` WCAG 2.2 AA).
  - Positioned fixed at bottom-right using `env(safe-area-inset-bottom)` and `env(safe-area-inset-right)` offsets (`>= 1rem`).
  - `text-decoration: underline` on hover; clear visible `:focus-visible` outline (`>= 3:1` contrast) on keyboard focus.
  - Sufficient padding so interactive target size is at least `24 x 24 CSS px` (`WCAG 2.5.8`).
  - Stealth comes solely from small font size and corner placement — never lowered contrast opacity.
- **`entry` Screen**:
  - Transparent background, centered underline-only monospace `<input>`, auto-focused upon entering `entry` state, paired with a visually hidden `<label>` (`Pad code`) and quiet transparent/underline `open` submit button (`>= 24 x 24 CSS px`).
  - No visible heading.
- **State Transition & Document Metadata**:
  - `150ms` opacity fade between `notfound` and `entry` states, disabled (`0ms`) under `prefers-reduced-motion: reduce`.
  - Serving the gated document returns **HTTP `200`**, emits `X-Robots-Tag: noindex, nofollow` (plus existing strict CSP / `nosniff` / `no-referrer`), and sets page title to **`404 Not Found`** while gated (restoring `NoteBook` once unlocked or when `GATE_MODE=off`).

---

## 15.8 When the Gate Appears (Runtime Settings)

Default behavior ensures that once the page/tab/window is closed, the next fresh open starts at the fake `404` gate again and asks for the code on **any URL** (including direct pad links like `/xyz`).

- **`GATE_MODE`** (runtime string enum, default **`first-visit`**):
  - `first-visit` _(default)_: Gate shows on every fresh tab/browser open across any URL (`/` and direct links). After passing, browser stores **only** `sessionStorage.setItem('passed', '1')` and nothing else. Reloading inside the same tab stays unlocked; closing the tab/window clears `sessionStorage` so reopening shows the gate again.
  - `strict`: Stores nothing at all in Web Storage (`sessionStorage`/`localStorage`), so even a browser reload re-presents the gate.
  - `root-only`: Shows the gate only on `/` (while deep links skip the gate unless locked).
  - `off`: Disables the gate completely (app behaves identically to pre-Section 15 behavior). Instant emergency rollback = `GATE_MODE=off`.
- **`GATE_DEEPLINK`** (`ask` | `pass`, default **`ask`**):
  - `ask` _(default)_: On direct links like `/xyz`, clicking `continue` opens the `entry` code form and requires typing a code.
  - `pass`: On direct links like `/xyz`, clicking `continue` passes the gate immediately and opens `/xyz` without prompting for code entry (`/` still opens `entry` because root has no pad path).
- **`GATE_RELOCK_MINUTES`** (non-negative integer, default **`0`** = disabled):
  - When `> 0`, tracks hidden duration using the Page Visibility API (`visibilitychange`) and an injectable `Clock`. If the tab remains hidden longer than `GATE_RELOCK_MINUTES` minutes, re-locks the UI (clearing any `passed` flag if present and showing `notfound` again).

### Runtime Delivery Architecture

- All `GATE_*` settings MUST be **runtime** configuration (never baked at Vite build time), exposed through a read-only JSON endpoint `GET /api/config` implemented identically in both `apps/api` and `apps/worker`, so flipping `GATE_MODE` requires only a server restart or Cloudflare Worker variable update—not a frontend rebuild.
- Root/SPA HTML (`index.html` on `/`, `/*`) MUST be served with `Cache-Control: no-cache` in both `apps/api` and `apps/worker` so runtime/deploy changes take effect immediately, while content-hashed `/assets/*` retain long immutable caching (`max-age=31536000, immutable`).

---

## Non-Negotiable Security, Privacy & Routing Rules

1. **Zero leak while gated**: While the gate is showing (and while runtime `/api/config` is resolving), the client MUST **never** fetch `/api/pads/*` or `/api/subpages/*`, and MUST **never** mount or render `<PadEditor>`, `<Breadcrumbs>`, `<SubpagesSidebar>`, `<RootLanding>`, or any pad text in the DOM.
2. **History safety (`Back` button)**: Navigating through the gate uses `window.history.replaceState` semantics so browser Back never drops the user onto the fake `404` after opening a pad.
3. **Storage & logging minimization**: The typed code is **never** logged, sent to analytics, stored in Web Storage, or transmitted over any network request other than final path navigation. Only `sessionStorage` key `passed` (`'1'`) may be written (and only in `first-visit` / `root-only` modes; zero keys in `strict`).
4. **No DB migration / No breaking API changes**: Zero database migrations and zero breaking changes to existing `/api/pads/*`, `/api/subpages/*`, `/raw/*`, `/export/*`, `/api/health`, `/api/metrics`, or `/api/abuse-reports` endpoints.
5. **Repo adaptation notes**:
   - ADR number adapted from `ADR-009` to **`ADR-021`** because `ADR-001`–`ADR-020` already exist in `DECISIONS.md`.
   - Root `README.md` created to carry the required `disguise, not security` notice.
   - Staging vs. production rollout supports Cloudflare Worker `--mode staging` / `production` + Docker/Node `apps/api`, starting production rollout with `GATE_MODE=off` before human-approved switch to `GATE_MODE=first-visit`.
