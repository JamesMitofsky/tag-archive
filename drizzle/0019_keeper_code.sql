-- The Cloud Keeper's Code, kept in the database because the repository is
-- public (see keeper_code in schema.ts). One new table: nothing existing is
-- rebuilt or dropped. It starts empty; an admin writes the code on its page.
CREATE TABLE `keeper_code` (
	`id` integer PRIMARY KEY NOT NULL,
	`markdown` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`created_by` text,
	`updated_by` text,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "keeper_code_single_row_check" CHECK("keeper_code"."id" = 1)
);
