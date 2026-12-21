package main

import (
	"context"
	"database/sql"
	"time"
	_ "time/tzdata"
)

var tehran = func() *time.Location {
	location, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		panic(err)
	}
	return location
}()

func dayKey(now time.Time) string {
	return now.In(tehran).Format(time.DateOnly)
}

func nextMidnight(now time.Time) time.Time {
	local := now.In(tehran)
	return time.Date(local.Year(), local.Month(), local.Day()+1, 0, 0, 0, 0, tehran)
}

// Older databases did not track the workday. Derive it from the most recent
// effective call or reset, even if attendance was recorded after midnight.
func seedQueueDays(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, `WITH ordered AS (
		SELECT faculty_id, action, created_at, revision,
		 LEAD(action) OVER (PARTITION BY faculty_id ORDER BY revision) AS following
		FROM queue_events
	), latest AS (
		SELECT faculty_id, created_at, ROW_NUMBER() OVER (PARTITION BY faculty_id ORDER BY revision DESC) AS rank
		FROM ordered WHERE action IN ('next','reset') AND COALESCE(following,'') <> 'undo'
	)
	SELECT faculty_id, created_at FROM latest WHERE rank=1`)
	if err != nil {
		return err
	}
	days := map[int64]string{}
	for rows.Next() {
		var id, stamp int64
		if err := rows.Scan(&id, &stamp); err != nil {
			rows.Close()
			return err
		}
		days[id] = dayKey(time.Unix(stamp, 0))
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for id, day := range days {
		if _, err := tx.ExecContext(ctx, "UPDATE faculties SET queue_day=? WHERE id=?", day, id); err != nil {
			return err
		}
	}
	return nil
}

// Midnight clears only the current projection. No queue event is created.
func rollQueueDay(ctx context.Context, tx *sql.Tx, day string) error {
	_, err := tx.ExecContext(ctx, `UPDATE faculties SET queue_day=?,number=0,status='idle',can_undo=0,
		call_revision=0,revision=revision+CASE WHEN queue_day='' THEN 0 ELSE 1 END WHERE queue_day<?`, day, day)
	return err
}

func (a *server) announceMidnight(ctx context.Context) {
	for {
		timer := time.NewTimer(time.Until(nextMidnight(time.Now())))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
			a.hub.notify()
		}
	}
}
