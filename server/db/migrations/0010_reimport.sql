CREATE TABLE `import_bases` (
	`tree_id` integer NOT NULL,
	`record_id` integer NOT NULL,
	`structure` text,
	PRIMARY KEY(`tree_id`, `record_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tree_snapshots` (
	`tree_id` integer PRIMARY KEY NOT NULL,
	`import_id` integer NOT NULL,
	`content` blob NOT NULL,
	`photos` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade
);
