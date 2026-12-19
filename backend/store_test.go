package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
)

const testPassword = "synthetic-testing-only"
const staffPassword = "340271"

func setupStore(t *testing.T) (*store, config, string) {
	t.Helper()
	ctx := context.Background()
	t.Setenv("ADMIN_USERNAME", "qa-admin")
	t.Setenv("ADMIN_PASSWORD", testPassword)
	c := config{dbPath: filepath.Join(t.TempDir(), "queue.db"), staffKey: bytes.Repeat([]byte{9}, 32), encryptionKey: bytes.Repeat([]byte{7}, 32)}
	s, err := openStore(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.db.Close() })
	token, err := s.login(ctx, "admin", "qa-admin", testPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	return s, c, token
}

func op(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012x", n) }

func createFaculty(t *testing.T, s *store, token string, n int, password string) faculty {
	t.Helper()
	f, changed, err := s.mutate(context.Background(), token, "admin", "create", 0,
		mutation{OperationID: op(n), Name: fmt.Sprintf("دانشکده %d", n), Position: n, Password: password})
	if err != nil || !changed {
		t.Fatalf("create: changed=%v err=%v", changed, err)
	}
	return f
}

func TestQueueConcurrencyReplayUndoAndRestore(t *testing.T) {
	s, c, admin := setupStore(t)
	ctx := context.Background()
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	results := make(chan error, 12)
	for i := 10; i < 22; i++ {
		wg.Go(func() {
			_, _, err := s.mutate(ctx, staff, "staff", "action", 0, mutation{OperationID: op(i), Revision: f.Revision, Action: "next"})
			results <- err
		})
	}
	wg.Wait()
	close(results)
	winners := 0
	for err := range results {
		switch err {
		case nil:
			winners++
		case errConflict:
		default:
			t.Fatal(err)
		}
	}
	if winners != 1 {
		t.Fatalf("committed %d concurrent changes", winners)
	}
	var winner string
	if err := s.db.QueryRow("SELECT operation_id FROM queue_events").Scan(&winner); err != nil {
		t.Fatal(err)
	}
	present := mutation{OperationID: op(30), Revision: 2, Action: "present"}
	at, changed, err := s.mutate(ctx, staff, "staff", "action", 0, present)
	if err != nil || !changed || at.Number != 1 || at.Status != "presenting" {
		t.Fatalf("present: %v %v %v", at, changed, err)
	}
	first, changed, err := s.mutate(ctx, staff, "staff", "action", 0,
		mutation{OperationID: winner, Revision: f.Revision, Action: "next"})
	if err != nil || changed || first.Status != "called" || first.Number != 1 || first.Revision != 2 {
		t.Fatalf("replayed result: %v %v %v", first, changed, err)
	}
	undo := mutation{OperationID: op(31), Revision: at.Revision, Action: "undo"}
	at, _, err = s.mutate(ctx, staff, "staff", "action", 0, undo)
	if err != nil || at.Status != "called" || at.Number != 1 || at.CanUndo {
		t.Fatalf("undo: %v %v", at, err)
	}
	reset := mutation{OperationID: op(32), Revision: at.Revision, Action: "reset", Confirm: true}
	if _, _, err := s.mutate(ctx, staff, "staff", "action", 0, reset); err != errForbidden {
		t.Fatalf("staff reset: %v", err)
	}

	backup := filepath.Join(t.TempDir(), "restored.db")
	if _, err := s.db.Exec("VACUUM INTO ?", backup); err != nil {
		t.Fatal(err)
	}
	c.dbPath = backup
	t.Setenv("ADMIN_PASSWORD", "changed-environment-only")
	restored, err := openStore(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer restored.db.Close()
	faculties, err := faculties(ctx, restored.db, "")
	if err != nil || len(faculties) != 1 || faculties[0] != at {
		t.Fatalf("restored: %v %v", faculties, err)
	}
	if _, err := restored.login(ctx, "admin", "qa-admin", testPassword, sessionClient{}); err != nil {
		t.Fatal("restart overwrote persistent admin credential", err)
	}
	if _, err := authenticate(ctx, restored.db, admin, "admin"); err != nil {
		t.Fatal("restored database lost the session", err)
	}
	if err := restored.rotateAdmin(ctx, "qa-owner", "synthetic-new-admin-password"); err != nil {
		t.Fatal(err)
	}
	if _, err := authenticate(ctx, restored.db, admin, "admin"); !errors.Is(err, errAuth) {
		t.Fatal("rotation did not invalidate session", err)
	}
}

func TestFacultyScopeAndRevocation(t *testing.T) {
	s, _, admin := setupStore(t)
	ctx := context.Background()
	first := createFaculty(t, s, admin, 1, staffPassword)
	second := createFaculty(t, s, admin, 2, "340272")
	token, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.mutate(ctx, token, "admin", "action", second.ID, mutation{OperationID: op(3), Revision: 1, Action: "next"}); err != errForbidden {
		t.Fatalf("role check: %v", err)
	}
	at, _, err := s.mutate(ctx, token, "staff", "action", second.ID, mutation{OperationID: op(4), Revision: 1, Action: "next"})
	if err != nil || at.ID != first.ID {
		t.Fatalf("staff identity did not determine faculty: %v %v", at, err)
	}
	disabled := false
	_, _, err = s.mutate(ctx, admin, "admin", "edit", first.ID, mutation{OperationID: op(5), Revision: at.Revision, Name: at.Name, Position: at.Position, Active: &disabled, Confirm: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := authenticate(ctx, s.db, token, "staff"); err != errAuth {
		t.Fatal("disabled faculty kept session", err)
	}
	if _, err := s.login(ctx, "staff", "", staffPassword, sessionClient{}); err != errAuth {
		t.Fatal("disabled faculty could log in", err)
	}
	_, _, err = s.mutate(ctx, admin, "admin", "password", second.ID, mutation{OperationID: op(6), Revision: second.Revision, Password: staffPassword})
	if err != errDuplicate {
		t.Fatal("duplicate credential", err)
	}
}

func TestRuntimeConfig(t *testing.T) {
	t.Setenv("PUBLIC_ORIGIN", "https://queue.example.test:8443")
	t.Setenv("FACULTY_PASSWORD_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	t.Setenv("STAFF_LOOKUP_KEY", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	for _, tc := range []struct {
		input, prefix string
		valid         bool
	}{
		{"", "/queue", true}, {"/", "", true}, {"/event/rooms/", "/event/rooms", true},
		{"/foo//", "", false}, {"/../queue", "", false}, {"/a%2fb", "", false},
		{"https://example.test/a", "", false}, {"/a?b", "", false},
	} {
		t.Setenv("BASE_PATH", tc.input)
		got, err := runtimeConfig()
		if (err == nil) != tc.valid || (tc.valid && got.prefix != tc.prefix) {
			t.Errorf("%q => %q, %v", tc.input, got.prefix, err)
		}
	}
}

func TestFailedBootstrapLeavesDatabaseRecoverable(t *testing.T) {
	ctx := context.Background()
	c := config{dbPath: filepath.Join(t.TempDir(), "queue.db"), staffKey: bytes.Repeat([]byte{8}, 32), encryptionKey: bytes.Repeat([]byte{7}, 32)}
	t.Setenv("ADMIN_USERNAME", "")
	t.Setenv("ADMIN_PASSWORD", "")
	if db, err := openStore(ctx, c); err == nil {
		db.db.Close()
		t.Fatal("bootstrap succeeded with missing credentials")
	}
	t.Setenv("ADMIN_USERNAME", "qa-admin")
	t.Setenv("ADMIN_PASSWORD", testPassword)
	s, err := openStore(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	s.db.Close()
	c.staffKey = bytes.Repeat([]byte{7}, 32)
	if db, err := openStore(ctx, c); err == nil {
		db.db.Close()
		t.Fatal("accepted incorrect key for existing DB")
	}
}

func TestAttendanceBlocksNextAcrossStaffSessions(t *testing.T) {
	s, _, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	first, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	run := func(token, action string, revision int64, id int, confirm bool) (faculty, bool, error) {
		return s.mutate(ctx, token, "staff", "action", 0, mutation{OperationID: op(id), Revision: revision, Action: action, Confirm: confirm})
	}

	if _, _, err := run(first, "absent", f.Revision, 20, false); err != errAction {
		t.Fatalf("idle attendance: %v", err)
	}
	called, _, err := run(first, "next", f.Revision, 21, false)
	if err != nil || called.Number != 1 || called.CallRevision != called.Revision {
		t.Fatalf("first call: %+v %v", called, err)
	}
	if _, _, err := run(second, "next", called.Revision, 22, true); err != errAttendance {
		t.Fatalf("duplicate call: %v", err)
	}

	var absent faculty
	var absentErr, nextErr error
	var wg sync.WaitGroup
	wg.Go(func() { absent, _, absentErr = run(first, "absent", called.Revision, 23, false) })
	wg.Go(func() { _, _, nextErr = run(second, "next", called.Revision, 24, true) })
	wg.Wait()
	if absentErr != nil || absent.Status != "absent" || absent.Number != 1 || absent.CallRevision != called.CallRevision || (nextErr != errAttendance && nextErr != errConflict) {
		t.Fatalf("racing attendance and next: %+v %v %v", absent, absentErr, nextErr)
	}
	if replay, changed, err := run(second, "absent", called.Revision, 23, false); err != nil || changed || replay != absent {
		t.Fatalf("cross-session replay: %+v %v %v", replay, changed, err)
	}
	if _, _, err := run(first, "present", absent.Revision, 25, false); err != errAction {
		t.Fatalf("settled attendance changed directly: %v", err)
	}

	reopened, _, err := run(first, "undo", absent.Revision, 26, false)
	if err != nil || reopened.Status != "called" || reopened.Number != 1 || reopened.CallRevision != called.CallRevision {
		t.Fatalf("undo absent: %+v %v", reopened, err)
	}
	if _, _, err := run(second, "next", reopened.Revision, 27, true); err != errAttendance {
		t.Fatalf("after undo: %v", err)
	}
	present, _, err := run(second, "present", reopened.Revision, 28, false)
	if err != nil || present.Status != "presenting" || present.Number != 1 || present.CallRevision != called.CallRevision {
		t.Fatalf("present: %+v %v", present, err)
	}
	if _, _, err := run(second, "next", present.Revision, 29, false); err != errAction {
		t.Fatalf("unconfirmed next: %v", err)
	}
	next, _, err := run(second, "next", present.Revision, 30, true)
	if err != nil || next.Status != "called" || next.Number != 2 || next.CallRevision != next.Revision {
		t.Fatalf("confirmed next: %+v %v", next, err)
	}

	var checks [2]error
	wg.Go(func() { _, _, checks[0] = run(first, "present", next.Revision, 31, false) })
	wg.Go(func() { _, _, checks[1] = run(second, "absent", next.Revision, 32, false) })
	wg.Wait()
	if !((checks[0] == nil && checks[1] == errConflict) || (checks[1] == nil && checks[0] == errConflict)) {
		t.Fatalf("concurrent attendance disagreed: %v", checks)
	}
	settled, err := readFaculty(s.db.QueryRow("SELECT "+facultyFields+" FROM faculties WHERE id=?", f.ID))
	if err != nil || settled.Number != 2 || settled.CallRevision != next.CallRevision || settled.Revision != next.Revision+1 {
		t.Fatalf("attendance race changed the call: %+v %v", settled, err)
	}
}

func TestNewStaffPINValidation(t *testing.T) {
	s, _, admin := setupStore(t)
	ctx := t.Context()
	for i, value := range []string{"12345", "1234567", "abcdef", "12345a", "123 45", "legacy-long-password", "۱۲۳۴۵۶"} {
		_, _, err := s.mutate(ctx, admin, "admin", "create", 0, mutation{OperationID: op(30 + i), Name: "Invalid PIN", Position: 1, Password: value})
		if err != errInvalid {
			t.Fatalf("invalid PIN accepted: %v", err)
		}
	}
	f := createFaculty(t, s, admin, 1, "071935")
	if _, err := s.login(ctx, "staff", "", "071935", sessionClient{}); err != nil {
		t.Fatal("leading-zero PIN did not authenticate", err)
	}
	if _, err := s.login(ctx, "staff", "", "71935", sessionClient{}); err != errAuth {
		t.Fatal("shortened PIN authenticated", err)
	}
	var hash []byte
	if err := s.db.QueryRow("SELECT verifier FROM faculty_credentials WHERE faculty_id=?", f.ID).Scan(&hash); err != nil {
		t.Fatal(err)
	}
	plainHash, err := s.derive(ctx, "071935", hash[:saltSize])
	if err != nil || bytes.Equal(plainHash, hash[saltSize:]) {
		t.Fatal("PIN verifier was not keyed", err)
	}
	if err := s.rotateAdmin(ctx, "qa-admin", "071935"); err != errInvalid {
		t.Fatal("short admin password accepted", err)
	}
}
