CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value BLOB NOT NULL
) STRICT;
CREATE TABLE faculties (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 9999),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    number INTEGER NOT NULL DEFAULT 0 CHECK(number BETWEEN 0 AND 999999999),
    status TEXT NOT NULL DEFAULT 'idle' CHECK(status IN ('idle', 'called', 'presenting')),
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
    can_undo INTEGER NOT NULL DEFAULT 0 CHECK(can_undo IN (0, 1)),
    updated_at INTEGER NOT NULL,
    CHECK((number = 0 AND status = 'idle') OR (number > 0 AND status <> 'idle'))
) STRICT;
CREATE TABLE faculty_credentials (
    faculty_id INTEGER PRIMARY KEY REFERENCES faculties(id),
    lookup BLOB NOT NULL UNIQUE,
    verifier BLOB NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
) STRICT;
CREATE TABLE admin_credentials (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    username TEXT NOT NULL UNIQUE,
    verifier BLOB NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
) STRICT;
CREATE TABLE sessions (
    token BLOB PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('staff', 'admin')),
    faculty_id INTEGER REFERENCES faculties(id),
    credential_version INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    CHECK((role = 'staff') = (faculty_id IS NOT NULL))
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_faculty ON sessions(faculty_id);
CREATE TABLE operations (
    actor TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    fingerprint BLOB NOT NULL,
    result TEXT NOT NULL,
    PRIMARY KEY (actor, operation_id)
) STRICT;
CREATE TABLE queue_events (
    id INTEGER PRIMARY KEY,
    faculty_id INTEGER NOT NULL REFERENCES faculties(id),
    actor TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('next', 'present', 'undo', 'reset')),
    before_number INTEGER NOT NULL,
    before_status TEXT NOT NULL,
    after_number INTEGER NOT NULL,
    after_status TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(faculty_id, revision),
    FOREIGN KEY(actor, operation_id) REFERENCES operations(actor, operation_id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
PRAGMA user_version = 1;
