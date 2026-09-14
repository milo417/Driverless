CREATE TABLE feature_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  fingerprint TEXT NOT NULL REFERENCES devices(fingerprint),
  protocol TEXT NOT NULL,
  adapter_version TEXT NOT NULL,
  feature TEXT NOT NULL,
  outcome TEXT NOT NULL,
  kind TEXT NOT NULL,
  connection TEXT NOT NULL,
  firmware TEXT NOT NULL,
  source_url TEXT,
  notes TEXT NOT NULL,
  tested_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  CONSTRAINT feature_evidence_outcome CHECK (outcome IN ('pass','fail','inconclusive')),
  CONSTRAINT feature_evidence_kind CHECK (kind IN ('source-only','offline-fixture','hardware-observation','hardware-capture')),
  CONSTRAINT feature_evidence_connection CHECK (connection IN ('wired','receiver','bluetooth'))
);
CREATE INDEX idx_feature_evidence_fingerprint ON feature_evidence(fingerprint, created_at);
