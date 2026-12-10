CREATE TABLE `ingest_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`source_pattern` text DEFAULT '*' NOT NULL,
	`regex_pattern` text NOT NULL,
	`amount_group` integer DEFAULT 1 NOT NULL,
	`merchant_group` integer,
	`account_group` integer,
	`default_account_id` text,
	`priority` integer DEFAULT 100 NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`default_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_ingest_rules_priority` ON `ingest_rules` (`priority`);