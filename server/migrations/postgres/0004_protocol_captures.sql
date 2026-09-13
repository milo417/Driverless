CREATE TABLE protocol_captures (
  id TEXT PRIMARY KEY NOT NULL,
  fingerprint TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  source_origin TEXT NOT NULL,
  frame_count INTEGER NOT NULL,
  consent_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_protocol_captures_fingerprint ON protocol_captures(fingerprint, created_at);
