CREATE TABLE faculties_new (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 9999),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    number INTEGER NOT NULL DEFAULT 0 CHECK(number BETWEEN 0 AND 999999999),
    status TEXT NOT NULL DEFAULT 'idle' CHECK(status IN ('idle', 'called', 'presenting', 'absent')),
    revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
    can_undo INTEGER NOT NULL DEFAULT 0 CHECK(can_undo IN (0, 1)),
    updated_at INTEGER NOT NULL,
    presentation_room TEXT NOT NULL DEFAULT '' CHECK(length(presentation_room) <= 80),
    call_revision INTEGER NOT NULL DEFAULT 0 CHECK(call_revision BETWEEN 0 AND revision),
    CHECK((number = 0 AND status = 'idle') OR (number > 0 AND status <> 'idle'))
) STRICT;
INSERT INTO faculties_new(id,name,position,active,number,status,revision,can_undo,updated_at,presentation_room)
    SELECT id,name,position,active,number,status,revision,can_undo,updated_at,presentation_room FROM faculties;
DROP TABLE faculties;
ALTER TABLE faculties_new RENAME TO faculties;

CREATE TABLE queue_events_new (
    id INTEGER PRIMARY KEY,
    faculty_id INTEGER NOT NULL REFERENCES faculties(id),
    actor TEXT NOT NULL,
    operation_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('next', 'present', 'absent', 'undo', 'reset')),
    before_number INTEGER NOT NULL,
    before_status TEXT NOT NULL,
    after_number INTEGER NOT NULL,
    after_status TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(faculty_id, revision),
    FOREIGN KEY(actor, operation_id) REFERENCES operations(actor, operation_id) DEFERRABLE INITIALLY DEFERRED
) STRICT;
INSERT INTO queue_events_new SELECT * FROM queue_events;
DROP TABLE queue_events;
ALTER TABLE queue_events_new RENAME TO queue_events;
PRAGMA user_version = 4;
