CREATE TABLE `ai_usage` (
	`bucket` text NOT NULL,
	`day` text NOT NULL,
	`units` integer NOT NULL,
	PRIMARY KEY(`bucket`, `day`)
);
