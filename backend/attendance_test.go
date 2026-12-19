package main

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"testing"
)

func TestAbsenceIsPrivateAndHistorySurvivesRestore(t *testing.T) {
	s, cfg, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	p, err := authenticate(ctx, s.db, staff, "staff")
	if err != nil {
		t.Fatal(err)
	}
	called, _, err := s.mutate(ctx, staff, "staff", "action", 0, mutation{OperationID: op(2), Revision: f.Revision, Action: "next"})
	if err != nil {
		t.Fatal(err)
	}
	noShow := mutation{OperationID: op(3), Revision: called.Revision, Action: "absent"}
	absent, changed, err := s.mutate(ctx, staff, "staff", "action", 0, noShow)
	if err != nil || !changed || absent.Status != "absent" {
		t.Fatalf("register absence: %+v %v %v", absent, changed, err)
	}

	a := accessServer(t, s, cfg)
	assertPublic := func(initial publicFaculty) {
		t.Helper()
		if initial.Status != "called" || initial.Number != called.Number || initial.CallRevision != called.CallRevision {
			t.Fatalf("public state leaked attendance or changed the call: %+v", initial)
		}
	}
	public, err := a.snapshot(ctx, "", "public")
	if err != nil {
		t.Fatal(err)
	}
	assertPublic(public.Faculties.([]publicFaculty)[0])
	response := request(a, "GET", "/api/public/state", "", "", a.origin)
	expectStatus(t, response, 200)
	var rows []publicFaculty
	if err := json.Unmarshal(response.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	assertPublic(rows[0])
	private, err := a.snapshot(ctx, staff, "staff")
	if err != nil || private.Faculties.([]faculty)[0] != absent {
		t.Fatalf("staff lost attendance: %+v %v", private, err)
	}
	expectStatus(t, request(a, "GET", "/api/admin/events", staff, "", a.origin), 403)

	if _, _, err := s.mutate(ctx, admin, "admin", "edit", f.ID, mutation{OperationID: op(4), Revision: absent.Revision, Name: "دانشکده تغییر نام یافته", Position: 1}); err != nil {
		t.Fatal(err)
	}
	undo, _, err := s.mutate(ctx, admin, "admin", "action", f.ID, mutation{OperationID: op(5), Revision: absent.Revision + 1, Action: "undo"})
	if err != nil || undo.Status != "called" || undo.CallRevision != called.CallRevision {
		t.Fatalf("undo: %+v %v", undo, err)
	}
	if replay, changed, err := s.mutate(ctx, staff, "staff", "action", 0, noShow); err != nil || changed || replay != absent {
		t.Fatalf("idempotent absence: %+v %v %v", replay, changed, err)
	}

	cfg.dbPath = filepath.Join(t.TempDir(), "backup.db")
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", cfg.dbPath); err != nil {
		t.Fatal(err)
	}
	restored, err := openStore(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.db.Close()
	a = accessServer(t, restored, cfg)
	response = request(a, "GET", "/api/admin/events", admin, "", a.origin)
	expectStatus(t, response, 200)
	var events []event
	if err := json.Unmarshal(response.Body.Bytes(), &events); err != nil {
		t.Fatal(err)
	}
	if len(events) != 3 || events[0].Action != "undo" || events[0].BeforeStatus != "absent" || events[0].Status != "called" {
		t.Fatalf("unexpected history: %+v", events)
	}
	record := events[1]
	if record.FacultyID != f.ID || record.Name != f.Name || record.Actor != fmt.Sprintf("staff:%d", f.ID) ||
		record.ActorSession != p.SessionID || record.OperationID != noShow.OperationID || record.Action != "absent" ||
		record.BeforeNumber != 1 || record.Number != 1 || record.BeforeStatus != "called" || record.Status != "absent" ||
		record.Revision != absent.Revision || record.Timestamp <= 0 {
		t.Fatalf("loss of absence audit data: %+v", record)
	}
}
