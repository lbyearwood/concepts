-- An attempt belongs to the assigning class. Removing membership removes its scripts too.
CREATE TABLE written_tests (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    class_id TEXT NOT NULL,
    topic TEXT NOT NULL CHECK(topic='1.1'),
    status TEXT NOT NULL DEFAULT 'ready' CHECK(status IN ('ready','active','submitted','marked')),
    plan TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0 CHECK(position BETWEEN 0 AND 4),
    ticket TEXT,
    answers TEXT NOT NULL DEFAULT '[]',
    voids TEXT NOT NULL DEFAULT '[]',
    marking_ticket TEXT,
    awarded TEXT,
    score INTEGER CHECK(score BETWEEN 0 AND 12),
    assigned_at INTEGER NOT NULL,
    submitted_at INTEGER,
    approved_at INTEGER,
    marked_at INTEGER,
    FOREIGN KEY (user_id, class_id) REFERENCES memberships(user_id, class_id) ON DELETE CASCADE
) STRICT;

CREATE UNIQUE INDEX one_current_test ON written_tests (class_id, user_id, topic) WHERE status <> 'marked';
CREATE INDEX tests_by_student ON written_tests (user_id, class_id, topic, marked_at);
CREATE INDEX tests_by_class ON written_tests (class_id, topic, user_id);

-- One budget across teachers, including unsuccessful calls. No pupil data here.
CREATE TABLE test_ai_budget (
    day TEXT PRIMARY KEY NOT NULL,
    calls INTEGER NOT NULL CHECK(calls BETWEEN 1 AND 35),
    reserved INTEGER NOT NULL CHECK(reserved BETWEEN 1 AND 8500)
) STRICT;

-- Release the approved result and make the student's message visible in the same transaction.
CREATE TRIGGER release_written_test AFTER UPDATE OF status ON written_tests
WHEN NEW.status = 'marked' AND OLD.status = 'submitted'
BEGIN
    INSERT INTO activity_results (user_id, class_id, topic, activity, score, total, completed_at)
    VALUES (NEW.user_id, NEW.class_id, NEW.topic, 'test', NEW.score, 12, NEW.marked_at)
    ON CONFLICT(class_id,user_id,topic,activity) DO UPDATE SET
        score=excluded.score, total=excluded.total, completed_at=excluded.completed_at;
END;
