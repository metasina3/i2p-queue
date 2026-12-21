package main

import (
	"encoding/json"
	"testing"
	"time"
)

func TestTimelineEffectiveHistoryAndLocalDay(t *testing.T) {
	s, cfg, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, cfg)
	iran, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		t.Fatal(err)
	}
	day, err := time.ParseInLocation(time.DateOnly, "2026-12-19", iran)
	if err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return day.Add(time.Hour) }
	if _, err := s.db.ExecContext(ctx, "UPDATE faculties SET queue_day=? WHERE id=?", dayKey(s.now()), f.ID); err != nil {
		t.Fatal(err)
	}
	path := "/api/admin/timeline?day=2026-12-19"
	expectStatus(t, request(a, "GET", path, "", "", a.origin), 401)
	expectStatus(t, request(a, "GET", path, staff, "", a.origin), 403)
	expectStatus(t, request(a, "GET", "/api/admin/timeline?day=invalid", admin, "", a.origin), 400)
	sequence := 100
	act := func(action string, when time.Time) {
		t.Helper()
		sequence++
		updated, changed, err := s.mutate(ctx, admin, "admin", "action", f.ID, mutation{OperationID: op(sequence), Revision: f.Revision, Action: action, Confirm: true})
		if err != nil || !changed {
			t.Fatalf("%s: %v, %v", action, changed, err)
		}
		f = updated
		if _, err := s.db.ExecContext(ctx, "UPDATE queue_events SET created_at=?, queue_day=NULL WHERE faculty_id=? AND revision=?", when.Unix(), f.ID, f.Revision); err != nil {
			t.Fatal(err)
		}
	}
	get := func(path string) []timelineTicket {
		t.Helper()
		response := request(a, "GET", path, admin, "", a.origin)
		expectStatus(t, response, 200)
		var tickets []timelineTicket
		if err := json.Unmarshal(response.Body.Bytes(), &tickets); err != nil {
			t.Fatal(err)
		}
		return tickets
	}

	// A ticket called yesterday is not repeated on today's board.
	act("next", day.Add(-time.Minute))
	act("present", day)
	act("next", day.Add(time.Minute))
	act("absent", day.Add(2*time.Minute))
	act("undo", day.Add(3*time.Minute))
	tickets := get(path)
	if len(tickets) != 1 || tickets[0].Number != 2 || tickets[0].Status != "called" || !tickets[0].Current || tickets[0].AttendanceAt != 0 {
		t.Fatalf("undo attendance: %+v", tickets)
	}
	act("present", day.Add(4*time.Minute))
	act("next", day.Add(5*time.Minute))
	act("undo", day.Add(6*time.Minute))
	tickets = get(path)
	if len(tickets) != 1 || tickets[0].Number != 2 || tickets[0].Status != "presenting" || !tickets[0].Current ||
		tickets[0].CalledAt != day.Add(time.Minute).Unix() || tickets[0].AttendanceAt != day.Add(4*time.Minute).Unix() {
		t.Fatalf("undo next: %+v", tickets)
	}
	act("reset", day.Add(7*time.Minute))
	act("next", day.Add(8*time.Minute))
	act("absent", day.Add(9*time.Minute))
	act("next", day.Add(10*time.Minute))
	tickets = get(path)
	if len(tickets) != 3 || tickets[0].Number != 2 || tickets[0].Round != 2 || !tickets[0].Current ||
		tickets[1].Number != 1 || tickets[1].Round != 2 || tickets[1].Status != "absent" ||
		tickets[2].Number != 2 || tickets[2].Round != 1 || tickets[2].Status != "presenting" || tickets[2].Current {
		t.Fatalf("reset history: %+v", tickets)
	}
	yesterday := get("/api/admin/timeline?day=2026-12-18")
	if len(yesterday) != 1 || yesterday[0].Status != "presenting" || yesterday[0].AttendanceAt != day.Unix() {
		t.Fatalf("cross-midnight attendance: %+v", yesterday)
	}
	act("reset", day.Add(11*time.Minute))
	if tickets = get(path); len(tickets) != 3 || tickets[0].Current || tickets[0].Status != "idle" {
		t.Fatalf("reset pending ticket: %+v", tickets)
	}
	// The day ledger has no 100-event or four-ticket truncation.
	for i := 0; i < 105; i++ {
		act("next", day.Add(time.Duration(12+i*2)*time.Minute))
		act("present", day.Add(time.Duration(13+i*2)*time.Minute))
	}
	if tickets = get(path); len(tickets) != 108 || tickets[0].Number != 105 || !tickets[0].Current || tickets[len(tickets)-1].Round != 1 {
		t.Fatalf("complete ledger: %d tickets", len(tickets))
	}
}
