package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"html/template"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const cookieName = "i2p_queue_session"

type server struct {
	config
	store            *store
	api              *http.ServeMux
	assets           http.Handler
	page, staffPage  []byte
	hub              hub
	limiter          loginLimiter
	staffLimiter     loginLimiter
	inviteLimiter    loginLimiter
	exportLimiter    loginLimiter
	sensitiveLimiter loginLimiter
	presence         presence
	socketSlots      chan struct{}
}

func newServer(c config, s *store) (*server, error) {
	a := &server{
		config: c, store: s, api: http.NewServeMux(), socketSlots: make(chan struct{}, 128),
		staffLimiter: loginLimiter{perIP: 8, total: 60},
		presence:     presence{count: make(map[string]int)},
		assets:       http.FileServer(http.Dir(filepath.Join(c.webDir, "assets"))),
		hub:          hub{listeners: make(map[chan struct{}]struct{})},
	}
	index, err := os.ReadFile(filepath.Join(c.webDir, "index.html"))
	if err != nil {
		return nil, err
	}
	t, err := template.New("index").Parse(string(index))
	if err != nil {
		return nil, err
	}
	for _, target := range []struct {
		page  *[]byte
		staff bool
	}{{&a.page, false}, {&a.staffPage, true}} {
		var page bytes.Buffer
		if err := t.Execute(&page, struct {
			Root      string
			Staff     bool
			PublicURL string
		}{c.prefix + "/", target.staff, c.origin + c.prefix + "/"}); err != nil {
			return nil, err
		}
		*target.page = page.Bytes()
	}
	a.api.HandleFunc("POST /api/auth/staff/login", a.login("staff"))
	a.api.HandleFunc("POST /api/auth/admin/login", a.login("admin"))
	a.api.HandleFunc("POST /api/auth/logout", a.logout)
	a.api.HandleFunc("GET /api/auth/me", a.me)
	a.api.HandleFunc("GET /api/public/state", a.getState("public"))
	a.api.HandleFunc("GET /api/staff/state", a.getState("staff"))
	a.api.HandleFunc("POST /api/staff/actions", a.mutate("staff", "action"))
	a.api.HandleFunc("GET /api/staff/operations/{operation}", a.operation("staff"))
	a.api.HandleFunc("GET /api/admin/operations/{operation}", a.operation("admin"))
	a.api.HandleFunc("GET /api/admin/faculties", a.getState("admin"))
	a.api.HandleFunc("POST /api/admin/faculties", a.mutate("admin", "create"))
	a.api.HandleFunc("PATCH /api/admin/faculties/{id}", a.mutate("admin", "edit"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/archive", a.mutate("admin", "archive"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/restore", a.mutate("admin", "restore"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/password", a.mutate("admin", "password"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/actions", a.mutate("admin", "action"))
	a.api.HandleFunc("GET /api/admin/events", a.events)
	a.api.HandleFunc("GET /api/admin/timeline", a.timeline)
	a.api.HandleFunc("GET /api/admin/timeline/days", a.historyDays)
	a.api.HandleFunc("POST /api/admin/reports/{format}", a.report)
	a.api.HandleFunc("GET /api/admin/display", a.getPalette)
	a.api.HandleFunc("PUT /api/admin/display", a.putPalette)
	a.api.HandleFunc("PUT /api/admin/display/qr", a.updateQR)
	a.api.HandleFunc("PUT /api/admin/display/text", a.putTVText)
	a.api.HandleFunc("POST /api/auth/staff/invite", a.redeemInvite)
	a.api.HandleFunc("POST /api/staff/password/reveal", a.reveal("staff"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/password/reveal", a.reveal("admin"))
	a.api.HandleFunc("POST /api/admin/faculties/{id}/invite", a.manageInvite)
	a.api.HandleFunc("POST /api/admin/faculties/{id}/invite/show", a.showInvite)
	a.api.HandleFunc("DELETE /api/admin/faculties/{id}/invite", a.manageInvite)
	a.api.HandleFunc("DELETE /api/admin/faculties/{id}/sessions", a.revokeSessions)
	a.api.HandleFunc("DELETE /api/admin/faculties/{id}/sessions/{session}", a.revokeSessions)
	a.api.HandleFunc("POST /api/admin/credentials/{format}", a.export)
	a.api.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) { writeError(w, errMissing) })
	return a, nil
}

func (a *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Cache-Control", "no-store")
	if a.secure {
		w.Header().Set("Strict-Transport-Security", "max-age=31536000")
	}
	if a.prefix != "" && r.URL.Path == a.prefix && (r.Method == "GET" || r.Method == "HEAD") {
		http.Redirect(w, r, a.prefix+"/", http.StatusPermanentRedirect)
		return
	}
	if !strings.HasPrefix(r.URL.Path, a.prefix+"/") || r.URL.RawPath != "" || strings.Contains(r.URL.Path, "//") {
		http.NotFound(w, r)
		return
	}
	for part := range strings.SplitSeq(r.URL.Path, "/") {
		if part == "." || part == ".." {
			http.NotFound(w, r)
			return
		}
	}
	path := strings.TrimPrefix(r.URL.Path, a.prefix)
	switch {
	case strings.HasPrefix(path, "/api/"):
		if r.Method != "GET" && r.Method != "HEAD" &&
			(r.Header.Get("Origin") != a.origin || r.Header.Get("Sec-Fetch-Site") == "cross-site") {
			writeError(w, errForbidden)
			return
		}
		http.StripPrefix(a.prefix, a.api).ServeHTTP(w, r)
	case path == "/ws" && r.Method == "GET":
		a.websocket(w, r)
	case path == "/healthz" && (r.Method == "GET" || r.Method == "HEAD"):
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := a.store.db.PingContext(ctx); err != nil {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	case strings.HasPrefix(path, "/assets/") && (r.Method == "GET" || r.Method == "HEAD"):
		asset := strings.TrimPrefix(path, "/assets/")
		if asset == "" || strings.Contains(asset, "/") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		http.StripPrefix(a.prefix+"/assets", a.assets).ServeHTTP(w, r)
	case strings.HasPrefix(path, "/branding/") && (r.Method == "GET" || r.Method == "HEAD"):
		name := strings.TrimPrefix(path, "/branding/")
		switch name {
		case "i2p.webp", "university.webp", "campus.webp":
			w.Header().Set("Content-Type", "image/webp")
			http.ServeFile(w, r, filepath.Join(a.brandingDir, name))
		default:
			http.NotFound(w, r)
		}
	case path == "/staff.webmanifest" && (r.Method == "GET" || r.Method == "HEAD"):
		a.manifest(w)
	case path == "/staff-worker.js" && (r.Method == "GET" || r.Method == "HEAD"):
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		if r.Method == "GET" {
			_, _ = io.WriteString(w, staffWorker)
		}
	case (path == "/pwa/icon-192.png" || path == "/pwa/icon-512.png") && (r.Method == "GET" || r.Method == "HEAD"):
		icon, err := appIcons.ReadFile(strings.TrimPrefix(path, "/"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(icon))
	case (path == "/" || path == "/staff" || path == "/admin" || path == "/admin/display") && (r.Method == "GET" || r.Method == "HEAD"):
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self' "+wsOrigin(a.origin)+"; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; object-src 'none'")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		page := a.page
		if path == "/staff" {
			page = a.staffPage
		}
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(page))
	default:
		http.NotFound(w, r)
	}
}

func wsOrigin(origin string) string {
	switch {
	case strings.HasPrefix(origin, "https:"):
		return "wss:" + strings.TrimPrefix(origin, "https:")
	default:
		return "ws:" + strings.TrimPrefix(origin, "http:")
	}
}

func readJSON(w http.ResponseWriter, r *http.Request, payload any) error {
	if kind, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";"); kind != "application/json" {
		return errInvalid
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if err := d.Decode(payload); err != nil {
		return errInvalid
	}
	if err := d.Decode(new(any)); !errors.Is(err, io.EOF) {
		return errInvalid
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, err error) {
	status, code := http.StatusInternalServerError, "server_error"
	switch err {
	case errAuth:
		status, code = http.StatusUnauthorized, err.Error()
	case errForbidden, errRecentlyAuthenticated:
		status, code = http.StatusForbidden, err.Error()
	case errInvalid:
		status, code = http.StatusBadRequest, err.Error()
	case errMissing:
		status, code = http.StatusNotFound, err.Error()
	case errConflict, errOperation, errDuplicate, errAction, errAttendance, errUnavailable, errInviteUnavailable:
		status, code = http.StatusConflict, err.Error()
	default:
		// Avoid printing request data, SQL arguments or credentials.
		slog.Error("request failed", "error_type", fmtType(err))
	}
	writeJSON(w, status, map[string]string{"code": code})
}

func (a *server) token(r *http.Request) string {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (a *server) sessionCookie(w http.ResponseWriter, value string, maxAge int) {
	path := a.prefix
	if path == "" {
		path = "/"
	}
	http.SetCookie(w, &http.Cookie{
		Name: cookieName, Value: value, Path: path, MaxAge: maxAge,
		HttpOnly: true, Secure: a.secure, SameSite: http.SameSiteStrictMode,
	})
}

func (a *server) me(w http.ResponseWriter, r *http.Request) {
	p, err := authenticate(r.Context(), a.store.db, a.token(r), "")
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (a *server) login(role string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := readJSON(w, r, &request); err != nil || len(request.Password) == 0 || len(request.Password) > 128 ||
			(role == "staff" && request.Username != "") || len(request.Username) > 48 {
			writeError(w, errInvalid)
			return
		}
		key := role + "|" + a.clientIP(r)
		limiter := &a.limiter
		if role == "staff" {
			limiter = &a.staffLimiter
		}
		if !allowAccess(w, limiter, key) {
			return
		}
		token, err := a.store.login(r.Context(), role, request.Username, request.Password, a.sessionClient(r))
		if err != nil {
			writeError(w, err)
			return
		}
		limiter.clear(key)
		a.finishLogin(w, token)
	}
}

func (a *server) sessionClient(r *http.Request) sessionClient {
	return sessionClient{label: clientLabel(r.UserAgent()), replaceToken: a.token(r)}
}

func (a *server) finishLogin(w http.ResponseWriter, token string) {
	a.hub.notify()
	a.sessionCookie(w, token, int(sessionTTL.Seconds()))
	w.WriteHeader(http.StatusNoContent)
}

func (a *server) logout(w http.ResponseWriter, r *http.Request) {
	if _, err := authenticate(r.Context(), a.store.db, a.token(r), ""); err != nil {
		writeError(w, err)
		return
	}
	if _, err := a.store.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE token=?", tokenHash(a.token(r))); err != nil {
		writeError(w, err)
		return
	}
	a.sessionCookie(w, "", -1)
	a.hub.notify()
	w.WriteHeader(http.StatusNoContent)
}

func (a *server) state(ctx context.Context, tx *sql.Tx, token, role, day string) (any, error) {
	if err := rollQueueDay(ctx, tx, day); err != nil {
		return nil, err
	}
	if role == "public" {
		rows, err := faculties(ctx, tx, "WHERE active=1")
		pub := make([]publicFaculty, 0, len(rows))
		for _, row := range rows {
			view := row.publicFaculty
			view.AwaitingAttendance = view.Status == "called"
			if view.Status == "absent" {
				view.Status = "called"
			}
			pub = append(pub, view)
		}
		return pub, err
	}
	p, err := authenticate(ctx, tx, token, role)
	if err != nil {
		return nil, err
	}
	if role == "staff" {
		return faculties(ctx, tx, "WHERE id=?", p.FacultyID)
	}
	return a.adminRoster(ctx, tx, day)
}

func (a *server) getState(role string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		tx, err := a.store.db.BeginTx(ctx, nil)
		if err != nil {
			writeError(w, err)
			return
		}
		defer tx.Rollback()
		state, err := a.state(ctx, tx, a.token(r), role, dayKey(a.store.now()))
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, state)
	}
}

func (a *server) mutate(role, kind string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id int64
		if role == "admin" && kind != "create" {
			var err error
			id, err = strconv.ParseInt(r.PathValue("id"), 10, 64)
			if err != nil || id < 1 {
				writeError(w, errMissing)
				return
			}
		}
		var payload mutation
		if err := readJSON(w, r, &payload); err != nil {
			writeError(w, err)
			return
		}
		f, changed, err := a.store.mutate(r.Context(), a.token(r), role, kind, id, payload)
		if err == errConflict {
			writeJSON(w, http.StatusConflict, struct {
				Code    string  `json:"code"`
				Current faculty `json:"current"`
			}{err.Error(), f})
			return
		}
		if err != nil {
			writeError(w, err)
			return
		}
		if changed {
			a.hub.notify()
		}
		writeJSON(w, http.StatusOK, f)
	}
}

func (a *server) operation(role string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		tx, err := a.store.db.BeginTx(ctx, nil)
		if err != nil {
			writeError(w, err)
			return
		}
		defer tx.Rollback()
		p, err := authenticate(ctx, tx, a.token(r), role)
		if err != nil {
			writeError(w, err)
			return
		}
		actor := p.Role
		if role == "staff" {
			actor += ":" + strconv.FormatInt(p.FacultyID, 10)
		}
		var result json.RawMessage
		var stored string
		err = tx.QueryRowContext(ctx, "SELECT result FROM operations WHERE actor=? AND operation_id=?", actor, r.PathValue("operation")).Scan(&stored)
		if errors.Is(err, sql.ErrNoRows) {
			err = errMissing
		}
		if err != nil {
			writeError(w, err)
			return
		}
		result = json.RawMessage(stored)
		writeJSON(w, http.StatusOK, result)
	}
}

