CREATE TABLE `protocol_captures` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`content_hash` text NOT NULL,
	`payload_json` text NOT NULL,
	`source_origin` text NOT NULL,
	`frame_count` integer NOT NULL,
	`consent_version` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_protocol_captures_fingerprint` ON `protocol_captures` (`fingerprint`,`created_at`);