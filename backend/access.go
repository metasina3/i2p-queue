package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const inviteTTL = 24 * time.Hour

var (
	errUnavailable           = errors.New("password_unavailable")
	errInviteUnavailable     = errors.New("invite_unavailable")
	errRecentlyAuthenticated = errors.New("recent_admin_login_required")
	sessionIDForm            = regexp.MustCompile(`^[0-9a-f]{32}$`)
)

type sessionClient struct {
	label        string
	replaceToken string
}

func clientLabel(agent string) string {
	browser, os := "", ""
	for _, entry := range [][2]string{{"Edg", "Edge"}, {"OPR/", "Opera"}, {"Firefox/", "Firefox"}, {"FxiOS/", "Firefox"}, {"Chrome/", "Chrome"}, {"CriOS/", "Chrome"}, {"Safari/", "Safari"}} {
		if strings.Contains(agent, entry[0]) {
			browser = entry[1]
			break
		}
	}
	for _, entry := range [][2]string{{"Android", "Android"}, {"iPhone", "iOS"}, {"iPad", "iPadOS"}, {"Windows", "Windows"}, {"Macintosh", "macOS"}, {"Linux", "Linux"}} {
		if strings.Contains(agent, entry[0]) {
			os = entry[1]
			break
		}
	}
	if browser == "" {
		return os
	}
	if os == "" {
		return browser
	}
	return browser + " / " + os
}

func startSession(ctx context.Context, tx *sql.Tx, role string, id, version int64, client sessionClient, now time.Time) (string, error) {
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<=? OR token=?", now.Unix(), tokenHash(client.replaceToken)); err != nil {
		return "", err
	}
	var raw [32]byte
	rand.Read(raw[:])
	token := fmt.Sprintf("%x", raw[:])
	_, err := tx.ExecContext(ctx, `INSERT INTO sessions
		(token,role,faculty_id,credential_version,expires_at,display_id,client,created_at,last_seen)
		VALUES(?,?,NULLIF(?,0),?,?,lower(hex(randomblob(16))),?,?,?)`,
		tokenHash(token), role, id, version, now.Add(sessionTTL).Unix(), client.label, now.Unix(), now.Unix())
	return token, err
}

func invalidateFacultyAccess(ctx context.Context, tx *sql.Tx, id int64) error {
	if _, err := tx.ExecContext(ctx, "DELETE FROM faculty_invites WHERE faculty_id=?", id); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE faculty_id=?", id)
	return err
}

