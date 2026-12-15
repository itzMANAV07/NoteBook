CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pads (
  path TEXT PRIMARY KEY,
  parent_path TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at_ms BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pads_parent_path ON pads (parent_path);

CREATE INDEX IF NOT EXISTS idx_pads_path_pattern ON pads (path text_pattern_ops);
