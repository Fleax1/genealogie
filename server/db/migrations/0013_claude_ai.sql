CREATE TABLE `claude_grants` (
	`hash` text PRIMARY KEY NOT NULL,
	`token_id` text NOT NULL,
	`kind` text NOT NULL,
	`expires_at` integer NOT NULL,
	`replaced_at` integer,
	FOREIGN KEY (`token_id`) REFERENCES `claude_tokens`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "claude_grants_kind" CHECK("claude_grants"."kind" in ('access', 'refresh'))
);
--> statement-breakpoint
CREATE INDEX `claude_grants_token` ON `claude_grants` (`token_id`);