package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

//go:embed schema-v2.sql
var schemaV2 string

//go:embed schema-v3.sql
var schemaV3 string

//go:embed schema-v4.sql
var schemaV4 string

//go:embed schema-v5.sql
var schemaV5 string

//go:embed schema-v6.sql
var schemaV6 string

//go:embed schema-v7.sql
var schemaV7 string

//go:embed schema-v8.sql
var schemaV8 string

//go:embed schema-v9.sql
var schemaV9 string

//go:embed schema-v10.sql
var schemaV10 string

const (
	sessionTTL = 12 * time.Hour
	maxNumber  = 999999999
	saltSize   = 16
)

var (
	errAuth       = errors.New("unauthorized")
	errForbidden  = errors.New("forbidden")
	errInvalid    = errors.New("invalid_input")
	errConflict   = errors.New("stale_revision")
	errOperation  = errors.New("operation_reused")
	errAttendance = errors.New("attendance_required")
	errAction     = errors.New("action_unavailable")
	errDuplicate  = errors.New("credential_in_use")
	errMissing    = errors.New("not_found")
	usernameForm  = regexp.MustCompile(`^[a-zA-Z0-9_.-]{3,48}$`)
	operationForm = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)
)

type store struct {
	now             func() time.Time
	db              *sql.DB
	key             []byte
	kdf             chan struct{}
	secrets         cipher.AEAD
	encryptionCheck []byte
}

func openStore(ctx context.Context, c config) (*store, error) {
	block, err := aes.NewCipher(c.encryptionKey)
	if err != nil {
		return nil, errors.New("invalid faculty password encryption key")
	}
	secrets, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	keyCheck := hmac.New(sha256.New, c.encryptionKey)
	keyCheck.Write([]byte("i2p-queue faculty password encryption key check v1"))
	absolute, err := filepath.Abs(c.dbPath)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(absolute), 0700); err != nil {
		return nil, err
	}
	dsn := url.URL{Scheme: "file", Path: absolute, RawQuery: "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_txlock=immediate"}
	db, err := sql.Open("sqlite", dsn.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &store{now: time.Now, db: db, key: c.staffKey, kdf: make(chan struct{}, 4), secrets: secrets, encryptionCheck: keyCheck.Sum(nil)}
	if err := s.initialize(ctx); err != nil {
		db.Close()
		return nil, err
	}
	return s, nil
}

func (s *store) initialize(ctx context.Context) error {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	// SQLite requires foreign keys to be off on the migration connection while
	// rebuilding referenced tables. Check every reference before committing.
	if _, err := conn.ExecContext(ctx, "PRAGMA foreign_keys=OFF"); err != nil {
		return err
	}
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	keyCheck := s.mac("configuration", []byte("staff lookup"))
	switch version {
	case 0:
		if _, err := tx.ExecContext(ctx, schema); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO settings VALUES ('staff_key', ?)", keyCheck); err != nil {
			return err
		}
	case 1, 2, 3, 4, 5, 6, 7, 8, 9, 10:
		var old []byte
		if err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='staff_key'").Scan(&old); err != nil {
			return err
		}
		if !hmac.Equal(old, keyCheck) {
			return errors.New("STAFF_LOOKUP_KEY does not match this database")
		}
	default:
		return errors.New("database schema is newer than this executable")
	}
	if version < 2 {
		if _, err := tx.ExecContext(ctx, schemaV2); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO settings VALUES ('encryption_key', ?)", s.encryptionCheck); err != nil {
			return err
		}
	} else {
		var old []byte
		if err := tx.QueryRowContext(ctx, "SELECT value FROM settings WHERE key='encryption_key'").Scan(&old); err != nil {
			return err
		}
		if !hmac.Equal(old, s.encryptionCheck) {
			return errors.New("FACULTY_PASSWORD_ENCRYPTION_KEY does not match this database")
		}
	}
	if version < 3 {
		if _, err := tx.ExecContext(ctx, schemaV3); err != nil {
			return err
		}
	}
	if version < 4 {
		if _, err := tx.ExecContext(ctx, schemaV4); err != nil {
			return err
		}
	}
	if version < 5 {
		if _, err := tx.ExecContext(ctx, schemaV5); err != nil {
			return err
		}
	}
	if version < 6 {
		if _, err := tx.ExecContext(ctx, schemaV6); err != nil {
			return err
		}
	}
	if version < 7 {
		if _, err := tx.ExecContext(ctx, schemaV7); err != nil {
			return err
		}
	}
	if version < 8 {
		if _, err := tx.ExecContext(ctx, schemaV8); err != nil {
			return err
		}
	}
	if version < 9 {
		if _, err := tx.ExecContext(ctx, schemaV9); err != nil {
			return err
		}
		if err := seedQueueDays(ctx, tx); err != nil {
			return err
		}
	}
	if version < 10 {
		if _, err := tx.ExecContext(ctx, schemaV10); err != nil {
			return err
		}
	}
	var admins int
	if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM admin_credentials").Scan(&admins); err != nil {
		return err
	}
	if admins == 0 {
		user, password := os.Getenv("ADMIN_USERNAME"), os.Getenv("ADMIN_PASSWORD")
		if !usernameForm.MatchString(user) || !validPassword(password) {
			return errors.New("fresh database requires a valid ADMIN_USERNAME and strong ADMIN_PASSWORD (16–128 bytes)")
		}
		hash, err := s.hash(ctx, password)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO admin_credentials(id, username, verifier) VALUES(1,?,?)", user, hash); err != nil {
			return err
		}
	}
	var invalidTable string
	err = tx.QueryRowContext(ctx, `SELECT "table" FROM pragma_foreign_key_check LIMIT 1`).Scan(&invalidTable)
	if err == nil {
		return fmt.Errorf("invalid foreign key in %s", invalidTable)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	_, err = conn.ExecContext(ctx, "PRAGMA foreign_keys=ON")
	return err
}

