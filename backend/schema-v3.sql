ALTER TABLE faculties ADD COLUMN presentation_room TEXT NOT NULL DEFAULT '' CHECK(length(presentation_room) <= 80);
PRAGMA user_version = 3;
