CREATE TABLE `customer_transition` (
	`owner` text NOT NULL,
	`customer_id` text NOT NULL,
	`status` text NOT NULL,
	PRIMARY KEY(`owner`, `customer_id`)
);
--> statement-breakpoint
CREATE TABLE `customer_transition_notice` (
	`owner` text PRIMARY KEY NOT NULL,
	`dismissed` integer DEFAULT 0 NOT NULL
);
