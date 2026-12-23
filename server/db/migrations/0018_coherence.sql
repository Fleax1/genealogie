CREATE TABLE `check_exceptions` (
	`tree_id` integer NOT NULL,
	`rule` text NOT NULL,
	`person_ids` text NOT NULL,
	`print` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `rule`, `person_ids`, `print`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "check_exceptions_origin" CHECK("check_exceptions"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "check_exceptions_status" CHECK("check_exceptions"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE TABLE `check_limits` (
	`tree_id` integer PRIMARY KEY NOT NULL,
	`limits` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "check_limits_origin" CHECK("check_limits"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "check_limits_status" CHECK("check_limits"."status" in ('official', 'draft'))
);
