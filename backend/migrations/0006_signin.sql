-- Keep the counter across devices and Worker locations. No email or IP is stored here.
CREATE TABLE signin_attempts (
    identity TEXT PRIMARY KEY NOT NULL,
    failures INTEGER NOT NULL CHECK(failures BETWEEN 1 AND 5),
    locked_until INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE INDEX signin_updated ON signin_attempts(updated_at);

CREATE TABLE password_resets (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issued_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL DEFAULT (unixepoch() + 900)
) STRICT;
CREATE INDEX reset_recipient ON password_resets(user_id, issued_at);
CREATE INDEX reset_expiry ON password_resets(expires_at);

-- Bound total mail independently of link consumption and racing requests.
CREATE TABLE reset_budget (
    day TEXT PRIMARY KEY NOT NULL,
    messages INTEGER NOT NULL
) STRICT;
CREATE TRIGGER count_reset_message AFTER INSERT ON password_resets
BEGIN
    INSERT INTO reset_budget(day, messages) VALUES (date('now'), 1)
    ON CONFLICT(day) DO UPDATE SET messages = messages + 1;
END;

-- Consume every outstanding link on the same write that revokes all sessions.
CREATE TRIGGER revoke_reset_links AFTER UPDATE OF email, password_verifier ON users
WHEN NEW.email <> OLD.email OR NEW.password_verifier <> OLD.password_verifier
BEGIN
    DELETE FROM password_resets WHERE user_id = NEW.id;
END;
