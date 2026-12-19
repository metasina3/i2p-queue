CREATE TABLE display_palette (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    revision INTEGER NOT NULL CHECK(revision > 0),
    idle TEXT NOT NULL,
    called TEXT NOT NULL,
    presenting TEXT NOT NULL,
    absent TEXT NOT NULL
) STRICT;
INSERT INTO display_palette VALUES (1, 1, '#e3e8e5', '#b34137', '#2a704e', '#743b52');
PRAGMA user_version = 5;
