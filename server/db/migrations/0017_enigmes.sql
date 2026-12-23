CREATE TABLE `cases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`question` text NOT NULL,
	`state` text NOT NULL,
	`note` text NOT NULL,
	`person_ids` text NOT NULL,
	`hypotheses` text NOT NULL,
	`clues` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cases_state" CHECK("cases"."state" in ('open', 'paused', 'solved')),
	CONSTRAINT "cases_origin" CHECK("cases"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "cases_status" CHECK("cases"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE INDEX `cases_tree` ON `cases` (`tree_id`,`updated_at`);