CREATE TABLE `compatibility_devices` (
	`source_id` text NOT NULL,
	`record_id` text NOT NULL,
	`brand` text NOT NULL,
	`model` text NOT NULL,
	`protocol` text NOT NULL,
	`upstream_status` text NOT NULL,
	`record_json` text NOT NULL,
	PRIMARY KEY(`source_id`, `record_id`),
	FOREIGN KEY (`source_id`) REFERENCES `compatibility_sources`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_compatibility_brand_model` ON `compatibility_devices` (`brand`,`model`);--> statement-breakpoint
CREATE INDEX `idx_compatibility_protocol` ON `compatibility_devices` (`protocol`);--> statement-breakpoint
CREATE TABLE `compatibility_identifiers` (
	`source_id` text NOT NULL,
	`record_id` text NOT NULL,
	`identifier_index` integer NOT NULL,
	`vendor_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	PRIMARY KEY(`source_id`, `record_id`, `identifier_index`),
	FOREIGN KEY (`source_id`,`record_id`) REFERENCES `compatibility_devices`(`source_id`,`record_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_compatibility_usb` ON `compatibility_identifiers` (`vendor_id`,`product_id`);--> statement-breakpoint
CREATE TABLE `compatibility_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`commit_hash` text NOT NULL,
	`content_hash` text NOT NULL,
	`metadata_json` text NOT NULL,
	`imported_at` text NOT NULL
);
