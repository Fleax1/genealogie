CREATE TABLE `person_links` (
	`tree_id` integer NOT NULL,
	`person_id` integer NOT NULL,
	`other_tree_id` integer NOT NULL,
	`other_id` integer NOT NULL,
	`state` text NOT NULL,
	`author_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `person_id`, `other_tree_id`, `other_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`other_tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "person_links_trees" CHECK("person_links"."tree_id" <> "person_links"."other_tree_id"),
	CONSTRAINT "person_links_state" CHECK("person_links"."state" in ('same', 'different')),
	CONSTRAINT "person_links_origin" CHECK("person_links"."origin" in ('import', 'manual', 'claude')),
	CONSTRAINT "person_links_status" CHECK("person_links"."status" in ('official', 'draft'))
);
--> statement-breakpoint
CREATE INDEX `person_links_other` ON `person_links` (`other_tree_id`);