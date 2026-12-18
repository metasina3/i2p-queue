ALTER TABLE faculty_credentials ADD COLUMN sealed_password BLOB;
ALTER TABLE sessions ADD COLUMN display_id TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN client TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN last_seen INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET display_id=lower(hex(randomblob(16)));
CREATE UNIQUE INDEX sessions_display_id ON sessions(display_id);
CREATE TABLE faculty_invites (
    faculty_id INTEGER PRIMARY KEY REFERENCES faculties(id),
    digest BLOB NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL
) STRICT;
CREATE TABLE access_audit (
    id INTEGER PRIMARY KEY,
    action TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    actor_session TEXT NOT NULL,
    faculty_id INTEGER REFERENCES faculties(id),
    target_session TEXT,
    created_at INTEGER NOT NULL
) STRICT;
PRAGMA user_version = 2;
