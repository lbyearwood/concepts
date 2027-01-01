-- Expand the activity constraint in one D1 migration. Copy all marks with
-- their original timestamps and membership keys before swapping tables.
CREATE TABLE activity_results_next (
    user_id TEXT NOT NULL,
    class_id TEXT NOT NULL,
    topic TEXT NOT NULL CHECK(topic GLOB '[1-8].[1-9]' OR topic GLOB '[1-8].[1-9][0-9]'),
    activity TEXT NOT NULL CHECK(activity IN ('slides','quiz','test','crossword','mix-match','shoot','wordsearch')),
    score INTEGER NOT NULL CHECK(score >= 0 AND score <= total),
    total INTEGER NOT NULL CHECK(total > 0),
    completed_at INTEGER NOT NULL CHECK(completed_at > 0),
    PRIMARY KEY (class_id, user_id, topic, activity),
    FOREIGN KEY (user_id, class_id) REFERENCES memberships(user_id, class_id) ON DELETE CASCADE
) STRICT;

INSERT INTO activity_results_next (user_id, class_id, topic, activity, score, total, completed_at)
SELECT user_id, class_id, topic, activity, score, total, completed_at FROM activity_results;
DROP TABLE activity_results;
ALTER TABLE activity_results_next RENAME TO activity_results;
