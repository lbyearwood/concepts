-- One message per existing attempt. Marked attempts already count as read.
ALTER TABLE written_tests ADD COLUMN teacher_read_at INTEGER;
CREATE INDEX unread_tests_by_class ON written_tests (class_id)
    WHERE status='submitted' AND teacher_read_at IS NULL;
