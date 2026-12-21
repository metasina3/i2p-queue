package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/xuri/excelize/v2"
)

func TestTehranDaysArchiveAndDiagnosticBackup(t *testing.T) {
	s, c, admin := setupStore(t)
	ctx := t.Context()
	now := time.Date(2026, 1, 1, 23, 59, 0, 0, tehran)
	s.now = func() time.Time { return now }
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, c)
	action := func(number int, action string) {
		t.Helper()
		var err error
		f, _, err = s.mutate(ctx, staff, "staff", "action", 0, mutation{OperationID: op(number), Revision: f.Revision, Action: action, Confirm: true})
		if err != nil {
			t.Fatalf("%s: %v", action, err)
		}
	}
	action(2, "next")
	oldRev := f.Revision
	now = now.Add(time.Minute)
	expectStatus(t, request(a, "POST", "/api/staff/actions", staff, fmt.Sprintf(`{"operation_id":"%s","expected_revision":%d,"action":"absent"}`, op(3), oldRev), a.origin), 409)
	state, err := a.snapshot(ctx, "", "public")
	if err != nil {
		t.Fatal(err)
	}
	row := state.Faculties.([]publicFaculty)[0]
	if state.Day != "2026-01-02" || row.Number != 0 || row.Status != "idle" || row.Revision <= oldRev {
		t.Fatalf("midnight: %+v %+v", state, row)
	}
	f.Revision = row.Revision
	expectStatus(t, request(a, "POST", "/api/staff/actions", staff, fmt.Sprintf(`{"operation_id":"%s","expected_revision":%d,"action":"undo"}`, op(4), f.Revision), a.origin), 409)
	action(5, "next")
	if f.Number != 1 {
		t.Fatal(f)
	}
	action(6, "absent")
	adminState, err := a.snapshot(ctx, admin, "admin")
	if err != nil || len(adminState.Faculties.([]adminFaculty)[0].Absences) != 1 {
		t.Fatalf("absence summary: %+v %v", adminState, err)
	}
	action(7, "undo")
	adminState, err = a.snapshot(ctx, admin, "admin")
	if err != nil || len(adminState.Faculties.([]adminFaculty)[0].Absences) != 0 {
		t.Fatalf("undo absence: %+v %v", adminState, err)
	}
	action(8, "present")
	now = now.AddDate(0, 0, 2)
	state, err = a.snapshot(ctx, "", "public")
	if err != nil {
		t.Fatal(err)
	}
	f.Revision = state.Faculties.([]publicFaculty)[0].Revision
	action(9, "next")
	action(10, "absent")
	f, _, err = s.mutate(ctx, admin, "admin", "archive", f.ID, mutation{OperationID: op(11), Revision: f.Revision, Confirm: true})
	if err != nil || f.Active || f.ArchivedAt == 0 {
		t.Fatalf("archive: %+v %v", f, err)
	}
	expectStatus(t, request(a, "GET", "/api/staff/state", staff, "", a.origin), 401)
	aOnly := request(a, "GET", "/api/admin/timeline/days", admin, "", a.origin)
	expectStatus(t, aOnly, 200)
	var days []string
	if err := json.Unmarshal(aOnly.Body.Bytes(), &days); err != nil || fmt.Sprint(days) != "[2026-01-04 2026-01-02 2026-01-01]" {
		t.Fatalf("days: %v %v", days, err)
	}
	r := request(a, "GET", "/api/admin/timeline?from=2026-01-01&to=2026-01-04", admin, "", a.origin)
	expectStatus(t, r, 200)
	var history []timelineTicket
	if err := json.Unmarshal(r.Body.Bytes(), &history); err != nil || len(history) != 3 || history[0].Status != "absent" || history[1].Status != "presenting" ||
		history[2].AttendanceAt != 0 || history[2].Number != 1 {
		t.Fatalf("history: %+v %v", history, err)
	}
	copy := filepath.Join(t.TempDir(), "copy.db")
	if err := snapshotDatabase(ctx, c.dbPath, copy, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := snapshotDatabase(ctx, c.dbPath, copy, io.Discard); err == nil {
		t.Fatal("overwrote backup")
	}
	var diagnostics bytes.Buffer
	if err := printDatabaseDiagnostics(ctx, copy, &diagnostics); err != nil ||
		!bytes.Contains(diagnostics.Bytes(), []byte("2026-01-01")) || bytes.Contains(diagnostics.Bytes(), []byte(staffPassword)) {
		t.Fatalf("diagnostics: %v", err)
	}
	f, _, err = s.mutate(ctx, admin, "admin", "restore", f.ID, mutation{OperationID: op(12), Revision: f.Revision, Confirm: true})
	if err != nil || !f.Active || f.ArchivedAt != 0 {
		t.Fatalf("restore: %+v %v", f, err)
	}
}

