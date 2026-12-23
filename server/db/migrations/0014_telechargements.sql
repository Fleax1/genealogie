CREATE TABLE `downloads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`export_id` text NOT NULL,
	`format` text NOT NULL,
	`is_branch` integer NOT NULL,
	`sees_living` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `downloads_export_id_unique` ON `downloads` (`export_id`);--> statement-breakpoint
CREATE INDEX `downloads_tree` ON `downloads` (`tree_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `shares` ADD `can_download` integer DEFAULT false NOT NULL;