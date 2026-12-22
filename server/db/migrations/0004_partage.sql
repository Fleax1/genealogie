CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shares` (
	`tree_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`sees_living` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `user_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "shares_role" CHECK("shares"."role" in ('reader', 'editor'))
);
--> statement-breakpoint
CREATE INDEX `shares_user` ON `shares` (`user_id`);--> statement-breakpoint
DROP INDEX `accounts_user`;--> statement-breakpoint
ALTER TABLE `accounts` ADD `email` text;--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_guest` ON `accounts` (`user_id`,`provider_id`) WHERE user_id <> 'local';--> statement-breakpoint
UPDATE `accounts` SET `email` = (SELECT `email` FROM `users` WHERE `users`.`id` = `accounts`.`user_id`);--> statement-breakpoint
INSERT INTO `settings` (`key`, `value`) SELECT 'configured-owner-email', `email` FROM `users` WHERE `id` = 'local' AND `email` IS NOT NULL;
--> statement-breakpoint
UPDATE `sessions` SET `ip_address` = NULL;
