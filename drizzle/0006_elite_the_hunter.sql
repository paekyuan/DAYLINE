CREATE TABLE `official_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`detail` text,
	`link` text,
	`audience` text NOT NULL,
	`selected` text NOT NULL,
	`author` text NOT NULL,
	`created_at` text NOT NULL,
	`scheduled_at` text NOT NULL,
	`sent_at` text,
	`status` text NOT NULL,
	`target_count` integer NOT NULL,
	`revision` integer NOT NULL,
	`write_id` text NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `official_notices_due` ON `official_notices` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `official_notices_created` ON `official_notices` (`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `official_notice_audit` (
	`request` text PRIMARY KEY NOT NULL,
	`notice` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`at` text NOT NULL,
	`target_count` integer NOT NULL,
	FOREIGN KEY (`notice`) REFERENCES `official_notices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `official_notice_audit_notice` ON `official_notice_audit` (`notice`,`at`);--> statement-breakpoint
CREATE TABLE `official_notice_recipients` (
	`notice` text NOT NULL,
	`owner` text NOT NULL,
	`read_at` text,
	PRIMARY KEY(`notice`, `owner`),
	FOREIGN KEY (`notice`) REFERENCES `official_notices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `official_notice_inbox` ON `official_notice_recipients` (`owner`,`notice`);--> statement-breakpoint
