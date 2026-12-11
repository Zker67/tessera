CREATE TABLE `notification_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config` text NOT NULL,
	`events` text NOT NULL,
	`active_since` text NOT NULL,
	`last_sent_at` text,
	`last_error_at` text,
	`last_error` text
);
--> statement-breakpoint
UPDATE `reminder_rules` SET `channel` = 'in_app' WHERE `channel` = 'ntfy';
