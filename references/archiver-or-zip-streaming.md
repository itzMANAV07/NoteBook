Source URL(s): https://www.archiverjs.com/docs/archiver/ , https://www.npmjs.com/package/archiver
Retrieval date: 2026-12-15
Library / Spec version: `archiver` (`v6.x` / `v7.x`)
Verified: yes

# Streaming ZIP Archives (`archiver`) Reference

## 1. Streaming Pattern for `/export/{path}.zip`

- Use `archiver('zip', { zlib: { level: 6 } })` and pipe directly into Fastify's `reply.raw` (or `reply.send(archive)`) so large pad subtrees stream without buffering the whole archive in memory.
- Attach `archive.on('error', ...)` and `archive.on('warning', ...)` handlers before appending entries; call `await archive.finalize()` after all rows are appended.
- Set response headers:
  - `Content-Type: application/zip`
  - `Content-Disposition: attachment; filename="<safe-slug>.zip"`
  - `X-Content-Type-Options: nosniff`
  - `X-Robots-Tag: noindex, nofollow`

## 2. Entry Name Safety

- Do **not** rely solely on `archiver`'s internal `sanitizePath` helper (`archiver-utils`).
- Always compute each entry name explicitly from the already-normalized DB `path` using a dedicated pure entry-name sanitizer (see `references/zip-slip.md`), rejecting any `..`, backslashes, drive letters, null bytes, or leading `/` before passing `{ name: safeEntryName }` to `archive.append(body, { name })`.
- Append `.txt` cleanly to pad entries (e.g., `project/todo.txt`) and prevent colliding directory/file names or zip-bomb amplification by capping exported row count / total uncompressed bytes if needed.
