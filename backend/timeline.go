package main

import (
	"context"
	"database/sql"
	"net/http"
	"time"
)

type timelineTicket struct {
	ID           int64   `json:"id"`
	FacultyID    int64   `json:"faculty_id"`
	FacultyName  *string `json:"faculty_name,omitempty"`
	Room         *string `json:"presentation_room,omitempty"`
	Day          string  `json:"day"`
	Number       int     `json:"number"`
	Round        int     `json:"round"`
	Status       string  `json:"status"`
	CalledAt     int64   `json:"called_at"`
	AttendanceAt int64   `json:"attendance_at,omitempty"`
	Current      bool    `json:"current"`
}

// Only the effective queue actions form the timeline. Undo cancels exactly
// the preceding queue event (not intervening metadata edits). Reset starts a
// new round without erasing any of the earlier calls. Restrict the result to
// calls made on the selected local day, including outcomes recorded later.
func timeline(ctx context.Context, tx *sql.Tx, start, end int64) ([]timelineTicket, error) {
	rows, err := tx.QueryContext(ctx, `WITH ordered AS (
		SELECT id,faculty_id,faculty_name,presentation_room,queue_day,action,after_number,after_status,revision,created_at,
		LEAD(action) OVER (PARTITION BY faculty_id ORDER BY revision) AS following
		FROM queue_events
	), effective AS (
		SELECT * FROM ordered WHERE action<>'undo' AND COALESCE(following,'')<>'undo'
	), segments AS (
		SELECT *,
		SUM(CASE WHEN action IN ('next','reset') THEN 1 ELSE 0 END) OVER w AS slot,
		1+SUM(CASE WHEN action='reset' THEN 1 ELSE 0 END) OVER (
			PARTITION BY faculty_id,COALESCE(queue_day,'') ORDER BY revision ROWS UNBOUNDED PRECEDING
		) AS round
		FROM effective
		WINDOW w AS (PARTITION BY faculty_id ORDER BY revision ROWS UNBOUNDED PRECEDING)
	), tickets AS (
		SELECT faculty_id,slot,MAX(CASE WHEN action='next' THEN round END) AS round,
		MAX(CASE WHEN action='next' THEN faculty_name END) AS faculty_name,
		MAX(CASE WHEN action='next' THEN presentation_room END) AS presentation_room,
		MAX(CASE WHEN action='next' THEN id END) AS call_id,
		MAX(CASE WHEN action='next' THEN after_number END) AS number,
		MAX(CASE WHEN action='next' THEN created_at END) AS called_at,
		MAX(CASE WHEN action IN ('present','absent') THEN after_status END) AS attendance,
		MAX(CASE WHEN action IN ('present','absent') THEN created_at END) AS attendance_at
		FROM segments GROUP BY faculty_id,slot
	), marked AS (
		SELECT *,MAX(slot) OVER (PARTITION BY faculty_id) AS last_slot FROM tickets
	)
	SELECT call_id,faculty_id,faculty_name,presentation_room,number,round,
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
		if err := rows.Scan(&ticket.ID, &ticket.FacultyID, &ticket.FacultyName, &ticket.Room, &ticket.Number, &ticket.Round, &ticket.Status,
			&ticket.CalledAt, &ticket.AttendanceAt, &ticket.Current); err != nil {
			return nil, err
		}
		ticket.Day = dayKey(time.Unix(ticket.CalledAt, 0))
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
	query := r.URL.Query()
	start, end, err := timelineBounds(query.Get("day"), query.Get("from"), query.Get("to"))
	if err != nil {
		writeError(w, err)
		return
	}
	tickets, err := timeline(ctx, tx, start, end)
	if err != nil {
		writeError(w, err)
		return
	}
	today := dayKey(a.store.now())
	for i := range tickets {
		tickets[i].Current = tickets[i].Current && tickets[i].Day == today
	}
	writeJSON(w, http.StatusOK, tickets)
}

func dayBounds(value string) (int64, int64, error) {
	day, err := time.ParseInLocation(time.DateOnly, value, tehran)
	if err != nil || day.Year() < 1 || day.Format(time.DateOnly) != value {
		return 0, 0, errInvalid
	}
	return day.Unix(), day.AddDate(0, 0, 1).Unix(), nil
}

func timelineBounds(day, from, to string) (int64, int64, error) {
	if day != "" && from == "" && to == "" {
		return dayBounds(day)
	}
	if day != "" || from == "" || to == "" || from > to {
		return 0, 0, errInvalid
	}
	start, _, err := dayBounds(from)
	if err != nil {
		return 0, 0, err
	}
	_, end, err := dayBounds(to)
	return start, end, err
}

func historyDays(ctx context.Context, q querier) ([]string, error) {
	rows, err := q.QueryContext(ctx, `WITH ordered AS (
		SELECT action,created_at,LEAD(action) OVER (PARTITION BY faculty_id ORDER BY revision) AS following
		FROM queue_events
	) SELECT DISTINCT created_at FROM ordered WHERE action='next' AND COALESCE(following,'')<>'undo' ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	days := []string{}
	for rows.Next() {
		var stamp int64
		if err := rows.Scan(&stamp); err != nil {
			return nil, err
		}
		day := dayKey(time.Unix(stamp, 0))
		if len(days) == 0 || day != days[len(days)-1] {
			days = append(days, day)
		}
	}
	return days, rows.Err()
}

func (a *server) historyDays(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if _, err := authenticate(ctx, a.store.db, a.token(r), "admin"); err != nil {
		writeError(w, err)
		return
	}
	days, err := historyDays(ctx, a.store.db)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, days)
}
