package main

import (
	"context"
	"database/sql"
	"net/http"
	"time"
	_ "time/tzdata"
)

type timelineTicket struct {
	ID           int64  `json:"id"`
	FacultyID    int64  `json:"faculty_id"`
	Number       int    `json:"number"`
	Round        int    `json:"round"`
	Status       string `json:"status"`
	CalledAt     int64  `json:"called_at"`
	AttendanceAt int64  `json:"attendance_at,omitempty"`
	Current      bool   `json:"current"`
}

// Only the effective queue actions form the timeline. Undo cancels exactly
// the preceding queue event (not intervening metadata edits). Reset starts a
// new round without erasing any of the earlier calls. Restrict the result to
// calls made on the selected local day, including outcomes recorded later.
func timeline(ctx context.Context, tx *sql.Tx, start, end int64) ([]timelineTicket, error) {
	rows, err := tx.QueryContext(ctx, `WITH ordered AS (
		SELECT id,faculty_id,action,after_number,after_status,revision,created_at,
		LEAD(action) OVER (PARTITION BY faculty_id ORDER BY revision) AS following
		FROM queue_events
	), effective AS (
		SELECT * FROM ordered WHERE action<>'undo' AND COALESCE(following,'')<>'undo'
	), segments AS (
		SELECT *,
		SUM(CASE WHEN action IN ('next','reset') THEN 1 ELSE 0 END) OVER w AS slot,
		1+SUM(CASE WHEN action='reset' THEN 1 ELSE 0 END) OVER w AS round
		FROM effective
		WINDOW w AS (PARTITION BY faculty_id ORDER BY revision ROWS UNBOUNDED PRECEDING)
	), tickets AS (
		SELECT faculty_id,slot,MAX(round) AS round,
		MAX(CASE WHEN action='next' THEN id END) AS call_id,
		MAX(CASE WHEN action='next' THEN after_number END) AS number,
		MAX(CASE WHEN action='next' THEN created_at END) AS called_at,
		MAX(CASE WHEN action IN ('present','absent') THEN after_status END) AS attendance,
		MAX(CASE WHEN action IN ('present','absent') THEN created_at END) AS attendance_at
		FROM segments GROUP BY faculty_id,slot
	), marked AS (
		SELECT *,MAX(slot) OVER (PARTITION BY faculty_id) AS last_slot FROM tickets
	)
	SELECT call_id,faculty_id,number,round,
		COALESCE(attendance,CASE WHEN slot=last_slot THEN 'called' ELSE 'idle' END),
		called_at,COALESCE(attendance_at,0),slot=last_slot
	FROM marked WHERE call_id IS NOT NULL AND called_at>=? AND called_at<?
	ORDER BY faculty_id,call_id DESC`, start, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]timelineTicket, 0)
	for rows.Next() {
		var ticket timelineTicket
		if err := rows.Scan(&ticket.ID, &ticket.FacultyID, &ticket.Number, &ticket.Round, &ticket.Status,
			&ticket.CalledAt, &ticket.AttendanceAt, &ticket.Current); err != nil {
			return nil, err
		}
		result = append(result, ticket)
	}
	return result, rows.Err()
}

func (a *server) timeline(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		writeError(w, err)
		return
	}
	defer tx.Rollback()
	if _, err := authenticate(ctx, tx, a.token(r), "admin"); err != nil {
		writeError(w, err)
		return
	}
	iran, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		writeError(w, err)
		return
	}
	day, err := time.ParseInLocation(time.DateOnly, r.URL.Query().Get("day"), iran)
	if err != nil || day.Year() < 1 || day.Format(time.DateOnly) != r.URL.Query().Get("day") {
		writeError(w, errInvalid)
		return
	}
	tickets, err := timeline(ctx, tx, day.Unix(), day.AddDate(0, 0, 1).Unix())
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tickets)
}
