ALTER TABLE `PlaytimeCorrection` ADD `sourceRef` text;--> statement-breakpoint
ALTER TABLE `PlaytimeCorrection` ADD `editedAt` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `PlaytimeCorrection_provider_providerId_sourceRef_key` ON `PlaytimeCorrection` (`provider`,`providerId`,`sourceRef`);