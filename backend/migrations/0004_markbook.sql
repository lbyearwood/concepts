-- Only the latest completed result per activity matters to the markbook.
-- Store it against membership so leaving a class also removes that class's copy.
CREATE TABLE activity_results (
    user_id TEXT NOT NULL,
    class_id TEXT NOT NULL,
    topic TEXT NOT NULL CHECK(topic GLOB '[1-8].[1-9]' OR topic GLOB '[1-8].[1-9][0-9]'),
    activity TEXT NOT NULL CHECK(activity IN ('slides','quiz','test','crossword','mix-match','shoot')),
    score INTEGER NOT NULL CHECK(score >= 0 AND score <= total),
    total INTEGER NOT NULL CHECK(total > 0),
    completed_at INTEGER NOT NULL CHECK(completed_at > 0),
    PRIMARY KEY (class_id, user_id, topic, activity),
    FOREIGN KEY (user_id, class_id) REFERENCES memberships(user_id, class_id) ON DELETE CASCADE
) STRICT;
