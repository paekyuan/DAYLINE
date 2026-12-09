CREATE TABLE `console_access` (
	`digest` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`challenge` text,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `console_access_expires` ON `console_access` (`expires`);--> statement-breakpoint
CREATE TABLE `console_accounts` (
	`owner` text PRIMARY KEY NOT NULL,
	`email` text,
	`name` text,
	`character` text,
	`first_seen` text,
	`last_seen` text
);
--> statement-breakpoint
CREATE INDEX `console_accounts_email` ON `console_accounts` (`email`);--> statement-breakpoint
CREATE TABLE `console_grants` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner` text NOT NULL,
	`admin` text NOT NULL,
	`action` text NOT NULL,
	`before_plan` text NOT NULL,
	`after_plan` text NOT NULL,
	`expires` text,
	`reason` text NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `console_grants_owner` ON `console_grants` (`owner`,`seq`);