type event struct {
	ID           int64  `json:"id"`
	FacultyID    int64  `json:"faculty_id"`
	Name         string `json:"name"`
	Actor        string `json:"actor"`
	ActorSession string `json:"actor_session,omitempty"`
	OperationID  string `json:"operation_id"`
	Action       string `json:"action"`
	BeforeNumber int    `json:"before_number"`
	BeforeStatus string `json:"before_status"`
	Number       int    `json:"number"`
	Status       string `json:"status"`
	Revision     int64  `json:"revision"`
	Timestamp    int64  `json:"created_at"`
}

func (a *server) events(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if _, err := authenticate(ctx, a.store.db, a.token(r), "admin"); err != nil {
		writeError(w, err)
		return
	}
	rows, err := a.store.db.QueryContext(ctx, `SELECT e.id,e.faculty_id,COALESCE(e.faculty_name,f.name),e.actor,COALESCE(e.actor_session,''),e.operation_id,e.action,
		e.before_number,e.before_status,e.after_number,e.after_status,e.revision,e.created_at FROM queue_events e
		JOIN faculties f ON e.faculty_id=f.id ORDER BY e.id DESC LIMIT 100`)
	if err != nil {
		writeError(w, err)
		return
	}
	defer rows.Close()
	result := make([]event, 0)
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.ID, &e.FacultyID, &e.Name, &e.Actor, &e.ActorSession, &e.OperationID, &e.Action,
			&e.BeforeNumber, &e.BeforeStatus, &e.Number, &e.Status, &e.Revision, &e.Timestamp); err != nil {
			writeError(w, err)
			return
		}
		result = append(result, e)
	}
	if err := rows.Err(); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type attempts struct {
	count int
	until time.Time
}

type loginLimiter struct {
	mu     sync.Mutex
	global attempts
	ips    map[string]attempts
	perIP  int
	total  int
}

func (l *loginLimiter) allow(ip string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.global.until.After(now) {
		l.global = attempts{until: now.Add(5 * time.Minute)}
		l.ips = make(map[string]attempts)
	}
	value := l.ips[ip]
	perIP, total := l.perIP, l.total
	if perIP == 0 {
		perIP = 20
	}
	if total == 0 {
		total = 300
	}
	if value.count >= perIP || l.global.count >= total {
		return false
	}
	value.count++
	l.ips[ip] = value
	l.global.count++
	return true
}

func (l *loginLimiter) clear(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.ips, ip)
}

func (a *server) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return ""
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return ""
	}
	for _, trusted := range a.proxies {
		if trusted.Contains(addr.Unmap()) {
			if field, err := netip.ParseAddr(r.Header.Get("X-Real-IP")); err == nil && field.Zone() == "" {
				return field.Unmap().String()
			}
			break
		}
	}
	return addr.Unmap().String()
}