func TestMidnightSnapshotKeepsAllScopesInSync(t *testing.T) {
	s, c, admin := setupStore(t)
	ctx := t.Context()
	before := time.Date(2026, 12, 21, 23, 59, 59, 0, tehran)
	var timestamp atomic.Int64
	timestamp.Store(before.Unix())
	s.now = func() time.Time { return time.Unix(timestamp.Load(), 0) }
	f := createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	f, _, err = s.mutate(ctx, staff, "staff", "action", 0, mutation{OperationID: op(30), Revision: f.Revision, Action: "next"})
	if err != nil {
		t.Fatal(err)
	}

	a := accessServer(t, s, c)
	host := httptest.NewServer(a)
	defer host.Close()
	endpoint := "ws" + strings.TrimPrefix(host.URL, "http") + a.prefix + "/ws"
	type snapshot struct {
		Day       string          `json:"day"`
		Faculties []publicFaculty `json:"faculties"`
	}
	check := func(conn *websocket.Conn, day, status string, number int) int64 {
		t.Helper()
		if err := conn.SetReadDeadline(time.Now().Add(4 * time.Second)); err != nil {
			t.Fatal(err)
		}
		// Staff presence can send another snapshot while later scopes connect.
		for {
			var state snapshot
			if err := conn.ReadJSON(&state); err != nil {
				t.Fatalf("waiting for %s / %s: %v", day, status, err)
			}
			if state.Day != day {
				continue
			}
			if len(state.Faculties) != 1 || state.Faculties[0].Number != number || state.Faculties[0].Status != status {
				t.Fatalf("unexpected %s snapshot: %+v", day, state)
			}
			return state.Faculties[0].Revision
		}
	}
	var sockets []*websocket.Conn
	for _, binding := range []struct{ scope, token string }{{"staff", staff}, {"admin", admin}, {"", ""}} {
		headers := http.Header{"Origin": {a.origin}}
		if binding.token != "" {
			headers.Set("Cookie", (&http.Cookie{Name: cookieName, Value: binding.token}).String())
		}
		conn, _, err := websocket.DefaultDialer.DialContext(ctx, endpoint+"?scope="+binding.scope, headers)
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		check(conn, "2026-12-21", "called", 1)
		sockets = append(sockets, conn)
	}
	midnight := nextMidnight(before)
	if !midnight.Equal(before.Add(time.Second)) {
		t.Fatalf("Tehran midnight: %s", midnight)
	}
	timestamp.Store(midnight.Unix())
	a.hub.notify() // The production midnight timer sends this same notification.
	for _, conn := range sockets {
		if rev := check(conn, "2026-12-22", "idle", 0); rev != f.Revision+1 {
			t.Fatalf("rollover revision = %d, want %d", rev, f.Revision+1)
		}
	}
	var count int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM queue_events").Scan(&count); err != nil || count != 1 {
		t.Fatalf("rollover wrote a queue event: %d %v", count, err)
	}
	expectStatus(t, request(a, "POST", fmt.Sprintf("/api/admin/faculties/%d/archive", f.ID), admin,
		fmt.Sprintf(`{"operation_id":"%s","expected_revision":%d,"confirm":true}`, op(31), f.Revision+1), a.origin), 200)
	if _, _, err := sockets[0].ReadMessage(); !websocket.IsCloseError(err, 4401) {
		t.Fatalf("archived faculty's staff socket remained authorized: %v", err)
	}
}

