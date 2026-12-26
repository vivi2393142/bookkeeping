ALTER TABLE `merchant_rules` ADD `source_pattern` text DEFAULT '*' NOT NULL;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `override_description` text;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `tx_kind` text DEFAULT 'EXPENSE' NOT NULL;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `is_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `hit_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `last_hit_at` text;--> statement-breakpoint
ALTER TABLE `merchant_rules` ADD `origin` text DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
CREATE TABLE `llm_title_cache` (
	`cache_key` text PRIMARY KEY NOT NULL,
	`short_title` text NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL
);
