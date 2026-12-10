CREATE TABLE `chance_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`pair_hash` text,
	`version` integer DEFAULT 1 NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chance_rooms_pair_hash` ON `chance_rooms` (`pair_hash`);