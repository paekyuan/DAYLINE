CREATE TABLE `radar_activation` (
	`owner` text PRIMARY KEY NOT NULL,
	`enabled_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `radar_lock` (
	`owner` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `radar_memory` (
	`owner` text NOT NULL,
	`customer` text NOT NULL,
	`fingerprint` text NOT NULL,
	`day` text NOT NULL,
	`cursor` integer NOT NULL,
	`payload` text NOT NULL,
	PRIMARY KEY(`owner`, `customer`)
);
--> statement-breakpoint
CREATE TABLE `radar_usage` (
	`owner` text NOT NULL,
	`id` text NOT NULL,
	`started` text NOT NULL,
	`finished` text,
	`status` integer,
	`input_tokens` integer,
	`output_tokens` integer,
	PRIMARY KEY(`owner`, `id`)
);
