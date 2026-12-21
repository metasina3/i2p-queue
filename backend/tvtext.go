package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
)

type tvTextSizes struct {
	Faculty int `json:"faculty"`
	Room    int `json:"room"`
	Number  int `json:"number"`
}

type tvTextLayout struct {
	tvTextSizes
	Revision int64 `json:"revision"`
}

const tvTextKey = "tv_text"

func (sizes tvTextSizes) valid() bool {
	for _, size := range []int{sizes.Faculty, sizes.Room, sizes.Number} {
		if size < 70 || size > 140 || size%5 != 0 {
			return false
		}
	}
	return true
}

func readTVText(ctx context.Context, q querier) (tvTextLayout, error) {
	var encoded []byte
	err := q.QueryRowContext(ctx, "SELECT value FROM settings WHERE key=?", tvTextKey).Scan(&encoded)
	if errors.Is(err, sql.ErrNoRows) {
		return tvTextLayout{tvTextSizes{100, 100, 100}, 1}, nil
	}
	var layout tvTextLayout
	if err != nil {
		return layout, err
	}
	err = json.Unmarshal(encoded, &layout)
	if err == nil && (!layout.tvTextSizes.valid() || layout.Revision < 1) {
		err = errors.New("invalid stored TV text sizes")
	}
	return layout, err
}

func (a *server) putTVText(w http.ResponseWriter, r *http.Request) {
	var req struct {
		tvTextSizes
		Revision int64 `json:"expected_revision"`
	}
	if err := readJSON(w, r, &req); err != nil || !req.tvTextSizes.valid() || req.Revision < 1 {
		writeError(w, errInvalid)
		return
	}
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
	saved, err := readTVText(ctx, tx)
	if err != nil {
		writeError(w, err)
		return
	}
	if saved.tvTextSizes == req.tvTextSizes {
		writeJSON(w, http.StatusOK, saved)
		return
	}
	if saved.Revision != req.Revision {
		writeError(w, errConflict)
		return
	}
	saved = tvTextLayout{req.tvTextSizes, saved.Revision + 1}
	encoded, err := json.Marshal(saved)
	if err == nil {
		_, err = tx.ExecContext(ctx, "INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
			tvTextKey, encoded)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		writeError(w, err)
		return
	}
	a.hub.notify()
	writeJSON(w, http.StatusOK, saved)
}
