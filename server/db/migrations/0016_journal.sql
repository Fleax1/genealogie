CREATE TABLE `readings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`kinds` text NOT NULL,
	`place` text NOT NULL,
	`year_from` integer,
	`year_to` integer,
	`repository` text NOT NULL,
	`call_number` text NOT NULL,
	`register` text NOT NULL,
	`views` text NOT NULL,
	`link` text NOT NULL,
	`result` text NOT NULL,
	`note` text NOT NULL,
	`person_ids` text NOT NULL,
	`read_on` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "readings_result" CHECK("readings"."result" in ('nothing', 'found', 'partial', 'unavailable')),
	CONSTRAINT "readings_origin" CHECK("readings"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "readings_status" CHECK("readings"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE INDEX `readings_tree` ON `readings` (`tree_id`,`read_on`);