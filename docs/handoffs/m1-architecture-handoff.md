# Milestone M1 Architecture Handoff

- **Role**: 2. Architect
- **Milestone**: M1 — Router and editor shell
- **Date**: 2026-12-15
- **Exit Gate**: Plan reviewed; ADRs written (`ADR-009`, `ADR-010`).

---

## 1. Package Boundaries & SOLID Structure

```text
packages/shared/
├── package.json
├── tsconfig.json             # Extends ../../tsconfig.base.json
├── vitest.config.ts          # 90%+ coverage enforced on path-normalizer
└── src/
    ├── index.ts              # Named exports only
    ├── result.ts             # Typed Result<T, E> helper
    ├── path-normalizer.ts    # Pure PathNormalizer + RESERVED_PREFIXES
    ├── pad-schemas.ts        # Zod v4 schemas (PadPath, GetPadQuery, SavePadBody, ConflictBody)
    └── contracts.ts          # SOLID interfaces (PadReader, PadWriter, PadRepository, Clock, RateLimitStore, SyncStrategy)

apps/web/
├── package.json
├── tsconfig.json             # Extends ../../tsconfig.base.json
├── vite.config.ts            # Vite 8 + React 19 + Vitest jsdom config
├── index.html                # <meta name="robots" content="noindex, nofollow" />
└── src/
    ├── main.tsx              # Composition root mounting <App />
    ├── App.tsx               # Catch-all URL router + canonicalization + layout shell
    ├── styles/tokens.css     # Light/dark tokens, WCAG 2.2 AA focus & reduced-motion
    ├── sync/local-shell.ts   # M1 stub implementing SyncStrategy (replaced by PollingSync in M3)
    └── components/           # AppShell, Breadcrumbs, Sidebar, PadEditor, StatusBadge, RootLanding, InvalidPathView
```

---

## 2. `PathNormalizer` Specification (`packages/shared`)

1. **Signature**:
   - `normalizePath(rawInput: string): Result<NormalizedPadPath, PathNormalizationError>`
   - `classifyRoute(pathname: string): RouteTarget` (`{ kind: 'root' } | { kind: 'pad'; pad: NormalizedPadPath; needsCanonicalRedirect: boolean } | { kind: 'invalid'; error: PathNormalizationError }`)
