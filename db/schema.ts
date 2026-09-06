import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

export const devices=sqliteTable("devices",{
  fingerprint:text("fingerprint").primaryKey(), vendorId:integer("vendor_id").notNull(), productId:integer("product_id").notNull(),
  displayName:text("display_name").notNull(), descriptorJson:text("descriptor_json").notNull(), status:text("status").notNull().default("new"),
  reportsCount:integer("reports_count").notNull().default(0), firstSeen:text("first_seen").notNull(), lastSeen:text("last_seen").notNull(),
  protocol:text("protocol").notNull().default(""), testedFirmware:text("tested_firmware").notNull().default(""), testedConnection:text("tested_connection").notNull().default("unknown"),
  evidence:text("evidence").notNull().default(""), version:integer("version").notNull().default(0),
},t=>[index("idx_devices_last_seen").on(t.lastSeen)]);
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
