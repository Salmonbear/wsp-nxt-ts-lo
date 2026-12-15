-- One row per speech order. Answers and drafts are JSON text.
CREATE TABLE speeches (
  id TEXT PRIMARY KEY,                 -- random UUID, also the private link
  created_at INTEGER NOT NULL,
  email TEXT NOT NULL,
  answers TEXT NOT NULL,               -- JSON SpeechAnswers
  drafts TEXT NOT NULL DEFAULT '[]',   -- JSON Draft[]
  status TEXT NOT NULL DEFAULT 'preview', -- preview | paid | generating | ready
  stripe_session TEXT,
  paid_at INTEGER,
  revisions_used INTEGER NOT NULL DEFAULT 0,
  gen_started INTEGER                  -- when drafts 2 and 3 started generating (stale after 4 min)
);
CREATE INDEX speeches_created ON speeches (created_at);
