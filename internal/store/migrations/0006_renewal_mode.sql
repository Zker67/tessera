ALTER TABLE `subscriptions` RENAME COLUMN `auto_renew` TO `renewal_mode`;--> statement-breakpoint
ALTER TABLE `subscriptions` RENAME COLUMN `auto_renew_checked_at` TO `renewal_checked_at`;--> statement-breakpoint
UPDATE `subscriptions` SET `renewal_mode` = 'auto' WHERE `renewal_mode` = 'on';--> statement-breakpoint
UPDATE `subscriptions` SET `renewal_mode` = 'none' WHERE `renewal_mode` = 'off';
--> statement-breakpoint
UPDATE `notification_channels` SET `events` = json_insert(`events`, '$[#]', 'manual_renewal') WHERE EXISTS (SELECT 1 FROM json_each(`notification_channels`.`events`) WHERE `value` = 'charge') AND NOT EXISTS (SELECT 1 FROM json_each(`notification_channels`.`events`) WHERE `value` = 'manual_renewal');
