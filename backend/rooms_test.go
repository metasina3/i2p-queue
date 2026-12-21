package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestPresentationRoomValidation(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  string
		valid bool
	}{
		{"", "", true}, {" \u00a0  ", "", true}, {" اتاق  ", "", true},
		{"  اتاق ۰۰۷  ", "اتاق ۰۰۷", true}, {"آمفی‌تئاتر", "آمفی‌تئاتر", true},
		{"LAB-A/007 (شرق)", "LAB-A/007 (شرق)", true},
		{"<b>Room 01</b>", "<b>Room 01</b>", true},
		{strings.Repeat("آ", 80), strings.Repeat("آ", 80), true},
		{strings.Repeat("آ", 81), "", false}, {"\tاتاق", "", false},
		{"اتاق\x00", "", false}, {"اتاق\u2028دیگر", "", false}, {"اتاق\u202e12", "", false},
	} {
		got, err := normalizePresentationRoom(tc.input)
		if (err == nil) != tc.valid || got != tc.want {
			t.Errorf("normalize room %q => %q, %v", tc.input, got, err)
		}
	}
}

func TestPresentationRoomHTTPContract(t *testing.T) {
	s, cfg, admin := setupStore(t)
	a := accessServer(t, s, cfg)
	call := func(method, path, token string, payload any, status int) *faculty {
		t.Helper()
		body := ""
		if payload != nil {
			encoded, err := json.Marshal(payload)
			if err != nil {
				t.Fatal(err)
			}
			body = string(encoded)
		}
		w := request(a, method, path, token, body, a.origin)
		expectStatus(t, w, status)
		f := new(faculty)
		if status == 200 && json.Unmarshal(w.Body.Bytes(), f) != nil {
			t.Fatal("invalid faculty response")
		}
		return f
	}
	const path = "/api/admin/faculties"
	var input = map[string]any{"operation_id": op(1), "expected_revision": 0, "name": "آزمایشی", "position": 1,
		"password": staffPassword, "presentation_room": nil}
	call("POST", path, "", input, 401)
	input["presentation_room"] = strings.Repeat("آ", 81)
	call("POST", path, admin, input, 400)
	input["presentation_room"] = nil
	f := call("POST", path, admin, input, 200)
	if f.ID < 1 || f.PresentationRoom != "" {
		t.Fatal("null create should start without a room")
	}
	staff, err := s.login(t.Context(), "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	const label = "<b>Room 007</b>"
	editPath := fmt.Sprintf("%s/%d", path, f.ID)
	patch := map[string]any{"operation_id": op(2), "expected_revision": f.Revision, "name": f.Name, "position": f.Position, "presentation_room": " " + label + " "}
	call("POST", path, staff, input, 403)
	call("PATCH", editPath, staff, patch, 403)
	call("POST", "/api/staff/actions", staff, map[string]any{"operation_id": op(8), "expected_revision": f.Revision, "action": "next", "presentation_room": label}, 403)
	f = call("PATCH", editPath, admin, patch, 200)
	if f.PresentationRoom != label {
		t.Fatal("room not returned after edit")
	}
	if replay := call("PATCH", editPath, admin, patch, 200); *replay != *f {
		t.Fatal("room edit replay changed the result")
	}
	patch["presentation_room"] = "اتاق تازه"
	call("PATCH", editPath, admin, patch, 409)
	for _, view := range []struct{ path, token string }{{"/api/public/state", ""}, {"/api/staff/state", staff}, {path, admin}} {
		w := request(a, "GET", view.path, view.token, "", a.origin)
		expectStatus(t, w, 200)
		var rows []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil || len(rows) != 1 || rows[0]["presentation_room"] != label {
			t.Fatal("room missing from state", view.path, err)
		}
		if view.path == "/api/public/state" {
			const fields = "faculty_id name position number status revision presentation_room"
			for k := range rows[0] {
				if !strings.Contains(" "+fields+" ", " "+k+" ") {
					t.Fatal("unexpected public field", k)
				}
			}
		}
	}
	for i, room := range []any{nil, "omitted", "اتاق  ", "  "} {
		patch["operation_id"], patch["expected_revision"] = op(10+i), f.Revision
		if room == "omitted" {
			delete(patch, "presentation_room")
		} else {
			patch["presentation_room"] = room
		}
		f = call("PATCH", editPath, admin, patch, 200)
		want := ""
		if i < 2 {
			want = label
		}
		if f.PresentationRoom != want {
			t.Fatal("unexpected room after optional edit", i)
		}
	}
}

func TestRoomMigrationAndConcurrentQueueWrite(t *testing.T) {
	s, cfg, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	before, _, err := s.mutate(ctx, staff, "staff", "action", 0, mutation{OperationID: op(2), Revision: f.Revision, Action: "next"})
	if err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, cfg)
	w := request(a, "POST", fmt.Sprintf("/api/admin/faculties/%d/invite", f.ID), admin, "", a.origin)
	expectStatus(t, w, 200)
	var invite struct {
		Link string `json:"link"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &invite); err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(invite.Link)
	if err != nil {
		t.Fatal(err)
	}
	// Recreate the v2 schema with genuine credentials, operations, sessions and invite rows.
	if _, err := s.db.ExecContext(ctx, "ALTER TABLE faculty_invites DROP COLUMN sealed_bearer; ALTER TABLE faculties DROP COLUMN presentation_room; ALTER TABLE faculties DROP COLUMN call_revision; DROP TABLE display_palette; ALTER TABLE queue_events DROP COLUMN actor_session; ALTER TABLE queue_events DROP COLUMN faculty_name; ALTER TABLE faculties DROP COLUMN queue_day; ALTER TABLE faculties DROP COLUMN archived_at; ALTER TABLE queue_events DROP COLUMN queue_day; ALTER TABLE queue_events DROP COLUMN presentation_room; DROP TABLE public_qr; PRAGMA user_version=2"); err != nil {
		t.Fatal(err)
	}
	if err := s.db.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = openStore(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	var version int
	if err := s.db.QueryRow("PRAGMA user_version").Scan(&version); err != nil || version != 10 {
		t.Fatal("schema migration missing", version, err)
	}
	migrated, err := readFaculty(s.db.QueryRow("SELECT "+facultyFields+" FROM faculties WHERE id=?", f.ID))
	if err != nil || migrated.CallRevision != 0 || migrated.Number != before.Number || migrated.Status != before.Status || migrated.Revision != before.Revision || migrated.ID != before.ID || migrated.Name != before.Name || migrated.CanUndo != before.CanUndo {
		t.Fatal("migration changed queue or existing metadata", err)
	}
	a = accessServer(t, s, cfg)
	expectStatus(t, request(a, "POST", "/api/staff/password/reveal", staff, "", a.origin), 200)
	expectStatus(t, request(a, "POST", fmt.Sprintf("/api/admin/faculties/%d/invite/show", f.ID), admin, "", a.origin), 409)
	legacyReplay, changed, err := s.mutate(ctx, admin, "admin", "create", 0, mutation{OperationID: op(1), Name: f.Name, Position: f.Position, Password: staffPassword})
	if err != nil || changed || legacyReplay != f {
		t.Fatal("pre-migration operation no longer replays", err)
	}

	label := "سالن شماره ۰۰۷"
	edit := mutation{OperationID: op(3), Revision: before.Revision, Name: f.Name, Position: f.Position, PresentationRoom: &label}
	present := mutation{OperationID: op(4), Revision: before.Revision, Action: "present"}
	var editErr, presentErr error
	var wg sync.WaitGroup
	wg.Go(func() { _, _, editErr = s.mutate(ctx, admin, "admin", "edit", f.ID, edit) })
	wg.Go(func() { _, _, presentErr = s.mutate(ctx, staff, "staff", "action", 0, present) })
	wg.Wait()
	switch {
	case editErr == nil && presentErr == errConflict:
		present.Revision++
		_, _, err = s.mutate(ctx, staff, "staff", "action", 0, present)
	case presentErr == nil && editErr == errConflict:
		edit.Revision++
		_, _, err = s.mutate(ctx, admin, "admin", "edit", f.ID, edit)
	default:
		t.Fatalf("expected one commit and one conflict, got %v and %v", editErr, presentErr)
	}
	if err != nil {
		t.Fatal(err)
	}
	current, err := readFaculty(s.db.QueryRow("SELECT "+facultyFields+" FROM faculties WHERE id=?", f.ID))
	if err != nil || current.PresentationRoom != label || current.Status != "presenting" || current.Number != before.Number || !current.CanUndo {
		t.Fatal("concurrent edit lost queue or room state", current, err)
	}
	var events int
	if err := s.db.QueryRow("SELECT count(*) FROM queue_events").Scan(&events); err != nil || events != 2 {
		t.Fatal("room edit added a queue event", events, err)
	}
	expectStatus(t, request(a, "GET", "/api/staff/state", staff, "", a.origin), 200)
	payload, err := json.Marshal(map[string]string{"invite": strings.TrimPrefix(u.Fragment, "invite=")})
	if err != nil {
		t.Fatal(err)
	}
	expectStatus(t, request(a, "POST", "/api/auth/staff/invite", "", string(payload), a.origin), http.StatusNoContent)
	cfg.dbPath = filepath.Join(t.TempDir(), "restored.db")
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", cfg.dbPath); err != nil {
		t.Fatal(err)
	}
	restored, err := openStore(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.db.Close()
	recovered, err := readFaculty(restored.db.QueryRow("SELECT "+facultyFields+" FROM faculties WHERE id=?", f.ID))
	if err != nil || recovered != current {
		t.Fatal("restore lost room or queue state", err)
	}
}
