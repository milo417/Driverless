CREATE TABLE compatibility_sources (
  id TEXT PRIMARY KEY,
  commit_hash TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  imported_at TEXT NOT NULL
);
CREATE TABLE compatibility_devices (
  source_id TEXT NOT NULL REFERENCES compatibility_sources(id),
  record_id TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  protocol TEXT NOT NULL,
  upstream_status TEXT NOT NULL,
  record_json TEXT NOT NULL,
  PRIMARY KEY (source_id, record_id)
);
CREATE INDEX idx_compatibility_brand_model ON compatibility_devices(brand, model);
CREATE INDEX idx_compatibility_protocol ON compatibility_devices(protocol);
CREATE TABLE compatibility_identifiers (
  source_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  identifier_index INTEGER NOT NULL,
  vendor_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  PRIMARY KEY (source_id, record_id, identifier_index),
  FOREIGN KEY (source_id, record_id) REFERENCES compatibility_devices(source_id, record_id) ON DELETE CASCADE
);
CREATE INDEX idx_compatibility_usb ON compatibility_identifiers(vendor_id, product_id);
