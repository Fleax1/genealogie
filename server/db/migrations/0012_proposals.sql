CREATE TABLE `proposal_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`link_name` text NOT NULL,
	`sees_living` integer NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `proposal_sessions_tree_id` ON `proposal_sessions` (`tree_id`,`id`);--> statement-breakpoint
CREATE TABLE `proposals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`session_id` integer NOT NULL,
	`content` text NOT NULL,
	`title` text NOT NULL,
	`print` text NOT NULL,
	`state` text NOT NULL,
	`refusal` text DEFAULT '' NOT NULL,
	`change_id` integer,
	`made_id` integer,
	`is_corrected` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tree_id`,`session_id`) REFERENCES `proposal_sessions`(`tree_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "proposals_state_known" CHECK("proposals"."state" in ('pending', 'accepted', 'refused', 'withdrawn'))
);
--> statement-breakpoint
CREATE INDEX `proposals_state` ON `proposals` (`tree_id`,`state`);