CREATE TABLE `desks` (
	`owner` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`next_brief` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `desks_due` ON `desks` (`next_brief`);--> statement-breakpoint
CREATE TABLE `records` (
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`id` text NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`owner`, `kind`, `id`)
);
--> statement-breakpoint
CREATE TABLE `revisions` (
	`owner` text NOT NULL,
	`version` integer NOT NULL,
	PRIMARY KEY(`owner`, `version`)
);