func validPassword(password string) bool {
	return len(password) >= 16 && len(password) <= 128 && strings.TrimSpace(password) == password &&
		utf8.ValidString(password) && !strings.ContainsFunc(password, unicode.IsControl)
}

func validStaffPIN(pin string) bool {
	if len(pin) != 6 {
		return false
	}
	for i := range len(pin) {
		if pin[i] < '0' || pin[i] > '9' {
			return false
		}
	}
	return true
}

// New PINs use the stable server key before Argon2 to prevent offline
// enumeration from a database-only leak. Legacy long passwords are unchanged.
func (s *store) staffVerifierInput(password string) string {
	if validStaffPIN(password) {
		return string(s.mac("staff pin verifier v1", []byte(password)))
	}
	return password
}

func (s *store) mac(purpose string, data []byte) []byte {
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte(purpose + "\x00"))
	mac.Write(data)
	return mac.Sum(nil)
}

func (s *store) derive(ctx context.Context, password string, salt []byte) ([]byte, error) {
	select {
	case s.kdf <- struct{}{}:
		defer func() { <-s.kdf }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	return argon2.IDKey([]byte(password), salt, 2, 32*1024, 1, 32), nil
}

func (s *store) hash(ctx context.Context, password string) ([]byte, error) {
	salt := make([]byte, saltSize)
	rand.Read(salt)
	hash, err := s.derive(ctx, password, salt)
	return append(salt, hash...), err
}

type querier interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type principal struct {
	Role      string `json:"role"`
	FacultyID int64  `json:"faculty_id,omitempty"`
	SessionID string `json:"-"`
}

func tokenHash(token string) []byte {
	digest := sha256.Sum256([]byte(token))
	return digest[:]
}

func (s *store) login(ctx context.Context, role, username, password string, client sessionClient) (string, error) {
	var hash []byte
	var id, version int64
	var row *sql.Row
	switch role {
	case "staff":
		row = s.db.QueryRowContext(ctx, `SELECT c.faculty_id,c.verifier,c.version FROM faculty_credentials c
			JOIN faculties f ON f.id=c.faculty_id WHERE c.lookup=? AND f.active=1`, s.mac("staff lookup", []byte(password)))
	case "admin":
		row = s.db.QueryRowContext(ctx, "SELECT id,verifier,version FROM admin_credentials WHERE username=?", username)
	default:
		return "", errAuth
	}
	err := row.Scan(&id, &hash, &version)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	found := err == nil
	if !found {
		hash = make([]byte, saltSize+32)
	}
	verifierInput := password
	if role == "staff" {
		verifierInput = s.staffVerifierInput(password)
	}
	digest, err := s.derive(ctx, verifierInput, hash[:saltSize])
	if err != nil {
		return "", err
	}
	if subtle.ConstantTimeCompare(digest, hash[saltSize:]) != 1 || !found {
		return "", errAuth
	}
	now := time.Now()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var eligible bool
	if role == "staff" {
		err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM faculties f JOIN faculty_credentials c ON c.faculty_id=f.id
			WHERE f.id=? AND f.active=1 AND c.version=?)`, id, version).Scan(&eligible)
	} else {
		err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM admin_credentials WHERE id=? AND version=?)", id, version).Scan(&eligible)
		id = 0
	}
	if err != nil {
		return "", err
	}
	if !eligible {
		return "", errAuth
	}
	token, err := startSession(ctx, tx, role, id, version, client, now)
	if err != nil {
		return "", err
	}
	return token, tx.Commit()
}

func authenticate(ctx context.Context, db querier, token, role string) (principal, error) {
	var p principal
	if len(token) != 64 {
		return p, errAuth
	}
	err := db.QueryRowContext(ctx, `SELECT s.role, coalesce(s.faculty_id,0),s.display_id FROM sessions s
		LEFT JOIN faculties f ON s.faculty_id=f.id
		LEFT JOIN faculty_credentials c ON c.faculty_id=f.id
		LEFT JOIN admin_credentials a ON a.id=1
		WHERE s.token=? AND s.expires_at>? AND
		((s.role='admin' AND s.credential_version=a.version) OR
		 (s.role='staff' AND f.active=1 AND s.credential_version=c.version))`, tokenHash(token), time.Now().Unix()).Scan(&p.Role, &p.FacultyID, &p.SessionID)
	if errors.Is(err, sql.ErrNoRows) {
		return p, errAuth
	}
	if err == nil && role != "" && p.Role != role {
		return p, errForbidden
	}
	return p, err
}

func (s *store) rotateAdmin(ctx context.Context, user, password string) error {
	if !usernameForm.MatchString(user) || !validPassword(password) {
		return errInvalid
	}
	hash, err := s.hash(ctx, password)
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "UPDATE admin_credentials SET username=?, verifier=?, version=version+1", user, hash); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE role='admin'"); err != nil {
		return err
	}
	return tx.Commit()
}

type publicFaculty struct {
	ID                 int64  `json:"faculty_id"`
	Name               string `json:"name"`
	PresentationRoom   string `json:"presentation_room,omitempty"`
	Position           int    `json:"position"`
	Number             int    `json:"number"`
	Status             string `json:"status"`
	Revision           int64  `json:"revision"`
	CallRevision       int64  `json:"call_revision,omitempty"`
	AwaitingAttendance bool   `json:"awaiting_attendance,omitempty"`
}

type faculty struct {
	publicFaculty
	Active     bool  `json:"active"`
	CanUndo    bool  `json:"can_undo"`
	ArchivedAt int64 `json:"archived_at,omitempty"`
}

const facultyFields = "id,name,presentation_room,position,number,status,revision,call_revision,active,can_undo,COALESCE(archived_at,0)"

type scanner interface{ Scan(...any) error }

func readFaculty(row scanner) (faculty, error) {
	var f faculty
	err := row.Scan(&f.ID, &f.Name, &f.PresentationRoom, &f.Position, &f.Number, &f.Status, &f.Revision, &f.CallRevision, &f.Active, &f.CanUndo, &f.ArchivedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = errMissing
	}
	return f, err
}

func faculties(ctx context.Context, q querier, where string, args ...any) ([]faculty, error) {
	rows, err := q.QueryContext(ctx, "SELECT "+facultyFields+" FROM faculties "+where+" ORDER BY position,id", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]faculty, 0)
	for rows.Next() {
		f, err := readFaculty(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, f)
	}
	return result, rows.Err()
}

type mutation struct {
	OperationID      string  `json:"operation_id"`
	Revision         int64   `json:"expected_revision"`
	Action           string  `json:"action,omitempty"`
	Name             string  `json:"name,omitempty"`
	Position         int     `json:"position,omitempty"`
	Active           *bool   `json:"active,omitempty"`
	Password         string  `json:"password,omitempty"`
	Confirm          bool    `json:"confirm,omitempty"`
	PresentationRoom *string `json:"presentation_room,omitempty"`
}

func normalizePresentationRoom(value string) (string, error) {
	if !utf8.ValidString(value) || strings.ContainsFunc(value, func(r rune) bool {
		return unicode.IsControl(r) || unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r) ||
			(unicode.Is(unicode.Cf, r) && r != '\u200c' && r != '\u200d')
	}) {
		return "", errInvalid
	}
	value = strings.TrimSpace(value)
	if utf8.RuneCountInString(value) > 80 {
		return "", errInvalid
	}
	if value == "اتاق" {
		return "", nil
	}
	return value, nil
}

func (s *store) mutate(ctx context.Context, token, role, kind string, id int64, m mutation) (faculty, bool, error) {
	var f faculty
	if !operationForm.MatchString(m.OperationID) || (kind == "create" && m.Revision != 0) || (kind != "create" && m.Revision < 1) {
		return f, false, errInvalid
	}
	p, err := authenticate(ctx, s.db, token, role)
	if err != nil {
		return f, false, err
	}
	if m.PresentationRoom != nil {
		if role != "admin" {
			return f, false, errForbidden
		}
		if kind != "create" && kind != "edit" {
			return f, false, errInvalid
		}
	}
	if role == "staff" {
		id = p.FacultyID
	}
	actor := role
	if id != 0 && role == "staff" {
		actor = fmt.Sprintf("staff:%d", id)
	}
	command, err := json.Marshal(m)
	if err != nil {
		return f, false, err
	}
	fingerprint := s.mac(fmt.Sprintf("operation:%s:%d", kind, id), command)

	var verifier []byte
	if (kind == "create" || kind == "password") && validStaffPIN(m.Password) {
		verifier, err = s.hash(ctx, s.staffVerifierInput(m.Password))
		if err != nil {
			return f, false, err
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return f, false, err
	}
	defer tx.Rollback()
	p, err = authenticate(ctx, tx, token, role)
	if err != nil {
		return f, false, err
	}
	var oldFingerprint []byte
	var oldResult []byte
	err = tx.QueryRowContext(ctx, "SELECT fingerprint,result FROM operations WHERE actor=? AND operation_id=?", actor, m.OperationID).Scan(&oldFingerprint, &oldResult)
	if err == nil {
		if !hmac.Equal(fingerprint, oldFingerprint) {
			return f, false, errOperation
		}
		err = json.Unmarshal(oldResult, &f)
		return f, false, err
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return f, false, err
	}
	if (kind == "create" || kind == "password") && !validStaffPIN(m.Password) {
		return f, false, errInvalid
	}
	now := s.now()
	day := dayKey(now)
	if err := rollQueueDay(ctx, tx, day); err != nil {
		return f, false, err
	}
	if kind != "create" {
		f, err = readFaculty(tx.QueryRowContext(ctx, "SELECT "+facultyFields+" FROM faculties WHERE id=?", id))
		if err != nil {
			return f, false, err
		}
		if f.Revision != m.Revision {
			return f, false, errConflict
		}
	}
	stamp := now.Unix()
	switch kind {
	case "create", "edit":
		name := strings.TrimSpace(m.Name)
		if name == "" || utf8.RuneCountInString(name) > 80 || m.Position < 1 || m.Position > 9999 ||
			strings.ContainsFunc(name, func(r rune) bool { return (unicode.IsControl(r) || unicode.Is(unicode.Cf, r)) && r != '\u200c' }) {
			return f, false, errInvalid
		}
		room := f.PresentationRoom
		if m.PresentationRoom != nil {
			room, err = normalizePresentationRoom(*m.PresentationRoom)
			if err != nil {
				return f, false, err
			}
		}
		active := true
		if m.Active != nil {
			active = *m.Active
		} else if kind == "edit" {
			active = f.Active
		}
		if kind == "edit" && f.ArchivedAt != 0 && active {
			return f, false, errAction
		}
		if kind == "edit" && f.Active && !active && !m.Confirm {
			return f, false, errAction
		}
		if kind == "create" {
			err = tx.QueryRowContext(ctx, "INSERT INTO faculties(name,presentation_room,position,active,updated_at,queue_day) VALUES(?,?,?,?,?,?) RETURNING id", name, room, m.Position, active, stamp, day).Scan(&id)
			if err == nil {
				err = s.setStaffCredential(ctx, tx, id, m.Password, verifier)
			}
		} else {
			_, err = tx.ExecContext(ctx, "UPDATE faculties SET name=?,presentation_room=?,position=?,active=?,updated_at=?,revision=revision+1 WHERE id=?", name, room, m.Position, active, stamp, id)
			if err == nil && f.Active && !active {
				err = invalidateFacultyAccess(ctx, tx, id)
				if err == nil {
					err = auditAccess(ctx, tx, p, "faculty_deactivate", id, "")
				}
			}
		}
	case "password":
		err = s.setStaffCredential(ctx, tx, id, m.Password, verifier)
		if err == nil {
			_, err = tx.ExecContext(ctx, "UPDATE faculties SET updated_at=?,revision=revision+1 WHERE id=?", stamp, id)
			if err == nil {
				err = auditAccess(ctx, tx, p, "password_rotate", id, "")
			}
		}
	case "archive", "restore":
		if role != "admin" {
			return f, false, errForbidden
		}
		archive := kind == "archive"
		if !m.Confirm || archive == (f.ArchivedAt != 0) {
			return f, false, errAction
		}
		var marker any
		if archive {
			marker = stamp
		}
		_, err = tx.ExecContext(ctx, "UPDATE faculties SET archived_at=?,active=?,updated_at=?,revision=revision+1 WHERE id=?", marker, !archive, stamp, id)
		if err == nil && archive {
			err = invalidateFacultyAccess(ctx, tx, id)
		}
		if err == nil {
			err = auditAccess(ctx, tx, p, "faculty_"+kind, id, "")
		}
	case "action":
		if f.ArchivedAt != 0 {
			return f, false, errAction
		}
		err = applyQueueAction(ctx, tx, f, actor, p, m, now)
	default:
		return f, false, errInvalid
	}
	if err != nil {
		return f, false, err
	}
	f, err = readFaculty(tx.QueryRowContext(ctx, "SELECT "+facultyFields+" FROM faculties WHERE id=?", id))
	if err != nil {
		return f, false, err
	}
	result, err := json.Marshal(f)
	if err != nil {
		return f, false, err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO operations VALUES(?,?,?,?)", actor, m.OperationID, fingerprint, string(result)); err != nil {
		return f, false, err
	}
	if err := tx.Commit(); err != nil {
		return f, false, err
	}
	return f, true, nil
}

func (s *store) setStaffCredential(ctx context.Context, tx *sql.Tx, id int64, password string, hash []byte) error {
	lookup := s.mac("staff lookup", []byte(password))
	var exists bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM faculty_credentials WHERE lookup=?)", lookup).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return errDuplicate
	}
	sealed := s.secrets.Seal(nil, nil, []byte(password), facultyPasswordAAD(id))
	if _, err := tx.ExecContext(ctx, `INSERT INTO faculty_credentials(faculty_id,lookup,verifier,sealed_password) VALUES(?,?,?,?)
		ON CONFLICT(faculty_id) DO UPDATE SET lookup=excluded.lookup,verifier=excluded.verifier,version=version+1,sealed_password=excluded.sealed_password`, id, lookup, hash, sealed); err != nil {
		return err
	}
	return invalidateFacultyAccess(ctx, tx, id)
}

func applyQueueAction(ctx context.Context, tx *sql.Tx, f faculty, actor string, p principal, m mutation, now time.Time) error {
	number, status, canUndo := f.Number, f.Status, true
	callRevision := f.CallRevision
	switch m.Action {
	case "next":
		if status == "called" {
			return errAttendance
		}
		if (status != "idle" && !m.Confirm) || number == maxNumber {
			return errAction
		}
		number++
		status, callRevision = "called", f.Revision+1
	case "present", "absent":
		if status != "called" {
			return errAction
		}
		status = "absent"
		if m.Action == "present" {
			status = "presenting"
		}
	case "undo":
		if !f.CanUndo {
			return errAction
		}
		err := tx.QueryRowContext(ctx, `SELECT before_number,before_status FROM queue_events
			WHERE faculty_id=? ORDER BY revision DESC LIMIT 1`, f.ID).Scan(&number, &status)
		if err != nil {
			return err
		}
		canUndo = false
	case "reset":
		if p.Role != "admin" {
			return errForbidden
		}
		if !m.Confirm || status == "idle" {
			return errAction
		}
		number, status, canUndo = 0, "idle", false
	default:
		return errInvalid
	}
	if _, err := tx.ExecContext(ctx, "UPDATE faculties SET number=?,status=?,can_undo=?,revision=revision+1,call_revision=?,updated_at=? WHERE id=?", number, status, canUndo, callRevision, now.Unix(), f.ID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO queue_events(faculty_id,faculty_name,actor,actor_session,operation_id,action,before_number,before_status,after_number,after_status,revision,created_at,queue_day,presentation_room)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, f.ID, f.Name, actor, p.SessionID, m.OperationID, m.Action, f.Number, f.Status, number,
		status, f.Revision+1, now.Unix(), dayKey(now), f.PresentationRoom)
	return err
}
