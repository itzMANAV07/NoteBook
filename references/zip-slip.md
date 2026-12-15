Source URL(s): https://security.snyk.io/research/zip-slip-vulnerability , https://owasp.org/www-community/attacks/Path_Traversal
Retrieval date: 2026-12-15
Library / Spec version: Snyk Zip Slip Advisory / OWASP Path Traversal Guidance
Verified: yes

# Zip Slip & Safe Archive Entry Names Reference

## 1. Threat Overview (OWASP A01)

- Zip Slip is a path traversal vulnerability where archive entry names contain `../`, `..\`, drive letters (`C:\`), or absolute paths (`/etc/passwd`), causing extractors to write files outside the intended destination directory.
- Even though NoteBook **generates** ZIP archives from database rows rather than extracting untrusted ZIPs, maliciously crafted or legacy paths must never produce unsafe entry names in `/export/{path}.zip` or HTTP `Content-Disposition` filenames.

## 2. Defense-in-Depth Rules for NoteBook

1. **Allowlist-validated source paths**: Database `path` keys only contain `[a-z0-9\-_/]` with no `..` segments, no leading/trailing `/`, max depth `10`, and max length `255`.
2. **Explicit entry-name sanitizer (`toSafeZipEntryName`)**:
   - Reject null bytes (`\0`), backslashes (`\`), drive colons (`:`), leading `/`, empty segments, `.` and `..` segments.
   - Verify canonical relative resolution (`path.posix.normalize`) never starts with `..` or `/` and contains only safe characters (`[a-z0-9\-_/.]`).
   - Throw a typed error if any entry fails validation rather than silently rewriting unsafe traversal sequences.
3. **Safe `Content-Disposition` filename**: Derive the download filename strictly from the normalized leaf slug (`^[a-z0-9\-_]+\.zip$`), never raw `request.url` or unvalidated params.
4. **Gate G2 requirement**: Dedicated unit tests in `ExportService` must test adversarial inputs (`../`, `..\`, `%2e%2e`, `/abs`, `C:\`, null bytes, paths containing `_`) to verify rejection and safe entry naming.
