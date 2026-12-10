CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`subtype` text,
	`currency` text DEFAULT 'TWD' NOT NULL,
	`include_in_total` integer DEFAULT true NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`metadata` text DEFAULT '{}' NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	`updated_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `idx_accounts_type` ON `accounts` (`type`);--> statement-breakpoint
CREATE INDEX `idx_accounts_parent_id` ON `accounts` (`parent_id`);--> statement-breakpoint
CREATE TABLE `credit_card_configs` (
	`account_id` text PRIMARY KEY NOT NULL,
	`credit_limit` integer NOT NULL,
	`statement_closing_day` integer NOT NULL,
	`payment_due_day` integer NOT NULL,
	`auto_debit_account_id` text,
	`auto_debit_enabled` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`auto_debit_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`currency` text PRIMARY KEY NOT NULL,
	`rate_scaled` integer NOT NULL,
	`source` text DEFAULT 'MANUAL' NOT NULL,
	`updated_at` text DEFAULT (DATETIME('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `installment_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`expense_account_id` text NOT NULL,
	`description` text NOT NULL,
	`total_amount` integer NOT NULL,
	`total_periods` integer NOT NULL,
	`current_period` integer DEFAULT 1 NOT NULL,
	`period_amount` integer NOT NULL,
	`first_period_amount` integer NOT NULL,
	`start_date` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`expense_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `loan_configs` (
	`account_id` text PRIMARY KEY NOT NULL,
	`principal_amount` integer NOT NULL,
	`annual_interest_rate_bps` integer NOT NULL,
	`amortization_type` text DEFAULT 'INSTALLMENT' NOT NULL,
	`billing_day` integer NOT NULL,
	`linked_payment_account_id` text,
	`interest_expense_account_id` text,
	`total_periods` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_payment_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`interest_expense_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `recurring_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`frequency` text NOT NULL,
	`interval_value` integer DEFAULT 1 NOT NULL,
	`day_of_month` integer,
	`day_of_week` integer,
	`auto_post` integer DEFAULT false NOT NULL,
	`template_payload` text NOT NULL,
	`last_run_at` text,
	`next_run_at` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `ar_records` (
	`id` text PRIMARY KEY NOT NULL,
	`journal_entry_id` text NOT NULL,
	`counterparty_id` text NOT NULL,
	`original_amount` integer NOT NULL,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`settled_transaction_id` text,
	`settled_at` text,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`journal_entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`counterparty_id`) REFERENCES `counterparties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`settled_transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ar_records_journal_entry_id_unique` ON `ar_records` (`journal_entry_id`);--> statement-breakpoint
CREATE INDEX `idx_ar_records_status` ON `ar_records` (`status`);--> statement-breakpoint
CREATE INDEX `idx_ar_records_counterparty` ON `ar_records` (`counterparty_id`);--> statement-breakpoint
CREATE TABLE `counterparties` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `counterparties_name_unique` ON `counterparties` (`name`);--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`transaction_id` text NOT NULL,
	`account_id` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text DEFAULT 'TWD' NOT NULL,
	`exchange_rate_scaled` integer DEFAULT 1000000 NOT NULL,
	`base_amount_minor` integer NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `idx_journal_entries_tx_id` ON `journal_entries` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_journal_entries_account_id` ON `journal_entries` (`account_id`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`posted_at` text NOT NULL,
	`description` text NOT NULL,
	`memo` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'POSTED' NOT NULL,
	`source` text DEFAULT 'MANUAL' NOT NULL,
	`idempotency_key` text,
	`raw_payload` text,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	`updated_at` text DEFAULT (DATETIME('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_transactions_posted_at` ON `transactions` (`posted_at`);--> statement-breakpoint
CREATE INDEX `idx_transactions_status` ON `transactions` (`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_transactions_idempotency` ON `transactions` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `ingest_dedup_log` (
	`hash` text PRIMARY KEY NOT NULL,
	`transaction_id` text,
	`source` text NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `merchant_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`match_pattern` text NOT NULL,
	`match_type` text DEFAULT 'EXACT' NOT NULL,
	`debit_account_id` text NOT NULL,
	`credit_account_id` text,
	`priority` integer DEFAULT 100 NOT NULL,
	`created_at` text DEFAULT (DATETIME('now')) NOT NULL,
	FOREIGN KEY (`debit_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`credit_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `idx_merchant_rules_priority` ON `merchant_rules` (`priority`);