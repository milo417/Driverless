CREATE TABLE devices (
  fingerprint TEXT PRIMARY KEY,
  vendor_id INTEGER NOT NULL CHECK (vendor_id BETWEEN 0 AND 65535),
  product_id INTEGER NOT NULL CHECK (product_id BETWEEN 0 AND 65535),
  display_name TEXT NOT NULL,
  descriptor_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  reports_count INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  protocol TEXT NOT NULL DEFAULT '',
  tested_firmware TEXT NOT NULL DEFAULT '',
  tested_connection TEXT NOT NULL DEFAULT 'unknown',
  evidence TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_devices_last_seen ON devices(last_seen);
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL REFERENCES devices(fingerprint),
  product_name TEXT NOT NULL,
  model TEXT NOT NULL,
  connection TEXT NOT NULL,
  firmware TEXT NOT NULL,
  notes TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_reports_fingerprint_created ON reports(fingerprint, created_at);
CREATE TABLE review_events (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL REFERENCES devices(fingerprint),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  evidence TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_review_events_fingerprint_created ON review_events(fingerprint, created_at);
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at BIGINT NOT NULL);
CREATE INDEX idx_rate_limits_expiry ON rate_limits(expires_at);
