package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func accessServer(t *testing.T, s *store, c config) *server {
	t.Helper()
	c.origin, c.prefix, c.secure = "https://qa.example.test", "/festival/rooms", true
	c.webDir = t.TempDir()
	if err := os.WriteFile(filepath.Join(c.webDir, "index.html"), []byte(`<base href="{{.Root}}">`), 0600); err != nil {
		t.Fatal(err)
	}
	a, err := newServer(c, s)
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func request(a *server, method, path, token, body, origin string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, a.origin+a.prefix+path, strings.NewReader(body))
	r.Header.Set("Origin", origin)
	if body != "" {
		r.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		r.AddCookie(&http.Cookie{Name: cookieName, Value: token})
	}
	w := httptest.NewRecorder()
	a.ServeHTTP(w, r)
	return w
}

func expectStatus(t *testing.T, w *httptest.ResponseRecorder, status int) {
	t.Helper()
	if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("status=%d, want=%d, cache=%s", w.Code, status, w.Header().Get("Cache-Control"))
	}
}

func TestMigrationPreservesLegacyPasswordsAndSessions(t *testing.T) {
	ctx := context.Background()
	const legacyPassword = "sample-staff-only-01"
	c := config{dbPath: filepath.Join(t.TempDir(), "legacy.db"), staffKey: bytes.Repeat([]byte{9}, 32), encryptionKey: bytes.Repeat([]byte{7}, 32)}
	legacyDB, err := sql.Open("sqlite", c.dbPath)
	if err != nil {
		t.Fatal(err)
	}
	legacy := &store{db: legacyDB, key: c.staffKey, kdf: make(chan struct{}, 1)}
	_, err = legacyDB.Exec(schema)
	if err != nil {
		t.Fatal(err)
	}
	staffHash, err := legacy.hash(ctx, legacyPassword)
	if err != nil {
		t.Fatal(err)
	}
	adminHash, err := legacy.hash(ctx, testPassword)
	if err != nil {
		t.Fatal(err)
	}
	oldToken := strings.Repeat("a", 64)
	for _, stmt := range []struct {
		query string
		args  []any
	}{
		{"INSERT INTO settings VALUES ('staff_key',?)", []any{legacy.mac("configuration", []byte("staff lookup"))}},
		{"INSERT INTO faculties(id,name,position,updated_at) VALUES(1,'دانشکده',1,0)", nil},
		{"INSERT INTO faculty_credentials(faculty_id,lookup,verifier) VALUES(1,?,?)", []any{legacy.mac("staff lookup", []byte(legacyPassword)), staffHash}},
		{"INSERT INTO admin_credentials(id,username,verifier) VALUES(1,'qa-admin',?)", []any{adminHash}},
		{"INSERT INTO sessions VALUES(?,'staff',1,1,?)", []any{tokenHash(oldToken), time.Now().Add(time.Hour).Unix()}},
	} {
		if _, err := legacyDB.Exec(stmt.query, stmt.args...); err != nil {
			t.Fatal(err)
		}
	}
	if err := legacyDB.Close(); err != nil {
		t.Fatal(err)
	}
	s, err := openStore(ctx, c)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	if p, err := authenticate(ctx, s.db, oldToken, "staff"); err != nil || !sessionIDForm.MatchString(p.SessionID) {
		t.Fatal("legacy session could not be used and managed", err)
	}
	if _, err := s.login(ctx, "staff", "", legacyPassword, sessionClient{}); err != nil {
		t.Fatal("legacy password no longer authenticates", err)
	}
	a := accessServer(t, s, c)
	expectStatus(t, request(a, "POST", "/api/staff/password/reveal", oldToken, "", a.origin), 409)
	admin, err := s.login(ctx, "admin", "qa-admin", testPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	const replacement = "078321"
	_, _, err = s.mutate(ctx, admin, "admin", "password", 1, mutation{OperationID: op(4), Revision: 1, Password: replacement})
	if err != nil {
		t.Fatal(err)
	}
	var sealed []byte
	if err := s.db.QueryRow("SELECT sealed_password FROM faculty_credentials").Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(sealed, []byte(replacement)) {
		t.Fatal("password found in encrypted credential")
	}
	if _, err := s.openPassword(2, sealed); err == nil {
		t.Fatal("ciphertext accepted for another faculty")
	}
	if got, err := s.openPassword(1, sealed); err != nil || got != replacement {
		t.Fatal("reissue not recoverable")
	}
	if _, err := authenticate(ctx, s.db, oldToken, "staff"); err != errAuth {
		t.Fatal("reissue retained legacy session", err)
	}
	c.encryptionKey = bytes.Repeat([]byte{8}, 32)
	if wrong, err := openStore(ctx, c); err == nil {
		wrong.db.Close()
		t.Fatal("wrong key accepted")
	}
}

func TestInviteRevealAndSessionBoundaries(t *testing.T) {
	s, c, admin := setupStore(t)
	first := createFaculty(t, s, admin, 1, staffPassword)
	second := createFaculty(t, s, admin, 2, "340272")
	a := accessServer(t, s, c)
	base := fmt.Sprintf("/api/admin/faculties/%d", first.ID)
	other := fmt.Sprintf("/api/admin/faculties/%d", second.ID)
	call := func(method, path, token, body string) *httptest.ResponseRecorder {
		return request(a, method, path, token, body, a.origin)
	}
	generate := func() string {
		t.Helper()
		w := call("POST", base+"/invite", admin, "")
		expectStatus(t, w, 200)
		var issued struct {
			Link string `json:"link"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &issued); err != nil {
			t.Fatal(err)
		}
		u, err := url.Parse(issued.Link)
		if err != nil || u.Host != "qa.example.test" || u.Scheme != "https" || u.Path != "/festival/rooms/staff" || u.RawQuery != "" {
			t.Fatal("unexpected invitation URL shape")
		}
		bearer := strings.TrimPrefix(u.Fragment, "invite=")
		var digest []byte
		if err := s.db.QueryRow("SELECT digest FROM faculty_invites WHERE faculty_id=?", first.ID).Scan(&digest); err != nil || bytes.Contains(digest, []byte(bearer)) || len(digest) != 32 {
			t.Fatal("invite digest missing or unsafe", err)
		}
		return `{"invite":"` + bearer + `"}`
	}
	redeem := func(invite string, want int) string {
		t.Helper()
		w := call("POST", "/api/auth/staff/invite", "", invite)
		expectStatus(t, w, want)
		if want != 204 {
			return ""
		}
		cookie := w.Result().Cookies()[0]
		if !cookie.Secure || !cookie.HttpOnly || cookie.Path != a.prefix || cookie.SameSite != http.SameSiteStrictMode {
			t.Fatal("unsafe invite session cookie")
		}
		return cookie.Value
	}

	invite := generate()
	shown := call("POST", base+"/invite/show", admin, "")
	expectStatus(t, shown, 200)
	if !strings.Contains(shown.Body.String(), strings.TrimSuffix(strings.TrimPrefix(invite, `{"invite":"`), `"}`)) {
		t.Fatal("show rotated the existing invitation")
	}
	expectStatus(t, call("POST", base+"/invite/show", "", ""), 401)
	var sealed []byte
	if err := s.db.QueryRow("SELECT sealed_bearer FROM faculty_invites WHERE faculty_id=?", first.ID).Scan(&sealed); err != nil || len(sealed) == 0 {
		t.Fatal("recoverable encrypted invitation missing", err)
	}
	expectStatus(t, request(a, "POST", "/api/auth/staff/invite", "", invite, "https://other.example.test"), 403)
	one, two := redeem(invite, 204), redeem(invite, 204)
	if one == two {
		t.Fatal("reusable invite did not create distinct sessions")
	}
	p, err := authenticate(context.Background(), s.db, one, "staff")
	if err != nil || p.FacultyID != first.ID {
		t.Fatal("wrong invite scope", err)
	}
	expectStatus(t, call("POST", other+"/password/reveal", one, ""), 403)
	expectStatus(t, call("POST", base+"/invite", one, ""), 403)
	expectStatus(t, call("POST", base+"/invite/show", one, ""), 403)
	expectStatus(t, call("GET", "/api/staff/password/reveal", one, ""), 404)
	w := call("POST", "/api/staff/password/reveal", one, "")
	expectStatus(t, w, 200)
	if !strings.Contains(w.Body.String(), staffPassword) {
		t.Fatal("staff cannot recover own password")
	}
	for _, check := range []struct{ path, token string }{{"/api/admin/faculties", admin}, {"/api/public/state", ""}, {"/api/staff/state", two}} {
		w = call("GET", check.path, check.token, "")
		expectStatus(t, w, 200)
		if strings.Contains(w.Body.String(), staffPassword) || strings.Contains(w.Body.String(), strings.Trim(invite, `{}"`)) {
			t.Fatal("secret in normal state")
		}
	}
	expectStatus(t, call("DELETE", other+"/sessions/"+p.SessionID, admin, ""), 404)
	run := make(chan int, 1)
	go func() {
		w := call("POST", "/api/staff/actions", one, fmt.Sprintf(`{"operation_id":%q,"expected_revision":1,"action":"next"}`, op(10)))
		run <- w.Code
	}()
	expectStatus(t, call("DELETE", base+"/sessions/"+p.SessionID, admin, ""), 204)
	if code := <-run; code != 200 && code != 401 {
		t.Fatalf("concurrent mutation status %d", code)
	}
	expectStatus(t, call("POST", "/api/staff/actions", one, fmt.Sprintf(`{"operation_id":%q,"expected_revision":1,"action":"next"}`, op(11))), 401)
	expectStatus(t, call("GET", "/api/staff/state", two, ""), 200)
	expectStatus(t, call("DELETE", base+"/sessions", admin, ""), 204)
	expectStatus(t, call("GET", "/api/staff/state", two, ""), 401)
	three := redeem(invite, 204)
	fresh := generate()
	redeem(invite, 401)
	expectStatus(t, call("DELETE", base+"/invite", admin, ""), 204)
	redeem(fresh, 401)
	expectStatus(t, call("GET", "/api/staff/state", three, ""), 200)
	fresh = generate()
	if _, err := s.db.Exec("UPDATE faculty_invites SET expires_at=0"); err != nil {
		t.Fatal(err)
	}
	redeem(fresh, 401)
	fresh = generate()
	var revision int64
	if err := s.db.QueryRow("SELECT revision FROM faculties WHERE id=?", first.ID).Scan(&revision); err != nil {
		t.Fatal(err)
	}
	expectStatus(t, call("POST", base+"/password", admin, fmt.Sprintf(`{"operation_id":%q,"expected_revision":%d,"password":"340273"}`, op(13), revision)), 200)
	redeem(fresh, 401)
	expectStatus(t, call("GET", "/api/staff/state", three, ""), 401)
	reopened, err := openStore(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.db.Close()
	for _, token := range []string{one, two, three} {
		if _, err := authenticate(context.Background(), reopened.db, token, "staff"); err != errAuth {
			t.Fatal("revoked session survived restart", err)
		}
	}
}

func TestStaffManifestAndWorkerRuntimePaths(t *testing.T) {
	s, cfg, _ := setupStore(t)
	a := accessServer(t, s, cfg)
	for _, prefix := range []string{"", "/queue", "/festival/rooms"} {
		a.prefix = prefix
		w := request(a, "GET", "/staff.webmanifest", "", "", "")
		expectStatus(t, w, 200)
		var manifest struct {
			Start string `json:"start_url"`
			Scope string `json:"scope"`
			Icons []struct {
				Src string `json:"src"`
			} `json:"icons"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &manifest); err != nil {
			t.Fatal(err)
		}
		if manifest.Start != prefix+"/staff" || manifest.Scope != manifest.Start || len(manifest.Icons) != 2 {
			t.Fatal("incorrect staff PWA routes")
		}
		for _, icon := range manifest.Icons {
			w = request(a, "GET", strings.TrimPrefix(icon.Src, prefix), "", "", "")
			expectStatus(t, w, 200)
			if !bytes.HasPrefix(w.Body.Bytes(), []byte("\x89PNG\r\n\x1a\n")) {
				t.Fatal("invalid app icon")
			}
		}
		w = request(a, "GET", "/staff-worker.js", "", "", "")
		expectStatus(t, w, 200)
		if strings.Contains(w.Body.String(), "fetch") || strings.Contains(w.Body.String(), "caches") {
			t.Fatal("worker can intercept network traffic")
		}
	}
}

func TestInviteRedemptionIsRateLimited(t *testing.T) {
	s, cfg, _ := setupStore(t)
	a := accessServer(t, s, cfg)
	for i := 0; i < 20; i++ {
		expectStatus(t, request(a, "POST", "/api/auth/staff/invite", "", `{"invite":"invalid"}`, a.origin), 401)
	}
	w := request(a, "POST", "/api/auth/staff/invite", "", `{"invite":"invalid"}`, a.origin)
	expectStatus(t, w, 429)
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("missing Retry-After header")
	}
}

func TestStaffPINRateLimit(t *testing.T) {
	s, c, _ := setupStore(t)
	a := accessServer(t, s, c)
	for i := 0; i < 8; i++ {
		expectStatus(t, request(a, "POST", "/api/auth/staff/login", "", `{"password":"000001"}`, a.origin), 401)
	}
	expectStatus(t, request(a, "POST", "/api/auth/staff/login", "", `{"password":"000001"}`, a.origin), 429)
	// A lockout on staff PINs must not block an administrator.
	expectStatus(t, request(a, "POST", "/api/auth/admin/login", "", fmt.Sprintf(`{"username":"qa-admin","password":%q}`, testPassword), a.origin), 204)
}
