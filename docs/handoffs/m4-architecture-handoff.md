# Milestone M4 Architecture Handoff — Subpages, Raw Text & Streaming ZIP Export

- **Role**: 2. Architect
- **Milestone**: M4 — Subpages, ZIP, raw (Day 6)
- **Date**: 2026-12-15
- **ADR References**: `ADR-003` (PostgreSQL indexes & `LIKE` escaping), `ADR-004` (lowercase normalization), `ADR-005` (URL obscurity), `ADR-015` (raw/export suffix validation & ZIP entry naming)
- **Reference Docs**: [archiver-or-zip-streaming.md](../../references/archiver-or-zip-streaming.md), [zip-slip.md](../../references/zip-slip.md), [postgres-indexing.md](../../references/postgres-indexing.md), [http-security-headers.md](../../references/http-security-headers.md)

---

## 1. Shared Contracts & Validation (`packages/shared`)

1. Extend [pad-schemas.ts](../../packages/shared/src/pad-schemas.ts):
   - Add `SubpagesResultSchema = z.strictObject({ subpages: z.array(NormalizedPathSchema) })` and `export type SubpagesResult = z.infer<typeof SubpagesResultSchema>`.
2. Keep `PadReader` minimal & ISP-compliant in [contracts.ts](../../packages/shared/src/contracts.ts) (already declares `getPad`, `listSubpages`, `listSubtree`, plus exported `PadSubtreeEntry` interface reused cleanly).

---

## 2. Backend SOLID Design (`apps/api`)

### 2.1 `PadService` Additions ([pad-service.ts](../../apps/api/src/services/pad-service.ts))

- `listSubpages(rawParentPath: string): Promise<Result<SubpagesResult, PadServiceError>>`
  - Normalizes `rawParentPath` via `normalizePath`. Invalid/empty/reserved paths return `400` (`PadServiceError`), ensuring root `""` never lists top-level pads (`ADR-005`).
  - Queries `this.repo.listSubpages(normalized.value.path)` (`WHERE parent_path = $1 ORDER BY path ASC`, backed by `idx_pads_parent_path`).

### 2.2 Dedicated `ExportService` (`apps/api/src/services/export-service.ts`) — SRP + ISP + DIP

Depends strictly on `PadReader` (never `PadWriter`, never PostgreSQL directly):

- `parseRawPath(wildcard: string): Result<NormalizedPadPath, PadServiceError>` — requires `.txt` suffix, strips `.txt`, runs `normalizePath`.
- `parseExportPath(wildcard: string): Result<NormalizedPadPath, PadServiceError>` — requires `.zip` suffix, strips `.zip`, runs `normalizePath`.
- `getRawPad(rawWildcard: string): Promise<Result<RawPadPayload, PadServiceError>>`
  - Returns `{ path, leafSlug, body }` (`body = ''` if unprovisioned, preserving lazy-pad semantics).
