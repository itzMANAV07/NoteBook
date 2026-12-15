CREATE TABLE IF NOT EXISTS abuse_reports (
  id BIGSERIAL PRIMARY KEY,
  pad_path TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  reporter_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_abuse_reports_pad_path ON abuse_reports (pad_path);

CREATE INDEX IF NOT EXISTS idx_abuse_reports_status_created ON abuse_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pads_updated_at_ms ON pads (updated_at_ms);
