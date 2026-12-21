ALTER TABLE faculties ADD COLUMN queue_day TEXT NOT NULL DEFAULT '';
ALTER TABLE faculties ADD COLUMN archived_at INTEGER;
ALTER TABLE queue_events ADD COLUMN queue_day TEXT;
ALTER TABLE queue_events ADD COLUMN presentation_room TEXT;
PRAGMA user_version=9;
