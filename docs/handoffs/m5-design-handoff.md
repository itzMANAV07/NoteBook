# Milestone M5 Design Handoff — Security Hardening & Abuse Controls

- **Role**: 1. Designer
- **Milestone**: M5 — Hardening (Day 7)
- **Date**: 2026-12-15
- **Gate Target**: Exit gate before Architecture (`m5-architecture-handoff.md`)

---

## 1. UX Flows for Abuse Reporting & Rate-Limit Feedback

1. **In-Sidebar Abuse Reporting (`SubpagesSidebar`)**:
   - Located below `Exports` inside a collapsible disclosure (`<details>` or button-toggled inline panel titled `Report abuse`) so regular note-taking flows stay uncluttered and initial JS stays well under `120 KB` gzipped (`G5`).
   - Form fields:
     - `Reason` (`<select>` with semantic `<label>`): `Illegal content`, `Malware or phishing`, `Harassment or doxxing`, `Copyright infringement`, `Spam`, `Other`.
     - `Details (optional)` (`<textarea>` max `1000` chars, clearly labelled).
     - `Submit report` primary/secondary button (`min-height: 2.25rem`).
   - On submission (`POST /api/abuse-reports`):
     - Displays polite status confirmation (`role="status"`): `Abuse report received (ref #<id>). Thank you.`
     - On validation/rate-limit error (`400`/`429`): displays non-destructive alert (`role="alert"`) preserving input and stating retry window.
   - Footer/helper line notes operator abuse contact (`ABUSE_CONTACT_EMAIL` or `/robots.txt` no-indexing notice).

2. **Rate-Limit (`429`) UX in Editor (`StatusBanner` + `PollingSync`)**:
   - When `POST /api/pads/*` receives `429 Too Many Requests` (`client_error` or transient retry with `Retry-After` guidance):
     - Local draft in editor is **never** cleared or overwritten.
     - `StatusBanner` displays clear, actionable error/backoff message (`Rate limit reached — please wait a moment and retry.`) with working `Retry now` button.

3. **Zero Inline Styles & Strict CSP Readiness**:
   - Eliminate remaining React `style={{ marginTop: ... }}` props in `RootLanding.tsx` and `SubpagesSidebar.tsx` in favor of CSS token classes (`.landing-note`, `.sidebar-note`) so strict `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'` passes across browsers with zero `unsafe-inline`.

---

## 2. WCAG 2.2 AA Verification Requirements

- Report reason `<select>`, details `<textarea>`, and `Submit report` button have explicit `<label htmlFor=...>` bindings, `min-height: 2.25rem`, visible `:focus-visible` outlines, and `>= 4.5:1` contrast in Light & Dark modes.
- Confirmation and error states use polite `role="status"` / assertive `role="alert"` without stealing keyboard focus from the main editor.
