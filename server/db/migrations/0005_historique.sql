CREATE TABLE `change_records` (
	`tree_id` integer NOT NULL,
	`change_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`before` text,
	`after` text,
	PRIMARY KEY(`tree_id`, `change_id`, `record_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tree_id`,`change_id`) REFERENCES `changes`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `change_records_record` ON `change_records` (`tree_id`,`record_id`);--> statement-breakpoint
CREATE TABLE `changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`import_id` integer NOT NULL,
	`undoes` integer,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "changes_origin" CHECK("changes"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "changes_status" CHECK("changes"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `changes_tree_id` ON `changes` (`tree_id`,`id`);