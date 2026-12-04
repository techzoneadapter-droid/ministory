CREATE TABLE rate_windows (id TEXT PRIMARY KEY, minute INTEGER NOT NULL, hits INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX rate_windows_minute ON rate_windows(minute);
