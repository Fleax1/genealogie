CREATE TABLE `duplicate_exceptions` (
	`tree_id` integer NOT NULL,
	`first_id` integer NOT NULL,
	`second_id` integer NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `first_id`, `second_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "duplicate_exceptions_order" CHECK("duplicate_exceptions"."first_id" < "duplicate_exceptions"."second_id"),
	CONSTRAINT "duplicate_exceptions_origin" CHECK("duplicate_exceptions"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "duplicate_exceptions_status" CHECK("duplicate_exceptions"."status" in ('official', 'draft'))
);
--> statement-breakpoint
ALTER TABLE `changes` ADD `merged` text;