- `toSafeZipEntryName(entryPath: string, rootPath: string): string`
  - Verifies `entryPath === rootPath || entryPath.startsWith(\`\${rootPath}/\`)`.
  - Strips ancestor directory (`rootParentPrefix`) so entries are rooted cleanly at `{leafSlug}.txt` and `{leafSlug}/{descendant}.txt`.
  - Enforces [zip-slip.md](../../references/zip-slip.md) rules (no `\0`, `\`, `:`, leading `/`, `.` or `..` segments; canonical `posix.normalize` equals input and matches `^[a-z0-9\-_/]+\.txt$`); throws typed `ZipEntryUnsafeError` on violation.
- `toSafeDownloadFilename(leafSlug: string, extension: 'txt' | 'zip'): string`
  - Enforces strict `^[a-z0-9\-_]+\.(txt|zip)$` allowlist before populating `Content-Disposition`.
- `createZipExport(rawWildcard: string, options?: ExportLimits): Promise<Result<ZipStreamPayload, ExportServiceError>>`
  - Queries `this.reader.listSubtree(normalized.path)` (`WHERE path = $1 OR path LIKE $2 ESCAPE '\'`, using `escapeLikePrefix` + `idx_pads_path_pattern`).
  - Validates count (`<= 10_000`) and uncompressed UTF-8 total bytes (`<= 52,428,800` / 50 MiB), failing cleanly with `413` before creating archive stream.
  - Builds safe entry list upfront using `toSafeZipEntryName` and returns `{ filename, entries, stream }` where streaming is powered by audited `archiver@8.0.0` (`zlib: { level: 6 }`) piped cleanly to Fastify `reply.send(stream)`. (Exact `archiver@8.0.0` export shape — factory vs `ZipArchive` — is verified directly from installed package types before coding.)

### 2.3 Routes (`apps/api/src/routes/pad-routes.ts` & `export-routes.ts`)

1. **`GET /api/subpages/*`** (in `pad-routes.ts`):
   - Validates path via `PadService.listSubpages`, returns `200 { subpages }` or structured `400`.
2. **`GET /raw/*`** (in `export-routes.ts`):
   - Headers:
     - `Content-Type: text/plain; charset=utf-8`
     - `Content-Disposition: inline; filename="<leaf>.txt"`
     - `Content-Security-Policy: default-src 'none'; sandbox`
     - `X-Content-Type-Options: nosniff` & `X-Robots-Tag: noindex, nofollow` & `Referrer-Policy: no-referrer` (from global `onSend` hook)
3. **`GET /export/*`** (in `export-routes.ts`):
   - Headers:
     - `Content-Type: application/zip`
     - `Content-Disposition: attachment; filename="<leaf>.zip"`
     - `X-Content-Type-Options: nosniff` & `X-Robots-Tag: noindex, nofollow` & `Referrer-Policy: no-referrer`
   - Calls `reply.send(archive)` with stream error handler and safe `finalize()`.

---

## 3. Frontend Integration (`apps/web`)

1. Add `getSubpages(path: string, signal?: AbortSignal): Promise<readonly string[]>` to `FetchPadSyncTransport` (validating with `SubpagesResultSchema`).
2. Upgrade [SubpagesSidebar.tsx](../../apps/web/src/components/SubpagesSidebar.tsx):
   - Fetches `/api/subpages/${currentPath}` when `currentPath` changes, on `visibilitychange` (tab becomes visible), and when user clicks `Refresh`.
   - Renders direct child links (`<a href="/{childPath}">` showing leaf name cleanly as plain text) + accessible `Raw text (.txt)` & `Download ZIP` links.
   - Displays `No subpages yet.`, `Loading subpages…`, or polite retry status cleanly.

---

## 4. Verification Plan (Tests-First & Gates G0–G5)

1. **`packages/shared`**: Unit tests for `SubpagesResultSchema`.
2. **`apps/api`**:
   - Unit tests for `ExportService` (strict `.txt`/`.zip` extension rejection, empty pad -> empty text/valid empty ZIP, ancestor prefix stripping, non-colliding `project.txt` + `project/todo.txt`, Zip-Slip traversal injections `../`, `..\`, `C:\`, `/abs`, `%2e%2e`, null bytes, entry count & uncompressed size limits).
   - Route tests (`app.inject()`) for `/api/subpages/*`, `/raw/*.txt` (strict headers including `CSP sandbox`, `nosniff`, `text/plain; charset=utf-8`), and `/export/*.zip` (headers + unzipping actual ZIP stream with dev-only `fflate@0.8.3` to assert exact entries & UTF-8 bodies).
   - Dedicated `LIKE` wildcard escaping tests with `_` (`my_app` vs `myXapp`, `team_1/sub_a` vs `teamX1/subXa`) in BOTH `PostgresPadRepository` unit SQL mock tests AND `postgres-pad-repository.integration.test.ts` (real PostgreSQL CI).
3. **`apps/web`**: Component/integration tests for `SubpagesSidebar` (loading, populated list navigation, empty, error/refresh, raw & ZIP links) keeping coverage `>= 80%` and JS bundle `<= 122,880 B` gzipped.
4. **`e2e/` (`@notebook/e2e`)**: Playwright flows for sidebar subpage discovery across reload/navigation, `/raw/{path}.txt` plain-text content, and real `/export/{path}.zip` file download + unzipping with `fflate` + WCAG 2.2 AA `@axe-core/playwright` check on sidebar with subpages + exports.
