package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
	"io"
	"path/filepath"
	"regexp"
	"testing"
	"time"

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
	if err := writeReportXLSX(&stats, table); err != nil {
		t.Fatal(err)
	}
	detail, err := a.reportData(ctx, admin, reportRequest{Kind: "absent", FacultyIDs: []int64{f.ID}})
	if err != nil || len(detail.rows) != 33 {
		t.Fatalf("detail: %d %v", len(detail.rows), err)
	}
	var output bytes.Buffer
	if err := writeReportXLSX(&output, detail); err != nil {
		t.Fatal(err)
	}
	book, err := excelize.OpenReader(bytes.NewReader(output.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	rows, err := book.GetRows("گزارش نوبت‌ها")
	if err != nil || len(rows) != 34 || rows[1][2] != "33" || rows[33][2] != "1" || rows[1][7] != "غایب" {
		t.Fatalf("XLSX: %d %v", len(rows), err)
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
