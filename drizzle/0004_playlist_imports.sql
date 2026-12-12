ALTER TABLE `import_jobs` ADD `playlist_id` text REFERENCES playlists(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `import_jobs` ADD `position` integer;--> statement-breakpoint
ALTER TABLE `tracks` ADD `source_url` text;--> statement-breakpoint
CREATE INDEX `tracks_owner_source_idx` ON `tracks` (`owner_id`,`source_url`);--> statement-breakpoint
UPDATE `tracks` SET `source_url` = (SELECT j.`source` FROM `import_jobs` j WHERE j.`track_id` = `tracks`.`id` AND j.`owner_id` = `tracks`.`owner_id` AND j.`plugin` = 'ytdlp' AND j.`status` = 'done' LIMIT 1);
