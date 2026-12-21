package main

import (
	"context"
	"net/http"
)

type qrLayout struct {
	Position string `json:"position"`
	Size     int    `json:"size"`
	Revision int64  `json:"revision"`
}

func readQR(ctx context.Context, q querier) (qrLayout, error) {
	var layout qrLayout
	err := q.QueryRowContext(ctx, "SELECT position,size,revision FROM public_qr WHERE id=1").
		Scan(&layout.Position, &layout.Size, &layout.Revision)
	return layout, err
}

func (a *server) updateQR(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Position string `json:"position"`
		Size     int    `json:"size"`
		Revision int64  `json:"expected_revision"`
	}
	if err := readJSON(w, r, &req); err != nil || req.Size < 120 || req.Size > 240 || req.Revision < 1 ||
		(req.Position != "left" && req.Position != "center" && req.Position != "right") {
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
	layout, err := readQR(ctx, tx)
	if err != nil {
		writeError(w, err)
		return
	}
	if layout.Size == req.Size && layout.Position == req.Position {
		writeJSON(w, http.StatusOK, layout)
		return
	}
	if layout.Revision != req.Revision {
		writeError(w, errConflict)
		return
	}
	_, err = tx.ExecContext(ctx, "UPDATE public_qr SET position=?,size=?,revision=revision+1 WHERE id=1", req.Position, req.Size)
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		writeError(w, err)
		return
	}
	a.hub.notify()
	writeJSON(w, http.StatusOK, qrLayout{req.Position, req.Size, layout.Revision + 1})
}