2. **Normalization Pipeline** (pure, deterministic):
   1. Safely `decodeURIComponent(rawInput)`; on `URIError`, return `INVALID_ENCODING`.
   2. Trim ASCII whitespace? No — spaces are illegal characters (`INVALID_CHARACTERS`), never silently trimmed; only `/` is trimmed/collapsed. Wait: strip leading/trailing `/` and collapse consecutive `/` (`//+` -> `/`).
   3. Lowercase ASCII characters (`toLowerCase()`).
   4. If empty string `""`: return `EMPTY_PATH` (`classifyRoute` handles `/` as `{ kind: 'root' }`).
   5. Check `normalized.length > 255`: return `PATH_TOO_LONG`.
   6. Split on `'/'` into `segments`.
   7. Check `RESERVED_PREFIXES` (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) against `segments[0]`: if matched, return `RESERVED_PREFIX`.
   8. Check `segments.length > 10`: return `MAX_DEPTH_EXCEEDED`.
   9. Validate every segment against `/^[a-z0-9_-]+$/`: if any segment fails (including `.`, `..`, spaces, `%`, `\`, unicode, punctuation, empty), return `INVALID_CHARACTERS`.
   10. Derive `parentPath = segments.length > 1 ? segments.slice(0, -1).join('/') : ''`, `slug = segments[segments.length - 1]`, and `breadcrumbs` (`{ label, path }[]`).

---

## 3. Shared Zod v4 Contracts & SOLID Interfaces (`packages/shared`)

- **Zod v4 schemas** (using `z.strictObject` and unified `{ error }` API verified for `zod@4.6.7`):
  - `NormalizedPathSchema`: string matching `PathNormalizer` invariants (`1..255` chars, valid segments, non-reserved).
  - `GetPadQuerySchema`: `z.strictObject({ lastUpdate: z.coerce.number().int().nonnegative().optional() })` (used in M2+).
  - `SavePadBodySchema`: `z.strictObject({ body: z.string().max(524288), baseVersion: z.number().int().nonnegative() })` (used in M2+).
  - `PadStateResponseSchema`, `PadConflictResponseSchema`, `SubpagesResponseSchema`.
- **SOLID Interfaces** (`contracts.ts`):
  - `PadReader`: `{ getPad(path: string, lastUpdate?: number): Promise<PadReadResult>; listSubpages(parentPath: string): Promise<string[]> }`
  - `PadWriter`: `{ savePad(path: string, body: string, baseVersion: number): Promise<PadSaveResult> }`
  - `PadRepository extends PadReader, PadWriter` (adds `exportSubtree(path: string)` in M4 / `pruneExpired` in M5).
  - `Clock`: `{ nowMs(): number; nowDate(): Date }`
  - `RateLimitStore`: `{ consume(key: string, limit: number, windowMs: number): Promise<RateLimitDecision> }`
  - `SyncStrategy`: `{ start(path: string, onEvent: (event: SyncEvent) => void): void; notifyLocalChange(body: string): void; flush(): Promise<void>; stop(): void }` (M1 uses a no-op/local shell implementation; M3 injects `PollingSync`; M7 injects `YjsSync`).

---

## 4. M1 Threat Model & Security Checks

- **OWASP A01 (Broken Access Control)**: Reserved prefixes (`api`, `ws`, `raw`, `export`, `assets`, `robots.txt`, `favicon.ico`) rejected in `PathNormalizer` so client catch-all routing never masks API/export endpoints or renders a pad on reserved paths.
- **OWASP A03 (Injection / XSS)**: Breadcrumbs, invalid-path messages, and editor content use standard React text interpolation and controlled `<textarea value={...}>` — zero `dangerouslySetInnerHTML`, zero HTML parsing of paths or pad bodies.
- **OWASP A05 (Anti-Indexing)**: `apps/web/index.html` includes `<meta name="robots" content="noindex, nofollow" />` and `<meta name="referrer" content="no-referrer" />`.
- **Gate G5 Budget**: Using plain `<textarea>` in M1 keeps initial gzipped JS bundle minimal (`<< 120 KB`, typically ~60–70 KB with React 19).

---

## 5. M1 Implementation Plan (Developer + QA Steps)

1. **Workspace setup**: Add `packages/shared/package.json` + `tsconfig.json` + `vitest.config.ts`, and `apps/web/package.json` + `tsconfig.json` + `vite.config.ts`. Audit-checked packages installed cleanly via `pnpm install`.
2. **Tests-first (`packages/shared`)**:
   - Write comprehensive unit tests in `packages/shared/src/__tests__/path-normalizer.test.ts` and `pad-schemas.test.ts` covering case folding, leading/trailing/repeated slashes, illegal characters (`..`, `.`, spaces, `\`, unicode, invalid `%` encoding), depth boundary (`10` passes, `11` fails), length boundary (`255` passes, `256` fails), reserved prefixes (both exact and nested like `/api/pads` and `/robots.txt`), and `parentPath`/breadcrumbs derivation.
   - Implement `result.ts`, `path-normalizer.ts`, `pad-schemas.ts`, `contracts.ts`, `index.ts` until unit tests + `>= 90%` coverage pass.
3. **Frontend shell (`apps/web`)**:
   - Write component + accessibility unit tests (`@testing-library/react`) for `RootLanding`, `InvalidPathView`, `Breadcrumbs`, `SidebarToggle` + `SubpagesSidebar`, `PadEditor` (`aria-label`), `SaveStatusBadge` (`role="status"`), and URL canonicalization.
   - Implement `tokens.css`, `App.tsx`, and components; verify `vite build` gzipped JS size (`<= 120 KB`).
4. **QA Pass (M1)**:
   - Run `pnpm gates:fast`, `pnpm build`, bundle size check (`<= 120 KB` gzipped), and live browser preview/inspection of `apps/web` (`localhost` only) covering light/dark mode, keyboard navigation, and 200% zoom; record evidence in `docs/handoffs/m1-qa-report.md`.
