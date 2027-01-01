-- The authentication cookie and its hash are never copied into history.
ALTER TABLE sessions ADD COLUMN visit_id TEXT;
CREATE UNIQUE INDEX sessions_visit ON sessions(visit_id) WHERE visit_id IS NOT NULL;

CREATE TABLE visit_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL,
  ended_at INTEGER
) STRICT;
CREATE INDEX visit_owner ON visit_sessions(user_id, started_at DESC);

CREATE TABLE visit_events (
  id INTEGER PRIMARY KEY,
  visit_id TEXT NOT NULL REFERENCES visit_sessions(id) ON DELETE CASCADE,
  recorded_at INTEGER NOT NULL DEFAULT (unixepoch()),
  route TEXT NOT NULL CHECK(length(route) BETWEEN 1 AND 320),
  feature TEXT,
  error_code TEXT,
  http_status INTEGER CHECK(http_status BETWEEN 400 AND 599)
) STRICT;
CREATE INDEX visit_timeline ON visit_events(visit_id, id DESC);

CREATE TRIGGER visit_start AFTER UPDATE OF visit_id ON sessions
WHEN NEW.visit_id IS NOT NULL AND OLD.visit_id IS NULL
BEGIN
  INSERT INTO visit_sessions(id, user_id, expires_at)
  VALUES(NEW.visit_id, NEW.user_id, NEW.expires_at);
END;
CREATE TRIGGER visit_login AFTER INSERT ON sessions
BEGIN
  UPDATE sessions SET visit_id = lower(hex(randomblob(16))) WHERE token_hash = NEW.token_hash;
END;
-- Begin with the deployment for existing sessions. Do not invent past activity.
UPDATE sessions SET visit_id = lower(hex(randomblob(16))) WHERE expires_at > unixepoch();
CREATE TRIGGER visit_finish AFTER DELETE ON sessions WHEN OLD.visit_id IS NOT NULL
BEGIN
  UPDATE visit_sessions SET ended_at = min(expires_at, unixepoch())
    WHERE id = OLD.visit_id AND ended_at IS NULL;
END;
