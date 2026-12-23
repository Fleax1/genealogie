CREATE TABLE `claude_token_trees` (
	`tree_id` integer NOT NULL,
	`token_id` text NOT NULL,
	`sees_living` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`tree_id`, `token_id`),
	FOREIGN KEY (`tree_id`) REFERENCES `trees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`token_id`) REFERENCES `claude_tokens`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `claude_token_trees_token` ON `claude_token_trees` (`token_id`);--> statement-breakpoint
CREATE TABLE `claude_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `claude_tokens_token_hash_unique` ON `claude_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `claude_tokens_user` ON `claude_tokens` (`user_id`);