CREATE TABLE `events` (
	`tree_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`position` integer NOT NULL,
	`tag` text NOT NULL,
	`type` text,
	`value` text,
	`value_key` text,
	`date_raw` text,
	`date_phrase` text,
	`date_kind` text,
	`date_min` integer,
	`date_max` integer,
	`place_raw` text,
	`place` text,
	PRIMARY KEY(`tree_id`, `record_id`, `position`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`record_id`) REFERENCES `records`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `family_members` (
	`tree_id` integer NOT NULL,
	`family_id` integer NOT NULL,
	`individual_id` integer NOT NULL,
	`role` text NOT NULL,
	`position` integer NOT NULL,
	`side` text,
	`pedigree` text,
	PRIMARY KEY(`tree_id`, `family_id`, `role`, `individual_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`family_id`) REFERENCES `records`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`individual_id`) REFERENCES `individuals`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `family_members_individual` ON `family_members` (`tree_id`,`individual_id`);--> statement-breakpoint
CREATE TABLE `imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`folder` text NOT NULL,
	`file_name` text NOT NULL,
	`file_hash` text NOT NULL,
	`report` text NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `imports_folder_unique` ON `imports` (`folder`);--> statement-breakpoint
CREATE INDEX `imports_tree` ON `imports` (`tree_id`);--> statement-breakpoint
CREATE TABLE `individuals` (
	`tree_id` integer NOT NULL,
	`id` integer NOT NULL,
	`sex` text,
	PRIMARY KEY(`tree_id`, `id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`id`) REFERENCES `records`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `media_files` (
	`tree_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`position` integer NOT NULL,
	`path` text NOT NULL,
	`state` text NOT NULL,
	`stored_name` text,
	`size` integer,
	PRIMARY KEY(`tree_id`, `record_id`, `position`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`record_id`) REFERENCES `records`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `names` (
	`tree_id` integer NOT NULL,
	`individual_id` integer NOT NULL,
	`position` integer NOT NULL,
	`type` text,
	`raw` text NOT NULL,
	`given` text NOT NULL,
	`surname` text NOT NULL,
	`key` text NOT NULL,
	PRIMARY KEY(`tree_id`, `individual_id`, `position`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`individual_id`) REFERENCES `individuals`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`kind` text NOT NULL,
	`xref` text,
	`position` integer NOT NULL,
	`structure` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "records_origin" CHECK("records"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "records_status" CHECK("records"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE INDEX `records_tree_kind` ON `records` (`tree_id`,`kind`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `records_tree_id` ON `records` (`tree_id`,`id`);--> statement-breakpoint
CREATE TABLE `trees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`status` text NOT NULL,
	`owner_id` text NOT NULL,
	`root_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trees_owner` ON `trees` (`owner_id`);--> statement-breakpoint
CREATE TABLE `unreadable_lines` (
	`tree_id` integer NOT NULL,
	`line` integer NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`tree_id`, `line`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
