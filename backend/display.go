package main

import (
	"context"
	"net/http"
	"regexp"
	"strings"
)

type stateColors struct {
	Idle       string `json:"idle"`
	Called     string `json:"called"`
	Presenting string `json:"presenting"`
	Absent     string `json:"absent"`
}

type displayPalette struct {
	stateColors
	Revision int64 `json:"revision"`
}

type paletteUpdate struct {
	stateColors
	Revision int64 `json:"expected_revision"`
}

var colorForm = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

func readPalette(ctx context.Context, q querier) (displayPalette, error) {
	var p displayPalette
	err := q.QueryRowContext(ctx, "SELECT idle,called,presenting,absent,revision FROM display_palette WHERE id=1").
		Scan(&p.Idle, &p.Called, &p.Presenting, &p.Absent, &p.Revision)
	return p, err
}

func (s *store) updatePalette(ctx context.Context, token string, update paletteUpdate) (displayPalette, bool, error) {
	var empty displayPalette
	if update.Revision < 1 {
		return empty, false, errInvalid
	}
	for _, color := range []*string{&update.Idle, &update.Called, &update.Presenting, &update.Absent} {
		if !colorForm.MatchString(*color) {
			return empty, false, errInvalid
		}
		*color = strings.ToLower(*color)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return empty, false, err
	}
	defer tx.Rollback()
	if _, err := authenticate(ctx, tx, token, "admin"); err != nil {
		return empty, false, err
	}
	p, err := readPalette(ctx, tx)
	if err != nil {
		return empty, false, err
	}
	if p.stateColors == update.stateColors {
		return p, false, nil
	}
	if p.Revision != update.Revision {
		return empty, false, errConflict
	}
	_, err = tx.ExecContext(ctx, "UPDATE display_palette SET idle=?,called=?,presenting=?,absent=?,revision=revision+1 WHERE id=1",
		update.Idle, update.Called, update.Presenting, update.Absent)
	if err != nil {
		return empty, false, err
	}
	if err := tx.Commit(); err != nil {
		return empty, false, err
	}
	return displayPalette{update.stateColors, p.Revision + 1}, true, nil
}

func (a *server) getPalette(w http.ResponseWriter, r *http.Request) {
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
	p, err := readPalette(ctx, tx)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (a *server) putPalette(w http.ResponseWriter, r *http.Request) {
	var update paletteUpdate
	if err := readJSON(w, r, &update); err != nil {
		writeError(w, err)
		return
	}
	p, changed, err := a.store.updatePalette(r.Context(), a.token(r), update)
	if err != nil {
		writeError(w, err)
		return
	}
	if changed {
		a.hub.notify()
	}
	writeJSON(w, http.StatusOK, p)
}
