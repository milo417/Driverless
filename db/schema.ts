import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index, check, primaryKey, foreignKey } from "drizzle-orm/sqlite-core";

export const devices=sqliteTable("devices",{
  fingerprint:text("fingerprint").primaryKey(), vendorId:integer("vendor_id").notNull(), productId:integer("product_id").notNull(),
  displayName:text("display_name").notNull(), descriptorJson:text("descriptor_json").notNull(), status:text("status").notNull().default("new"),
  reportsCount:integer("reports_count").notNull().default(0), firstSeen:text("first_seen").notNull(), lastSeen:text("last_seen").notNull(),
  protocol:text("protocol").notNull().default(""), testedFirmware:text("tested_firmware").notNull().default(""), testedConnection:text("tested_connection").notNull().default("unknown"),
  evidence:text("evidence").notNull().default(""), version:integer("version").notNull().default(0),
},t=>[
  index("idx_devices_last_seen").on(t.lastSeen),
  check("devices_vendor_id_range",sql`${t.vendorId} BETWEEN 0 AND 65535`),
  check("devices_product_id_range",sql`${t.productId} BETWEEN 0 AND 65535`),
]);
export const reports=sqliteTable("reports",{
  id:text("id").primaryKey(), fingerprint:text("fingerprint").notNull().references(()=>devices.fingerprint),
  productName:text("product_name").notNull(), model:text("model").notNull(), connection:text("connection").notNull(),
  firmware:text("firmware").notNull(), notes:text("notes").notNull(), consentVersion:text("consent_version").notNull(), createdAt:text("created_at").notNull(),
},t=>[index("idx_reports_fingerprint_created").on(t.fingerprint,t.createdAt)]);
export const reviewEvents=sqliteTable("review_events",{
  id:text("id").primaryKey(), fingerprint:text("fingerprint").notNull().references(()=>devices.fingerprint),
  fromStatus:text("from_status").notNull(), toStatus:text("to_status").notNull(), evidence:text("evidence").notNull(), createdAt:text("created_at").notNull(),
},t=>[index("idx_review_events_fingerprint_created").on(t.fingerprint,t.createdAt)]);
export const rateLimits=sqliteTable("rate_limits",{
  key:text("key").primaryKey(), count:integer("count").notNull(), expiresAt:integer("expires_at").notNull(),
},t=>[index("idx_rate_limits_expiry").on(t.expiresAt)]);
export const protocolCaptures=sqliteTable("protocol_captures",{
  id:text("id").primaryKey(),fingerprint:text("fingerprint").notNull(),contentHash:text("content_hash").notNull(),
  payloadJson:text("payload_json").notNull(),sourceOrigin:text("source_origin").notNull(),frameCount:integer("frame_count").notNull(),
  consentVersion:text("consent_version").notNull(),createdAt:text("created_at").notNull(),
},t=>[index("idx_protocol_captures_fingerprint").on(t.fingerprint,t.createdAt)]);
export const featureEvidence=sqliteTable("feature_evidence",{
  id:text("id").primaryKey(),fingerprint:text("fingerprint").notNull().references(()=>devices.fingerprint),
  protocol:text("protocol").notNull(),adapterVersion:text("adapter_version").notNull(),feature:text("feature").notNull(),
  outcome:text("outcome").notNull(),kind:text("kind").notNull(),connection:text("connection").notNull(),
  firmware:text("firmware").notNull(),sourceUrl:text("source_url"),notes:text("notes").notNull(),
  testedAt:text("tested_at").notNull(),createdAt:text("created_at").notNull(),contentHash:text("content_hash").notNull(),
},t=>[
  index("idx_feature_evidence_fingerprint").on(t.fingerprint,t.createdAt),
  check("feature_evidence_outcome",sql`${t.outcome} IN ('pass','fail','inconclusive')`),
  check("feature_evidence_kind",sql`${t.kind} IN ('source-only','offline-fixture','hardware-observation','hardware-capture')`),
  check("feature_evidence_connection",sql`${t.connection} IN ('wired','receiver','bluetooth')`),
]);
export const compatibilitySources=sqliteTable("compatibility_sources",{
  id:text("id").primaryKey(),commitHash:text("commit_hash").notNull(),contentHash:text("content_hash").notNull(),
  metadataJson:text("metadata_json").notNull(),importedAt:text("imported_at").notNull(),
});
export const compatibilityDevices=sqliteTable("compatibility_devices",{
  sourceId:text("source_id").notNull().references(()=>compatibilitySources.id),recordId:text("record_id").notNull(),
  brand:text("brand").notNull(),model:text("model").notNull(),protocol:text("protocol").notNull(),
  upstreamStatus:text("upstream_status").notNull(),recordJson:text("record_json").notNull(),
},t=>[primaryKey({columns:[t.sourceId,t.recordId]}),index("idx_compatibility_brand_model").on(t.brand,t.model),index("idx_compatibility_protocol").on(t.protocol)]);
export const compatibilityIdentifiers=sqliteTable("compatibility_identifiers",{
  sourceId:text("source_id").notNull(),recordId:text("record_id").notNull(),identifierIndex:integer("identifier_index").notNull(),
  vendorId:integer("vendor_id").notNull(),productId:integer("product_id").notNull(),
},t=>[
  primaryKey({columns:[t.sourceId,t.recordId,t.identifierIndex]}),index("idx_compatibility_usb").on(t.vendorId,t.productId),
  foreignKey({columns:[t.sourceId,t.recordId],foreignColumns:[compatibilityDevices.sourceId,compatibilityDevices.recordId]}).onDelete("cascade"),
]);
