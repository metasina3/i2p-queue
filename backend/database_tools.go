package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"time"
)

type databaseStats struct {
	Version     int              `json:"schema_version"`
	Counts      map[string]int64 `json:"counts"`
	EventDays   map[string]int64 `json:"events_by_tehran_day"`
	HistoryDays []string         `json:"history_days"`
}

func openExistingDB(path string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(absolute)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() == 0 {
		return nil, errors.New("database must be an existing, non-empty file")
	}
	dsn := url.URL{Scheme: "file", Path: absolute, RawQuery: "mode=ro&_pragma=busy_timeout(5000)"}
	db, err := sql.Open("sqlite", dsn.String())
	if err == nil {
		db.SetMaxOpenConns(1)
	}
	return db, err
}

func inspectDB(ctx context.Context, db *sql.DB) (databaseStats, error) {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return databaseStats{}, err
	}
	defer tx.Rollback()
	stats := databaseStats{Counts: map[string]int64{}, EventDays: map[string]int64{}}
	if err := tx.QueryRowContext(ctx, "PRAGMA user_version").Scan(&stats.Version); err != nil {
		return stats, err
	}
	if stats.Version < 1 {
		return stats, errors.New("SQLite file is not an initialized queue database")
	}
	var integrity string
	if err := tx.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity); err != nil {
		return stats, err
	}
	if integrity != "ok" {
		return stats, errors.New("SQLite integrity check failed")
	}
	var violation string
	err = tx.QueryRowContext(ctx, `SELECT "table" FROM pragma_foreign_key_check LIMIT 1`).Scan(&violation)
	if err == nil {
		return stats, fmt.Errorf("foreign key check failed in %s", violation)
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return stats, err
	}
	for _, table := range []string{"faculties", "queue_events", "settings", "operations", "faculty_credentials", "admin_credentials", "sessions", "faculty_invites", "display_palette", "public_qr", "access_audit"} {
		var exists bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?)", table).Scan(&exists); err != nil {
			return stats, err
		}
		if exists {
			var n int64
			if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM "+table).Scan(&n); err != nil {
				return stats, err
			}
			stats.Counts[table] = n
		}
	}
	rows, err := tx.QueryContext(ctx, "SELECT created_at,count(*) FROM queue_events GROUP BY created_at")
	if err != nil {
		return stats, err
	}
	for rows.Next() {
		var stamp, count int64
		if err := rows.Scan(&stamp, &count); err != nil {
			rows.Close()
			return stats, err
		}
		stats.EventDays[dayKey(time.Unix(stamp, 0))] += count
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return stats, err
	}
	stats.HistoryDays, err = historyDays(ctx, tx)
	return stats, err
}

func printDatabaseDiagnostics(ctx context.Context, path string, out io.Writer) error {
	db, err := openExistingDB(path)
	if err != nil {
		return err
	}
	defer db.Close()
	stats, err := inspectDB(ctx, db)
	if err != nil {
		return err
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	enc := json.NewEncoder(out)
	enc.SetIndent("", "  ")
	return enc.Encode(struct {
		Path string `json:"path"`
		databaseStats
	}{absolute, stats})
}

func snapshotDatabase(ctx context.Context, source, destination string, out io.Writer) error {
	if _, err := os.Lstat(destination); !errors.Is(err, os.ErrNotExist) {
		return errors.New("database destination must be a new file")
	}
	db, err := openExistingDB(source)
	if err != nil {
		return err
	}
	defer db.Close()
	before, err := inspectDB(ctx, db)
	if err != nil {
		return err
	}
	destination, err = filepath.Abs(destination)
	if err != nil {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(destination), ".i2p-snapshot-*")
	if err != nil {
		return err
	}
	defer os.Remove(temp.Name())
	if err := temp.Close(); err != nil {
		return err
	}
	if _, err := db.ExecContext(ctx, "VACUUM INTO ?", temp.Name()); err != nil {
		return err
	}
	copyDB, err := openExistingDB(temp.Name())
	if err != nil {
		return err
	}
	after, err := inspectDB(ctx, copyDB)
	copyDB.Close()
	if err != nil {
		return err
	}
	if !reflect.DeepEqual(before, after) {
		return errors.New("source and copy differ; stop the queue and retry")
	}
	if err := syncPath(temp.Name()); err != nil {
		return err
	}
	if err := os.Link(temp.Name(), destination); err != nil {
		return err
	}
	if err := syncPath(filepath.Dir(destination)); err != nil {
		return err
	}
	enc := json.NewEncoder(out)
	enc.SetIndent("", "  ")
	return enc.Encode(after)
}
