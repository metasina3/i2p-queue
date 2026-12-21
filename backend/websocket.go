package main

import (
	"context"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

type hub struct {
	sync.Mutex
	listeners map[chan struct{}]struct{}
	closed    bool
}

func (h *hub) subscribe() (chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	h.Lock()
	if h.closed {
		close(ch)
	} else {
		h.listeners[ch] = struct{}{}
	}
	h.Unlock()
	return ch, func() {
		h.Lock()
		delete(h.listeners, ch)
		h.Unlock()
	}
}

func (h *hub) notify() {
	h.Lock()
	defer h.Unlock()
	for ch := range h.listeners {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

func (h *hub) close() {
	h.Lock()
	defer h.Unlock()
	h.closed = true
	for ch := range h.listeners {
		close(ch)
		delete(h.listeners, ch)
	}
}

const heartbeat = 10 * time.Second

func (a *server) websocket(w http.ResponseWriter, r *http.Request) {
	role := r.URL.Query().Get("scope")
	if role != "" && role != "staff" && role != "admin" {
		writeError(w, errInvalid)
		return
	}
	if r.Header.Get("Origin") != a.origin {
		writeError(w, errForbidden)
		return
	}
	token := a.token(r)
	if role == "" {
		role = "public"
	} else if _, err := authenticate(r.Context(), a.store.db, token, role); err != nil {
		// Upgrade so the browser receives an explicit session-expiry close code.
		if err != errAuth && err != errForbidden {
			writeError(w, err)
			return
		}
	}
	select {
	case a.socketSlots <- struct{}{}:
		defer func() { <-a.socketSlots }()
	default:
		w.WriteHeader(http.StatusServiceUnavailable)
		return
	}
	upgrader := websocket.Upgrader{
		HandshakeTimeout: 5 * time.Second,
		CheckOrigin:      func(r *http.Request) bool { return r.Header.Get("Origin") == a.origin },
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()
	conn.SetReadLimit(128)
	conn.SetReadDeadline(time.Now().Add(3 * heartbeat))
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(3 * heartbeat))
	})
	done := make(chan struct{})
	go func() {
		defer close(done)
		// Application messages from clients are outside the protocol.
		_, _, _ = conn.ReadMessage()
	}()

	updates, remove := a.hub.subscribe()
	defer remove()
	snapshot := func() bool {
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		state, err := a.snapshot(ctx, token, role)
		cancel()
		deadline := time.Now().Add(3 * time.Second)
		if err != nil {
			if err == errAuth || err == errForbidden {
				_ = conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(4401, "session ended"), deadline)
			}
			return false
		}
		conn.SetWriteDeadline(deadline)
		return conn.WriteJSON(state) == nil
	}
	var staffID string
	if role == "staff" {
		if p, err := authenticate(r.Context(), a.store.db, token, role); err == nil {
			staffID = p.SessionID
			a.changePresence(staffID, 1)
			defer a.changePresence(staffID, -1)
			if err := a.touchSession(r.Context(), staffID); err != nil {
				return
			}
		}
	}
	if !snapshot() {
		return
	}
	ticker := time.NewTicker(heartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case _, ok := <-updates:
			if !ok || !snapshot() {
				return
			}
		case <-ticker.C:
			if staffID != "" {
				if err := a.touchSession(r.Context(), staffID); err != nil {
					return
				}
			}
			deadline := time.Now().Add(3 * time.Second)
			if err := conn.WriteControl(websocket.PingMessage, nil, deadline); err != nil || !snapshot() {
				return
			}
		}
	}
}

func (a *server) touchSession(ctx context.Context, id string) error {
	now := time.Now().Unix()
	_, err := a.store.db.ExecContext(ctx, "UPDATE sessions SET last_seen=? WHERE display_id=? AND expires_at>? AND last_seen<?", now, id, now, now-9)
	return err
}

type liveSnapshot struct {
	QR        qrLayout       `json:"qr"`
	TVText    tvTextLayout   `json:"tv_text"`
	Day       string         `json:"day"`
	Type      string         `json:"type"`
	Faculties any            `json:"faculties"`
	Palette   displayPalette `json:"palette"`
}

func (a *server) snapshot(ctx context.Context, token, role string) (liveSnapshot, error) {
	tx, err := a.store.db.BeginTx(ctx, nil)
	if err != nil {
		return liveSnapshot{}, err
	}
	defer tx.Rollback()
	day := dayKey(a.store.now())
	state, err := a.state(ctx, tx, token, role, day)
	if err != nil {
		return liveSnapshot{}, err
	}
	palette, err := readPalette(ctx, tx)
	if err != nil {
		return liveSnapshot{}, err
	}
	qr, err := readQR(ctx, tx)
	if err != nil {
		return liveSnapshot{}, err
	}
	tvText, err := readTVText(ctx, tx)
	if err != nil {
		return liveSnapshot{}, err
	}
	return liveSnapshot{TVText: tvText, QR: qr, Day: day, Type: "snapshot", Faculties: state, Palette: palette}, tx.Commit()
}
