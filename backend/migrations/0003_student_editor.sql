-- A teacher must also be designated to manage accounts. Enrolling someone
-- in a class on its own never grants permission to change their credentials.
CREATE TABLE student_managers (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE
) STRICT;

ALTER TABLE users ADD COLUMN login_salt TEXT;
ALTER TABLE users ADD COLUMN student_version INTEGER NOT NULL DEFAULT 0;

-- Invalidate all devices in the same write that changes sign-in details.
CREATE TRIGGER revoke_student_sessions
AFTER UPDATE OF email, password_verifier ON users
WHEN NEW.email <> OLD.email OR NEW.password_verifier <> OLD.password_verifier
BEGIN
    DELETE FROM sessions WHERE user_id = NEW.id;
END;
