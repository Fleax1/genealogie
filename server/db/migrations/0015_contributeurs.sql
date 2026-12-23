PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_shares` (
	`tree_id` integer NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`sees_living` integer NOT NULL,
	`can_download` integer DEFAULT false NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tree_id`, `user_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "shares_role" CHECK("__new_shares"."role" in ('reader', 'contributor', 'editor'))
);
--> statement-breakpoint
INSERT INTO `__new_shares`("tree_id", "user_id", "role", "sees_living", "can_download", "expires_at", "created_at") SELECT "tree_id", "user_id", "role", "sees_living", "can_download", "expires_at", "created_at" FROM `shares`;--> statement-breakpoint
DROP TABLE `shares`;--> statement-breakpoint
ALTER TABLE `__new_shares` RENAME TO `shares`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `shares_user` ON `shares` (`user_id`);--> statement-breakpoint
ALTER TABLE `changes` ADD `proposed_by` text REFERENCES users(id);--> statement-breakpoint
CREATE TABLE `__new_proposal_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tree_id` integer NOT NULL,
	`origin` text DEFAULT 'claude' NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`link_name` text NOT NULL,
	`sees_living` integer NOT NULL,
	`author_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "proposal_sessions_origin" CHECK("__new_proposal_sessions"."origin" in ('claude', 'contributor'))
);
--> statement-breakpoint
INSERT INTO `__new_proposal_sessions`("id", "tree_id", "title", "summary", "link_name", "sees_living", "author_id", "created_at") SELECT "id", "tree_id", "title", "summary", "link_name", "sees_living", "author_id", "created_at" FROM `proposal_sessions`;--> statement-breakpoint
DROP TABLE `proposal_sessions`;--> statement-breakpoint
ALTER TABLE `__new_proposal_sessions` RENAME TO `proposal_sessions`;--> statement-breakpoint
CREATE UNIQUE INDEX `proposal_sessions_tree_id` ON `proposal_sessions` (`tree_id`,`id`);