package main

import (
	"encoding/json"
	"testing"
)

func TestTVTextSettingsAccessRevisionAndPersistence(t *testing.T) {
	s, config, admin := setupStore(t)
	ctx := t.Context()
	createFaculty(t, s, admin, 1, staffPassword)
	staff, err := s.login(ctx, "staff", "", staffPassword, sessionClient{})
	if err != nil {
		t.Fatal(err)
	}
	a := accessServer(t, s, config)
	snapshot, err := a.snapshot(ctx, "", "public")
	if err != nil || snapshot.TVText != (tvTextLayout{tvTextSizes{100, 100, 100}, 1}) {
		t.Fatalf("defaults on existing database: %+v %v", snapshot.TVText, err)
	}

	const path = "/api/admin/display/text"
	const sizes = `{"faculty":125,"room":85,"number":110,"expected_revision":1}`
	expectStatus(t, request(a, "PUT", path, "", sizes, a.origin), 401)
	expectStatus(t, request(a, "PUT", path, staff, sizes, a.origin), 403)
	expectStatus(t, request(a, "PUT", path, admin, sizes, "https://other.example.test"), 403)
	expectStatus(t, request(a, "PUT", path, admin, `{"faculty":126,"room":85,"number":110,"expected_revision":1}`, a.origin), 400)
	response := request(a, "PUT", path, admin, sizes, a.origin)
	expectStatus(t, response, 200)
	var saved tvTextLayout
	if err := json.Unmarshal(response.Body.Bytes(), &saved); err != nil || saved != (tvTextLayout{tvTextSizes{125, 85, 110}, 2}) {
		t.Fatalf("saved sizes: %+v %v", saved, err)
	}
	replay := request(a, "PUT", path, admin, sizes, a.origin)
	expectStatus(t, replay, 200)
	if replay.Body.String() != response.Body.String() {
		t.Fatal("retry changed the saved size revision")
	}
	expectStatus(t, request(a, "PUT", path, admin, `{"faculty":70,"room":70,"number":70,"expected_revision":1}`, a.origin), 409)
	snapshot, err = a.snapshot(ctx, "", "public")
	if err != nil || snapshot.TVText != saved {
		t.Fatalf("public snapshot: %+v %v", snapshot.TVText, err)
	}

	if err := s.db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := openStore(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.db.Close()
	current, err := readTVText(ctx, reopened.db)
	if err != nil || current != saved {
		t.Fatalf("sizes after restart: %+v %v", current, err)
	}
}
