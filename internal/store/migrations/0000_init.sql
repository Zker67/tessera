CREATE TABLE `access_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`scope` text NOT NULL,
	`created_at` text NOT NULL,
	`last_used_at` text,
	`revoked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `access_tokens_token_hash_unique` ON `access_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`service_id` text NOT NULL,
	`alias` text NOT NULL,
	`identifier_hint` text,
	`workspace_name` text,
	`notes` text,
	`archived_at` text,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`actor` text NOT NULL,
	`channel` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`changes` text
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `balance_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`entitlement_id` text NOT NULL,
	`value` real,
	`value_kind` text DEFAULT 'user_recorded' NOT NULL,
	`observed_at` text,
	`source_note` text,
	FOREIGN KEY (`entitlement_id`) REFERENCES `entitlements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `balance_observations_entitlement_idx` ON `balance_observations` (`entitlement_id`);--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`name` text NOT NULL,
	`description` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE TABLE `credit_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`entitlement_id` text NOT NULL,
	`label` text,
	`granted_at` text,
	`granted_amount` real,
	`remaining_amount` real,
	`expires_at` text,
	`observed_at` text,
	`source_note` text,
	FOREIGN KEY (`entitlement_id`) REFERENCES `entitlements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `entitlements` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`subscription_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'unknown' NOT NULL,
	`unit` text,
	`grant_amount` real,
	`refresh_method` text DEFAULT 'unknown' NOT NULL,
	`next_refresh_at` text,
	`rollover` text DEFAULT 'unknown' NOT NULL,
	`rollover_term_kind` text DEFAULT 'unknown' NOT NULL,
	`rollover_months` integer,
	`rollover_deadline` text,
	`rollover_cap` real,
	`rollover_notes` text,
	`validity_condition` text,
	`deduction_order` text,
	`sync_status` text DEFAULT 'not_configured' NOT NULL,
	`sync_error` text,
	`notes` text,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`base_currency` text NOT NULL,
	`quote_currency` text NOT NULL,
	`rate` text NOT NULL,
	`as_of` text NOT NULL,
	`source` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`key` text PRIMARY KEY NOT NULL,
	`request_hash` text NOT NULL,
	`response` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `links` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`service_id` text NOT NULL,
	`subscription_id` text,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`url` text,
	`instructions` text,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`subscription_id` text NOT NULL,
	`kind` text DEFAULT 'payment' NOT NULL,
	`amount` text NOT NULL,
	`currency` text,
	`paid_at` text,
	`coverage_start` text,
	`coverage_end` text,
	`confirmation` text DEFAULT 'user_confirmed' NOT NULL,
	`refund_of_payment_id` text,
	`notes` text,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `payments_subscription_idx` ON `payments` (`subscription_id`);--> statement-breakpoint
CREATE TABLE `reminder_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`rule_id` text,
	`event_type` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`subscription_id` text,
	`title` text NOT NULL,
	`event_at` text NOT NULL,
	`fire_at` text NOT NULL,
	`channel` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text,
	`last_error` text,
	`sent_at` text,
	`acknowledged_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reminder_jobs_dedupe_idx` ON `reminder_jobs` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `reminder_jobs_status_idx` ON `reminder_jobs` (`status`,`fire_at`);--> statement-breakpoint
CREATE TABLE `reminder_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`subscription_id` text,
	`event_type` text NOT NULL,
	`lead_days` integer NOT NULL,
	`channel` text DEFAULT 'in_app' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `service_tags` (
	`service_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`service_id`, `tag_id`),
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `services` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`name` text NOT NULL,
	`category_id` text,
	`description` text,
	`website_url` text,
	`pricing_url` text,
	`notes` text,
	`archived_at` text,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`service_id` text NOT NULL,
	`account_id` text,
	`display_name` text,
	`plan_name` text,
	`source_type` text DEFAULT 'unknown' NOT NULL,
	`source_name` text,
	`parent_subscription_id` text,
	`parent_dependency` text DEFAULT 'unknown' NOT NULL,
	`usage_status` text DEFAULT 'unknown' NOT NULL,
	`auto_renew` text DEFAULT 'unknown' NOT NULL,
	`auto_renew_checked_at` text,
	`credit_based` text DEFAULT 'unknown' NOT NULL,
	`claim_deadline` text,
	`activation_deadline` text,
	`activated_at` text,
	`start_at` text,
	`end_at` text,
	`validity_kind` text DEFAULT 'unknown' NOT NULL,
	`next_charge_at` text,
	`cancel_deadline` text,
	`billing_cycle` text DEFAULT 'unknown' NOT NULL,
	`billing_cycle_months` integer,
	`cycle_anchor` text,
	`current_price_amount` text,
	`current_price_currency` text,
	`renewal_price_amount` text,
	`renewal_price_currency` text,
	`list_price_amount` text,
	`list_price_currency` text,
	`legacy_monthly_fee` text,
	`legacy_actual_fee` text,
	`legacy_currency` text,
	`legacy_status` text,
	`legacy_rollover_months` text,
	`legacy_url` text,
	`status_basis` text,
	`rule_source` text,
	`rule_checked_at` text,
	`notes` text,
	`archived_at` text,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `subscriptions_service_idx` ON `subscriptions` (`service_id`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);--> statement-breakpoint
CREATE TABLE `use_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`service_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`limitations` text,
	FOREIGN KEY (`service_id`) REFERENCES `services`(`id`) ON UPDATE no action ON DELETE cascade
);
