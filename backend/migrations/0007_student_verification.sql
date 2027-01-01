-- A null verification date means ownership of the current mailbox is unconfirmed.
-- A new address never extends an already running unverified period.
ALTER TABLE users ADD COLUMN verification_started_at INTEGER;
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;
-- The existing 15 classroom fixtures have no receiving mailbox. This one-time
-- exception uses their original five-second seed window. Inserts always start
-- the clock, including any future registration using the same email suffix.
UPDATE users SET verification_started_at = unixepoch()
WHERE is_teacher = 0 AND NOT (
    created_at BETWEEN 1798753621 AND 1798753625
    AND email LIKE '%@school.test'
    AND EXISTS (SELECT 1 FROM memberships m JOIN classes c ON m.class_id = c.id
        WHERE c.name = '2026 Computer Science' AND m.user_id = users.id)
);

CREATE TRIGGER start_student_verification AFTER INSERT ON users
WHEN NEW.is_teacher = 0
BEGIN
    UPDATE users SET verification_started_at = NEW.created_at WHERE id = NEW.id;
END;

CREATE INDEX pending_students ON users(verification_started_at)
    WHERE is_teacher = 0 AND email_verified_at IS NULL;

-- Both deadlines use the same UTC start. Access checks use this view on every
-- request, even between scheduled cleanups.
CREATE VIEW pending_verification AS
    SELECT id AS user_id, verification_started_at + 30 * 86400 AS freeze_at,
           verification_started_at + 60 * 86400 AS delete_at
    FROM users WHERE is_teacher = 0 AND email_verified_at IS NULL AND verification_started_at IS NOT NULL;

CREATE TABLE verification_links (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issued_at INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX verification_user ON verification_links(user_id, issued_at);
CREATE INDEX verification_expiry ON verification_links(expires_at);

CREATE TRIGGER address_needs_verification AFTER UPDATE OF email ON users
WHEN NEW.email <> OLD.email
BEGIN
    DELETE FROM verification_links WHERE user_id = NEW.id;
    UPDATE users SET email_verified_at = NULL,
        verification_started_at = CASE
          WHEN NEW.is_teacher = 1 OR OLD.verification_started_at IS NULL THEN NULL
          WHEN OLD.email_verified_at IS NOT NULL THEN unixepoch()
          ELSE OLD.verification_started_at END
        WHERE id = NEW.id;
END;

CREATE TRIGGER change_verification_role AFTER UPDATE OF is_teacher ON users
WHEN NEW.is_teacher <> OLD.is_teacher
BEGIN
    DELETE FROM verification_links WHERE user_id = NEW.id;
    UPDATE users SET verification_started_at = CASE WHEN NEW.is_teacher = 0 THEN unixepoch() END
      WHERE id = NEW.id;
END;

CREATE TRIGGER finish_student_verification AFTER UPDATE OF email_verified_at ON users
WHEN NEW.email_verified_at IS NOT NULL AND OLD.email_verified_at IS NULL
BEGIN
    DELETE FROM verification_links WHERE user_id = NEW.id;
    DELETE FROM sessions WHERE user_id = NEW.id AND OLD.verification_started_at + 30 * 86400 <= unixepoch();
END;

-- Use the same site-wide transactional email budget as password recovery.
CREATE TRIGGER count_verification_message AFTER INSERT ON verification_links
BEGIN
    INSERT INTO reset_budget(day, messages) VALUES (date('now'), 1)
    ON CONFLICT(day) DO UPDATE SET messages = messages + 1;
END;
