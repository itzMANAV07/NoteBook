Source URL(s): https://www.postgresql.org/docs/current/indexes-opclass.html , https://www.postgresql.org/docs/current/functions-matching.html , https://www.postgresql.org/docs/current/sql-insert.html
Retrieval date: 2026-12-15
Library / Spec version: PostgreSQL 17
Verified: yes

# PostgreSQL Indexing, LIKE Escaping, and Upserts

## 1. Why `text_pattern_ops` Is Required (ADR-003)

- Default PostgreSQL B-tree indexes use locale/collation-aware ordering (`en_US.UTF-8`, etc.). Unless the database uses the `C` locale, a standard B-tree index **cannot** accelerate `LIKE 'prefix%'` or `starts_with()` prefix queries.
- Creating an index with `text_pattern_ops` enables index scans / index-only scans for character-by-character prefix queries:
  ```sql
  CREATE INDEX idx_pads_path_pattern ON pads (path text_pattern_ops);
  ```
- NoteBook `pads` table uses three indexes (ADR-003):
  1. Primary key on `path` (`TEXT PRIMARY KEY`) — exact lookup & uniqueness.
  2. Index on `parent_path` (`CREATE INDEX idx_pads_parent_path ON pads (parent_path)`) — direct subpage listing in sidebar.
  3. Pattern index on `path` (`text_pattern_ops`) — recursive subtree queries for `/export/{path}.zip`.

## 2. Escaping `LIKE` Wildcards (or Using `starts_with()`)

- In PostgreSQL `LIKE`, `%` matches zero or more characters and `_` matches **any single character**.
- Because `_` is a legal character in NoteBook pad paths (e.g., `my_project/notes`), unescaped `LIKE 'my_project/%'` would falsely match `myXproject/notes`!
- **Safe option A (`starts_with`)**: `WHERE path = $1 OR starts_with(path, $2)` (where `$2` is `normalizedPath + '/'`). Both `starts_with()` and anchored literal `LIKE` can leverage `text_pattern_ops`.
- **Safe option B (explicit escape)**: Escape `\`, `%`, and `_` in the prefix before appending `%`, and specify `ESCAPE '\'` explicitly:
  ```sql
  WHERE path = $1 OR path LIKE $2 ESCAPE '\'
  ```
  (Note: with `standard_conforming_strings = on`, use parameterized values rather than inline SQL string concatenation; parameter binding passes the escaped string directly to PostgreSQL without SQL-literal double-escaping pitfalls.)

## 3. Optimistic Concurrency Upsert (`ON CONFLICT DO UPDATE`)

- Parameterized `INSERT ... ON CONFLICT (path) DO UPDATE ...` supports atomic lazy creation and conditional version checks:
  - When `baseVersion === 0`: insert new row with `version = 1`; if row already exists (`ON CONFLICT`), reject/return 409 unless empty/compatible per `PadService` rules.
  - When `baseVersion > 0`: `UPDATE pads SET body = $2, version = version + 1, updated_at = NOW() WHERE path = $1 AND version = $3 RETURNING ...` — 0 rows affected triggers a read and `409 Conflict` response.
  - Saving empty content (`body === ''`) deletes the row (`DELETE FROM pads WHERE path = $1 AND version = $2`) rather than storing empty strings.
