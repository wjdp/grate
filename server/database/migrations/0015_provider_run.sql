CREATE TABLE `ProviderRun` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`taskName` text NOT NULL,
	`startedAt` integer NOT NULL,
	`finishedAt` integer NOT NULL,
	`outcome` text NOT NULL,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `ProviderRun_provider_startedAt_idx` ON `ProviderRun` (`provider`,`startedAt`);