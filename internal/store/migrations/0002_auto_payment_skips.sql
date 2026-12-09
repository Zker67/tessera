CREATE TABLE `auto_payment_skips` (
	`subscription_id` text NOT NULL,
	`period_start` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`subscription_id`, `period_start`),
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);