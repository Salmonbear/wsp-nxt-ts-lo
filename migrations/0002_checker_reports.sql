-- Free speech checker: optional "email me my score". Only the email and the score are stored,
-- plus which page it came from. Never the speech text (that stays in the visitor's browser).
CREATE TABLE checker_reports (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  email TEXT NOT NULL,
  score INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'checker'  -- quote page slug, or 'checker' for /wedding-speech-checker
);
CREATE INDEX checker_reports_created ON checker_reports (created_at);