func auditAccess(ctx context.Context, tx *sql.Tx, p principal, action string, id int64, sessionID string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO access_audit(action,actor_role,actor_session,faculty_id,target_session,created_at)
		VALUES(?,?,?,NULLIF(?,0),NULLIF(?,''),?)`, action, p.Role, p.SessionID, id, sessionID, time.Now().Unix())
	return err
}

func facultyPasswordAAD(id int64) []byte {
	return []byte("i2p-queue faculty password v1:" + strconv.FormatInt(id, 10))
}

func (s *store) openPassword(id int64, sealed []byte) (string, error) {
	if len(sealed) == 0 {
		return "", errUnavailable
	}
	plain, err := s.secrets.Open(nil, nil, sealed, facultyPasswordAAD(id))
	return string(plain), err
}

func (a *server) reveal(role string) http.HandlerFunc {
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
		if !allowAccess(w, &a.sensitiveLimiter, "reveal|"+p.SessionID) {
			return
		}
		id := p.FacultyID
		if role == "admin" {
			id, err = facultyPathID(r)
			if err != nil {
				writeError(w, err)
				return
			}
		}
		var sealed []byte
		err = tx.QueryRowContext(ctx, "SELECT sealed_password FROM faculty_credentials WHERE faculty_id=?", id).Scan(&sealed)
		if errors.Is(err, sql.ErrNoRows) {
			err = errMissing
		}
		if err != nil {
			writeError(w, err)
			return
		}
		password, err := a.store.openPassword(id, sealed)
		if err != nil {
			writeError(w, err)
			return
		}
		if err := auditAccess(ctx, tx, p, "password_reveal", id, ""); err != nil {
			writeError(w, err)
			return
		}
		if err := tx.Commit(); err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"password": password})
	}
}

func facultyPathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		return 0, errMissing
	}
	return id, nil
}

func allowAccess(w http.ResponseWriter, limiter *loginLimiter, key string) bool {
	if limiter.allow(key, time.Now()) {
		return true
	}
	w.Header().Set("Retry-After", "300")
	writeJSON(w, http.StatusTooManyRequests, map[string]string{"code": "too_many_attempts"})
	return false
}

func (a *server) manageInvite(w http.ResponseWriter, r *http.Request) {
	a.invite(w, r, false)
}

func (a *server) showInvite(w http.ResponseWriter, r *http.Request) {
	a.invite(w, r, true)
}

func inviteAAD(id int64) []byte {
	return []byte("i2p-queue faculty invite v1:" + strconv.FormatInt(id, 10))
}

func (a *server) invite(w http.ResponseWriter, r *http.Request, show bool) {
	ctx := r.Context()
	id, err := facultyPathID(r)
	if err != nil {
		writeError(w, err)
		return
	}
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		writeError(w, err)
		return
	}
	defer tx.Rollback()
	p, err := authenticate(ctx, tx, a.token(r), "admin")
	if err != nil {
		writeError(w, err)
		return
	}
	if !allowAccess(w, &a.sensitiveLimiter, "invite|"+p.SessionID) {
		return
	}
	var active bool
	err = tx.QueryRowContext(ctx, "SELECT active FROM faculties WHERE id=?", id).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) {
		err = errMissing
	}
	if err != nil {
		writeError(w, err)
		return
	}
	action := "invite_revoke"
	var link string
	var expires int64
	if r.Method == "DELETE" {
		_, err = tx.ExecContext(ctx, "DELETE FROM faculty_invites WHERE faculty_id=?", id)
	} else {
		if !active {
			writeError(w, errAction)
			return
		}
		var bearer string
		now := time.Now()
		if show {
			var sealed, digest []byte
			err = tx.QueryRowContext(ctx, "SELECT sealed_bearer,digest,expires_at FROM faculty_invites WHERE faculty_id=? AND expires_at>?", id, now.Unix()).Scan(&sealed, &digest, &expires)
			switch {
			case err == nil:
				if len(sealed) == 0 {
					writeError(w, errInviteUnavailable)
					return
				}
				plain, openErr := a.store.secrets.Open(nil, nil, sealed, inviteAAD(id))
				if openErr != nil || !hmac.Equal(a.store.mac("faculty invite", plain), digest) {
					writeError(w, errInviteUnavailable)
					return
				}
				bearer = string(plain)
				action = "invite_reveal"
			case errors.Is(err, sql.ErrNoRows):
				err = nil
			default:
				writeError(w, err)
				return
			}
		}
		if bearer == "" {
			action = "invite_generate"
			var raw [32]byte
			rand.Read(raw[:])
			bearer = base64.RawURLEncoding.EncodeToString(raw[:])
			expires = now.Add(inviteTTL).Unix()
			sealed := a.store.secrets.Seal(nil, nil, []byte(bearer), inviteAAD(id))
			_, err = tx.ExecContext(ctx, `INSERT INTO faculty_invites(faculty_id,digest,expires_at,sealed_bearer) VALUES(?,?,?,?)
				ON CONFLICT(faculty_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,sealed_bearer=excluded.sealed_bearer`,
				id, a.store.mac("faculty invite", []byte(bearer)), expires, sealed)
		}
		link = a.origin + a.prefix + "/staff#invite=" + bearer
	}
	if err != nil {
		writeError(w, err)
		return
	}
	if err := auditAccess(ctx, tx, p, action, id, ""); err != nil {
		writeError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, err)
		return
	}
	a.hub.notify()
	if link == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Link    string `json:"link"`
		Expires int64  `json:"expires_at"`
	}{link, expires})
}

func (a *server) redeemInvite(w http.ResponseWriter, r *http.Request) {
	if !allowAccess(w, &a.inviteLimiter, a.clientIP(r)) {
		return
	}
	var payload struct {
		Invite string `json:"invite"`
	}
	if err := readJSON(w, r, &payload); err != nil {
		writeError(w, errInvalid)
		return
	}
	if raw, err := base64.RawURLEncoding.Strict().DecodeString(payload.Invite); err != nil || len(raw) != 32 {
		writeError(w, errAuth)
		return
	}
	ctx := r.Context()
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		writeError(w, err)
		return
	}
	defer tx.Rollback()
	var id, version int64
	now := time.Now()
	err = tx.QueryRowContext(ctx, `SELECT f.id,c.version FROM faculty_invites i JOIN faculties f ON f.id=i.faculty_id
		JOIN faculty_credentials c ON c.faculty_id=f.id WHERE i.digest=? AND i.expires_at>? AND f.active=1`,
		a.store.mac("faculty invite", []byte(payload.Invite)), now.Unix()).Scan(&id, &version)
	if errors.Is(err, sql.ErrNoRows) {
		err = errAuth
	}
	if err != nil {
		writeError(w, err)
		return
	}
	token, err := startSession(ctx, tx, "staff", id, version, a.sessionClient(r), now)
	if err != nil {
		writeError(w, err)
		return
	}
	p, err := authenticate(ctx, tx, token, "staff")
	if err != nil {
		writeError(w, err)
		return
	}
	if err := auditAccess(ctx, tx, p, "invite_redeem", id, ""); err != nil {
		writeError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, err)
		return
	}
	a.finishLogin(w, token)
}

type sessionSummary struct {
	ID       string `json:"id"`
	Client   string `json:"client"`
	Created  int64  `json:"created_at"`
	LastSeen int64  `json:"last_seen"`
	Online   bool   `json:"online"`
}

type recentAttendance struct {
	Number int    `json:"number"`
	Status string `json:"status"`
}

type adminFaculty struct {
	faculty
	Sessions          []sessionSummary   `json:"sessions"`
	PasswordAvailable bool               `json:"password_available"`
	InviteExpires     int64              `json:"invite_expires_at"`
	RecentAttendance  []recentAttendance `json:"recent_attendance"`
	Absences          []absenceSummary   `json:"absences"`
}

type absenceSummary struct {
	ID     int64 `json:"id"`
	Number int   `json:"number"`
}

func (a *server) adminRoster(ctx context.Context, tx *sql.Tx, day string) ([]adminFaculty, error) {
	roster, err := faculties(ctx, tx, "")
	if err != nil {
		return nil, err
	}
	result := make([]adminFaculty, len(roster))
	positions := make(map[int64]int, len(roster))
	for i, f := range roster {
		result[i] = adminFaculty{faculty: f, Sessions: []sessionSummary{}, RecentAttendance: []recentAttendance{}, Absences: []absenceSummary{}}
		positions[f.ID] = i
	}
	// The latest committed advance records the outcome of the previous ticket.
	// Filter by the current counter and the last reset so undone advances and
	// earlier rounds cannot appear as today's attendance.
	history, err := tx.QueryContext(ctx, `WITH ranked AS (
		SELECT e.faculty_id,e.before_number,e.before_status,
		ROW_NUMBER() OVER (PARTITION BY e.faculty_id,e.before_number ORDER BY e.revision DESC) AS choice
		FROM queue_events e JOIN faculties f ON f.id=e.faculty_id
		WHERE e.action='next' AND e.before_number BETWEEN max(1,f.number-3) AND f.number-1
		AND e.revision>COALESCE((SELECT max(r.revision) FROM queue_events r WHERE r.faculty_id=e.faculty_id AND r.action='reset'),0)
	)
	SELECT faculty_id,before_number,before_status FROM ranked WHERE choice=1 ORDER BY faculty_id,before_number DESC`)
	if err != nil {
		return nil, err
	}
	defer history.Close()
	for history.Next() {
		var id int64
		var outcome recentAttendance
		if err := history.Scan(&id, &outcome.Number, &outcome.Status); err != nil {
			return nil, err
		}
		i := positions[id]
		result[i].RecentAttendance = append(result[i].RecentAttendance, outcome)
	}
	if err := history.Err(); err != nil {
		return nil, err
	}
	start, end, err := dayBounds(day)
	if err != nil {
		return nil, err
	}
	tickets, err := timeline(ctx, tx, start, end)
	if err != nil {
		return nil, err
	}
	for _, ticket := range tickets {
		if ticket.Status == "absent" {
			i := positions[ticket.FacultyID]
			result[i].Absences = append(result[i].Absences, absenceSummary{ID: ticket.ID, Number: ticket.Number})
		}
	}
	now := time.Now().Unix()
	rows, err := tx.QueryContext(ctx, `SELECT c.faculty_id,c.sealed_password IS NOT NULL,coalesce(i.expires_at,0)
		FROM faculty_credentials c LEFT JOIN faculty_invites i ON i.faculty_id=c.faculty_id AND i.expires_at>?`, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, expiry int64
		var available bool
		if err := rows.Scan(&id, &available, &expiry); err != nil {
			return nil, err
		}
		f := &result[positions[id]]
		f.PasswordAvailable = available
		f.InviteExpires = expiry
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sessions, err := tx.QueryContext(ctx, `SELECT s.faculty_id,s.display_id,s.client,s.created_at,s.last_seen FROM sessions s
		JOIN faculties f ON s.faculty_id=f.id JOIN faculty_credentials c ON c.faculty_id=f.id
		WHERE s.expires_at>? AND f.active=1 AND c.version=s.credential_version ORDER BY s.created_at DESC,s.display_id`, now)
	if err != nil {
		return nil, err
	}
	defer sessions.Close()
	a.presence.Lock()
	defer a.presence.Unlock()
	for sessions.Next() {
		var id int64
		var session sessionSummary
		if err := sessions.Scan(&id, &session.ID, &session.Client, &session.Created, &session.LastSeen); err != nil {
			return nil, err
		}
		session.Online = a.presence.count[session.ID] > 0
		i := positions[id]
		result[i].Sessions = append(result[i].Sessions, session)
	}
	return result, sessions.Err()
}

func (a *server) revokeSessions(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id, err := facultyPathID(r)
	if err != nil {
		writeError(w, err)
		return
	}
	sessionID := r.PathValue("session")
	if sessionID != "" && !sessionIDForm.MatchString(sessionID) {
		writeError(w, errMissing)
		return
	}
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		writeError(w, err)
		return
	}
	defer tx.Rollback()
	p, err := authenticate(ctx, tx, a.token(r), "admin")
	if err != nil {
		writeError(w, err)
		return
	}
	var exists bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM faculties WHERE id=?)", id).Scan(&exists); err != nil {
		writeError(w, err)
		return
	}
	if !exists {
		writeError(w, errMissing)
		return
	}
	action := "sessions_revoke_all"
	if sessionID == "" {
		_, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE faculty_id=?", id)
	} else {
		action = "session_revoke"
		var result sql.Result
		result, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE faculty_id=? AND display_id=?", id, sessionID)
		if err == nil {
			var affected int64
			affected, err = result.RowsAffected()
			if err == nil && affected == 0 {
				err = errMissing
			}
		}
	}
	if err != nil {
		writeError(w, err)
		return
	}
	if err := auditAccess(ctx, tx, p, action, id, sessionID); err != nil {
		writeError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, err)
		return
	}
	a.hub.notify()
	w.WriteHeader(http.StatusNoContent)
}

type presence struct {
	sync.Mutex
	count map[string]int
}

func (a *server) changePresence(id string, delta int) {
	a.presence.Lock()
	old := a.presence.count[id]
	next := old + delta
	if next == 0 {
		delete(a.presence.count, id)
	} else {
		a.presence.count[id] = next
	}
	a.presence.Unlock()
	if old == 0 || next == 0 {
		a.hub.notify()
	}
}
