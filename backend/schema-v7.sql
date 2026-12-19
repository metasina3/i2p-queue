ALTER TABLE queue_events ADD COLUMN actor_session TEXT;
ALTER TABLE queue_events ADD COLUMN faculty_name TEXT;
PRAGMA user_version=7;
