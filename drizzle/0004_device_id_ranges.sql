-- Run atomically through the SQLite runner or a D1 migration batch.
-- Refuse extensions that this rebuild cannot preserve.
CREATE TABLE `__device_id_schema_guard` (
  violations integer NOT NULL CONSTRAINT migration_0004_custom_schema CHECK(violations=0)
);
--> statement-breakpoint
INSERT INTO `__device_id_schema_guard`
SELECT
  (SELECT COUNT(*) FROM pragma_table_xinfo('devices')
    WHERE name NOT IN ('fingerprint','vendor_id','product_id','display_name','descriptor_json','status','reports_count','first_seen','last_seen','protocol','tested_firmware','tested_connection','evidence','version') OR hidden<>0)
  + (SELECT COUNT(*) FROM sqlite_master WHERE tbl_name='devices' AND type='trigger')
  + (SELECT COUNT(*) FROM pragma_index_list('devices')
    WHERE NOT (
      (name='sqlite_autoindex_devices_1' AND origin='pk' AND "unique"=1 AND partial=0)
      OR (name='idx_devices_last_seen' AND origin='c' AND "unique"=0 AND partial=0
        AND (SELECT COUNT(*) FROM pragma_index_xinfo('idx_devices_last_seen') WHERE "key"=1)=1
        AND EXISTS (SELECT 1 FROM pragma_index_xinfo('idx_devices_last_seen')
          WHERE "key"=1 AND name='last_seen' AND "desc"=0 AND coll='BINARY'))
    ));
--> statement-breakpoint
DROP TABLE `__device_id_schema_guard`;
--> statement-breakpoint
-- Copy first: invalid legacy IDs fail before the original table is touched.
CREATE TABLE `__new_devices` (
	`fingerprint` text PRIMARY KEY NOT NULL,
	`vendor_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`display_name` text NOT NULL,
	`descriptor_json` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`reports_count` integer DEFAULT 0 NOT NULL,
	`first_seen` text NOT NULL,
	`last_seen` text NOT NULL,
	`protocol` text DEFAULT '' NOT NULL,
	`tested_firmware` text DEFAULT '' NOT NULL,
	`tested_connection` text DEFAULT 'unknown' NOT NULL,
	`evidence` text DEFAULT '' NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "devices_vendor_id_range" CHECK("__new_devices"."vendor_id" BETWEEN 0 AND 65535),
	CONSTRAINT "devices_product_id_range" CHECK("__new_devices"."product_id" BETWEEN 0 AND 65535)
);
--> statement-breakpoint
INSERT INTO `__new_devices`("fingerprint", "vendor_id", "product_id", "display_name", "descriptor_json", "status", "reports_count", "first_seen", "last_seen", "protocol", "tested_firmware", "tested_connection", "evidence", "version") SELECT "fingerprint", "vendor_id", "product_id", "display_name", "descriptor_json", "status", "reports_count", "first_seen", "last_seen", "protocol", "tested_firmware", "tested_connection", "evidence", "version" FROM `devices`;
--> statement-breakpoint
PRAGMA defer_foreign_keys=ON;
--> statement-breakpoint
DROP TABLE `devices`;
--> statement-breakpoint
ALTER TABLE `__new_devices` RENAME TO `devices`;
--> statement-breakpoint
CREATE INDEX `idx_devices_last_seen` ON `devices` (`last_seen`);
--> statement-breakpoint
-- Fail the entire migration if any reference was lost.
CREATE TABLE `__device_id_fk_guard` (
  violations integer NOT NULL CONSTRAINT migration_0004_foreign_keys CHECK(violations=0)
);
--> statement-breakpoint
INSERT INTO `__device_id_fk_guard` SELECT COUNT(*) FROM pragma_foreign_key_check;
--> statement-breakpoint
DROP TABLE `__device_id_fk_guard`;
--> statement-breakpoint
-- The recreated parent has the same keys; clear only after the explicit check.
PRAGMA defer_foreign_keys=OFF;