func TestAttendanceReportsUseEffectiveRowsAndPaginate(t *testing.T) {
	s, c, admin := setupStore(t)
	ctx := t.Context()
	f := createFaculty(t, s, admin, 1, staffPassword)
	a := accessServer(t, s, c)
	for n := 0; n < 34; n++ {
		for j, action := range []string{"next", "absent"} {
			var err error
			f, _, err = s.mutate(ctx, admin, "admin", "action", f.ID, mutation{OperationID: op(100 + n*2 + j), Revision: f.Revision, Action: action, Confirm: true})
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	f, _, err := s.mutate(ctx, admin, "admin", "action", f.ID, mutation{OperationID: op(200), Revision: f.Revision, Action: "undo"})
	if err != nil {
		t.Fatal(err)
	}
	var stats bytes.Buffer
	table, err := a.reportData(ctx, admin, reportRequest{Kind: "faculty_stats"})
	if err != nil || fmt.Sprint(table.rows[0][1:]) != "[34 0 33 1]" {
		t.Fatalf("stats: %+v %v", table, err)
	}
	if err := writeReportXLSX(&stats, table, nil); err != nil {
		t.Fatal(err)
	}
	detail, err := a.reportData(ctx, admin, reportRequest{Kind: "absent", FacultyIDs: []int64{f.ID}})
	if err != nil || len(detail.rows) != 33 {
		t.Fatalf("detail: %d %v", len(detail.rows), err)
	}
	var output bytes.Buffer
	logos := reportLogos("../assets/branding")
	if len(logos) != 3 {
		t.Fatalf("expected all three official marks, got %d", len(logos))
	}
	if err := writeReportXLSX(&output, detail, logos); err != nil {
		t.Fatal(err)
	}
	book, err := excelize.OpenReader(bytes.NewReader(output.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	const sheet = "گزارش نوبت‌ها"
	rows, err := book.GetRows(sheet)
	if err != nil || len(rows) != 37 || rows[0][0] != detail.title || rows[4][2] != "33" || rows[36][2] != "1" || rows[4][7] != "غایب" {
		t.Fatalf("XLSX: %d %v", len(rows), err)
	}
	for _, cell := range []string{"C1", "D1", "E1"} {
		pictures, err := book.GetPictures(sheet, cell)
		if err != nil || len(pictures) != 1 {
			t.Fatalf("XLSX official mark at %s: %v", cell, err)
		}
	}
	stamp, err := book.GetCellValue(sheet, "G5")
	if err != nil || !bytes.Contains([]byte(stamp), []byte(reportDate(detail.rows[0][6].(time.Time)))) {
		t.Fatalf("XLSX display date: %q %v", stamp, err)
	}
	raw, err := book.GetCellValue(sheet, "G5", excelize.Options{RawCellValue: true})
	if _, parseErr := strconv.ParseFloat(raw, 64); err != nil || parseErr != nil {
		t.Fatalf("XLSX native timestamp: %q %v %v", raw, err, parseErr)
	}
	props, err := book.GetSheetProps(sheet)
	if err != nil || props.FitToPage == nil || !*props.FitToPage {
		t.Fatalf("XLSX fit to page: %+v %v", props, err)
	}
	layout, err := book.GetPageLayout(sheet)
	if err != nil || layout.Orientation == nil || *layout.Orientation != "landscape" ||
		layout.FitToWidth == nil || *layout.FitToWidth != 1 || layout.FitToHeight == nil || *layout.FitToHeight != 0 {
		t.Fatalf("XLSX print layout: %+v %v", layout, err)
	}
	output.Reset()
	if err := writeReportPDF(&output, detail, nil); err != nil {
		t.Fatal(err)
	}
	if pages := regexp.MustCompile(`/Type\s*/Page\b`).FindAll(output.Bytes(), -1); len(pages) < 2 {
		t.Fatalf("PDF pages: %d", len(pages))
	}
	output.Reset()
	zipped, err := writeReportPNG(&output, detail, nil)
	if err != nil || !zipped {
		t.Fatalf("PNG pagination: %v %v", zipped, err)
	}
	pages, err := zip.NewReader(bytes.NewReader(output.Bytes()), int64(output.Len()))
	if err != nil || len(pages.File) < 2 {
		t.Fatalf("PNG ZIP: %v", err)
	}
	for _, file := range pages.File {
		input, err := file.Open()
		if err != nil {
			t.Fatal(err)
		}
		info, err := png.DecodeConfig(input)
		input.Close()
		if err != nil || info.Width < 1500 || info.Height < 1100 {
			t.Fatalf("PNG: %+v %v", info, err)
		}
	}
	expectStatus(t, request(a, "POST", "/api/admin/reports/xlsx", "", `{"kind":"timeline"}`, a.origin), 401)
}
