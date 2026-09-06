CREATE TABLE `devices` (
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
	`version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_devices_last_seen` ON `devices` (`last_seen`);--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_rate_limits_expiry` ON `rate_limits` (`expires_at`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`product_name` text NOT NULL,
	`model` text NOT NULL,
	`connection` text NOT NULL,
	`firmware` text NOT NULL,
	`notes` text NOT NULL,
	`consent_version` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`fingerprint`) REFERENCES `devices`(`fingerprint`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_reports_fingerprint_created` ON `reports` (`fingerprint`,`created_at`);--> statement-breakpoint
CREATE TABLE `review_events` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`from_status` text NOT NULL,
	`to_status` text NOT NULL,
	`evidence` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`fingerprint`) REFERENCES `devices`(`fingerprint`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_review_events_fingerprint_created` ON `review_events` (`fingerprint`,`created_at`);