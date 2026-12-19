package main

import (
	"bytes"
	"fmt"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestCredentialExportAuthorizationAndFormats(t *testing.T) {
	s, cfg, admin := setupStore(t)
	faculty := createFaculty(t, s, admin, 1, staffPassword)
	legacy := createFaculty(t, s, admin, 2, "synthetic-only-legacy")
	if _, err := s.db.Exec("UPDATE faculties SET name='=1+1' WHERE id=?", faculty.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.Exec("UPDATE faculty_credentials SET sealed_password=NULL WHERE faculty_id=?", legacy.ID); err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, cfg)
	body := fmt.Sprintf(`{"password":%q}`, testPassword)
	xlsx := "/api/admin/credentials/xlsx"
	expectStatus(t, request(a, "POST", xlsx, admin, body, "https://bad.example.test"), 403)
	expectStatus(t, request(a, "POST", xlsx, "", body, a.origin), 401)
	expectStatus(t, request(a, "POST", xlsx, admin, `{"password":"incorrect"}`, a.origin), 403)
	staff, err := s.login(t.Context(), "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	expectStatus(t, request(a, "POST", xlsx, staff, body, a.origin), 403)
	w := request(a, "POST", xlsx, admin, body, a.origin)
	expectStatus(t, w, 200)
	if w.Header().Get("Content-Disposition") != `attachment; filename="faculty-credentials.xlsx"` {
		t.Fatal("incorrect XLSX attachment header")
	}
	book, err := excelize.OpenReader(bytes.NewReader(w.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	defer book.Close()
	sheet := book.GetSheetName(0)
	values, err := book.GetRows(sheet)
	if err != nil || len(values) != 3 {
		t.Fatal("incorrect XLSX rows", err)
	}
	if values[1][0] != "=1+1" || values[1][1] != staffPassword || values[2][1] != unavailableLabel {
		t.Fatal("incorrect exported credentials")
	}
	if formula, err := book.GetCellFormula(sheet, "A2"); formula != "" || err != nil {
		t.Fatal("export interpreted a string as a formula", err)
	}
	view, err := book.GetSheetView(sheet, 0)
	if err != nil || view.RightToLeft == nil || !*view.RightToLeft {
		t.Fatal("expected RTL worksheet", err)
	}
	w = request(a, "POST", "/api/admin/credentials/pdf", admin, body, a.origin)
	expectStatus(t, w, 200)
	if w.Header().Get("Content-Type") != "application/pdf" || !bytes.HasPrefix(w.Body.Bytes(), []byte("%PDF-")) {
		t.Fatal("invalid PDF attachment")
	}
	if bytes.Contains(w.Body.Bytes(), []byte(testPassword)) {
		t.Fatal("administrator password in PDF")
	}
	var audits int
	if err := s.db.QueryRow("SELECT count(*) FROM access_audit WHERE action IN ('export_xlsx','export_pdf') AND actor_role='admin'").Scan(&audits); err != nil || audits != 2 {
		t.Fatal("export audit not committed", err)
	}
}
