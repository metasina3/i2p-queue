package main

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func TestDisplayPaletteAuthorizationValidationAndRestore(t *testing.T) {
	s, cfg, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, cfg)
	const path = "/api/admin/display"
	const input = `{"idle":"#FFFFFF","called":"#09242D","presenting":"#969000","absent":"#000000","expected_revision":1}`
	expectStatus(t, request(a, "GET", path, admin, "", a.origin), 200)
	expectStatus(t, request(a, "GET", path, staff, "", a.origin), 403)
	expectStatus(t, request(a, "PUT", path, staff, input, a.origin), 403)
	expectStatus(t, request(a, "PUT", path, admin, input, "https://other.invalid"), 403)
	for _, bad := range []string{"red", "#123", "#00000000", "#12345g", " #ffffff", "#ffffff;"} {
		expectStatus(t, request(a, "PUT", path, admin, strings.Replace(input, "#FFFFFF", bad, 1), a.origin), 400)
	}
	expectStatus(t, request(a, "PUT", path, admin, strings.Replace(input, `"absent":"#000000",`, "", 1), a.origin), 400)
	w := request(a, "PUT", path, admin, input, a.origin)
	expectStatus(t, w, 200)
	var saved displayPalette
	if err := json.Unmarshal(w.Body.Bytes(), &saved); err != nil || saved.Revision != 2 || saved.Idle != "#ffffff" {
		t.Fatalf("unexpected palette: %+v %v", saved, err)
	}
	replay := request(a, "PUT", path, admin, input, a.origin)
	expectStatus(t, replay, 200)
	if replay.Body.String() != w.Body.String() {
		t.Fatal("palette replay changed the revision")
	}
	expectStatus(t, request(a, "PUT", path, admin, strings.Replace(input, "#FFFFFF", "#123456", 1), a.origin), 409)
	for _, scope := range []struct{ role, token string }{{"staff", staff}, {"admin", admin}, {"public", ""}} {
		packet, err := a.snapshot(ctx, scope.token, scope.role)
		if err != nil || packet.Palette != saved {
			t.Fatalf("%s snapshot lost palette: %+v %v", scope.role, packet, err)
		}
	}
	current, err := readFaculty(s.db.QueryRow("SELECT "+facultyFields+" FROM faculties WHERE id=?", f.ID))
	if err != nil || current != f {
		t.Fatalf("palette changed queue: %+v %v", current, err)
	}
	cfg.dbPath = filepath.Join(t.TempDir(), "restored.db")
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", cfg.dbPath); err != nil {
		t.Fatal(err)
	}
	restored, err := openStore(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.db.Close()
	p, err := readPalette(ctx, restored.db)
	if err != nil || p != saved {
		t.Fatalf("palette restore: %+v %v", p, err)
	}
	var enabled int
	if err := restored.db.QueryRow("PRAGMA foreign_keys").Scan(&enabled); err != nil || enabled != 1 {
		t.Fatalf("foreign key enforcement disabled: %d %v", enabled, err)
	}
}

func TestNewDisplayDefaultsPreserveSavedPalettes(t *testing.T) {
	s, cfg, _ := setupStore(t)
	ctx := t.Context()
	p, err := readPalette(ctx, s.db)
	if err != nil || p.Called != "#b95b11" || p.Presenting != "#2d679c" {
		t.Fatalf("new defaults: %+v %v", p, err)
	}

	for _, revision := range []int{1, 2} {
		if _, err := s.db.ExecContext(ctx, "UPDATE display_palette SET called='#b34137', presenting='#2a704e', revision=?; ALTER TABLE faculty_invites DROP COLUMN sealed_bearer; ALTER TABLE queue_events DROP COLUMN actor_session; ALTER TABLE queue_events DROP COLUMN faculty_name; ALTER TABLE faculties DROP COLUMN queue_day; ALTER TABLE faculties DROP COLUMN archived_at; ALTER TABLE queue_events DROP COLUMN queue_day; ALTER TABLE queue_events DROP COLUMN presentation_room; DROP TABLE public_qr; PRAGMA user_version=5", revision); err != nil {
			t.Fatal(err)
		}
		upgraded, err := openStore(ctx, cfg)
		if err != nil {
			t.Fatal(err)
		}
		migrated, err := readPalette(ctx, upgraded.db)
		upgraded.db.Close()
		if err != nil {
			t.Fatal(err)
		}
		if revision == 1 && migrated.stateColors != p.stateColors {
			t.Fatalf("untouched palette did not adopt new defaults: %+v", migrated)
		}
		if revision == 2 && (migrated.Called != "#b34137" || migrated.Presenting != "#2a704e" || migrated.Revision != 2) {
			t.Fatalf("migration changed saved palette: %+v", migrated)
		}
	}
}
