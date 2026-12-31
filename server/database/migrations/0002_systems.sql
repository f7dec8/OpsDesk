CREATE TABLE `systems` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`local_url` text NOT NULL,
	`dev_url` text NOT NULL,
	`prod_url` text NOT NULL,
	`vendor_id` integer,
	`end_date` text NOT NULL,
	`note` text NOT NULL,
	FOREIGN KEY (`vendor_id`) REFERENCES `vendors`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `vendor_contacts` ADD `email` text DEFAULT '' NOT NULL;