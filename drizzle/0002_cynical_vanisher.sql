CREATE TABLE `ai_briefings` (
	`owner` text NOT NULL,
	`date` text NOT NULL,
	`attempt` text NOT NULL,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`result` text,
	PRIMARY KEY(`owner`, `date`)
);
