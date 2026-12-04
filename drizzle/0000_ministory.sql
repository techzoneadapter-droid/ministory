CREATE TABLE sites (origin TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', keys TEXT NOT NULL DEFAULT '', token TEXT NOT NULL, detected TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, origin TEXT NOT NULL REFERENCES sites(origin), started INTEGER NOT NULL,
 seen INTEGER NOT NULL, ended INTEGER, url TEXT NOT NULL, campaign TEXT NOT NULL,
 source TEXT NOT NULL, device TEXT NOT NULL, browser TEXT NOT NULL, region TEXT NOT NULL,
 width INTEGER NOT NULL, height INTEGER NOT NULL, filled INTEGER NOT NULL DEFAULT 0,
 submitted INTEGER NOT NULL DEFAULT 0, success INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX session_seen ON sessions(seen DESC);
--> statement-breakpoint
CREATE INDEX session_started ON sessions(started DESC);
--> statement-breakpoint
CREATE INDEX session_origin ON sessions(origin, started DESC);
--> statement-breakpoint
CREATE TABLE chunks (
 sid TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
 first INTEGER NOT NULL, bytes INTEGER NOT NULL, body BLOB NOT NULL,
 PRIMARY KEY(sid,seq)
);
--> statement-breakpoint
CREATE TABLE jobs (name TEXT PRIMARY KEY, last INTEGER NOT NULL);

