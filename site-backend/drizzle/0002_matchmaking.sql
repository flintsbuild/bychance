CREATE TABLE `chance_introductions` (
	`ticket` text NOT NULL,
	`seen` text NOT NULL,
	PRIMARY KEY(`ticket`, `seen`)
);
--> statement-breakpoint
CREATE TABLE `chance_seekers` (
	`ticket` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`own_code` text NOT NULL,
	`code` text NOT NULL,
	`waiting` integer DEFAULT 1 NOT NULL,
	`queued_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chance_waiting` ON `chance_seekers` (`waiting`,`queued_at`);--> statement-breakpoint
CREATE INDEX `chance_assigned` ON `chance_seekers` (`code`);