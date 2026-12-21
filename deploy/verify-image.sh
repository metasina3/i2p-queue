#!/usr/bin/env bash
set -euo pipefail

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Usage: deploy/verify-image.sh IMAGE}
qa=$(mktemp -d "$repo/.image-qa.XXXXXX")
project="i2p-qa-$(basename "$qa" | cut -d. -f3 | tr '[:upper:]' '[:lower:]')"
envfile="$qa/test.env"
compose() { docker compose -p "$project" --env-file "$envfile" -f "$repo/compose.yaml" "$@"; }
cleanup() {
  if [[ -f "$envfile" ]]; then compose down --remove-orphans >/dev/null 2>&1 || true; fi
  docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE --cap-add FOWNER \
    --mount "type=bind,src=$qa,dst=/qa" --entrypoint sh "$image" -ec 'for path in /qa/*-data; do rm -rf -- "$path"; done' >/dev/null 2>&1 || true
  rm -rf -- "$qa"
}
trap cleanup EXIT
umask 077

for scenario in 'default /queue 3101 8121' 'nested /festival/rooms/ 3102 8122' 'root / 3103 8123'; do
  read -r label base hostport appport <<< "$scenario"
  cat > "$envfile" <<ENV
QUEUE_IMAGE=$image
PUBLIC_ORIGIN=http://127.0.0.1:$hostport
ALLOW_INSECURE_HTTP=true
BASE_PATH=$base
APP_PORT=$appport
HOST_PORT=$hostport
I2P_DATA_DIR=$qa/$label-data
ADMIN_USERNAME=qa-admin
ADMIN_PASSWORD=synthetic-only-admin
STAFF_LOOKUP_KEY=$(openssl rand -base64 32)
FACULTY_PASSWORD_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
  COMPOSE_FILE="$repo/compose.yaml" COMPOSE_PROJECT_NAME="$project" COMPOSE_ENV_FILES="$envfile" \
    "$repo/deploy/init-data.sh" "$qa/$label-data"
  compose up --wait --wait-timeout 60 --pull never
  if [[ "$base" != / ]]; then
    [[ $(curl -s -o /dev/null -w '%{http_code}:%{redirect_url}' "http://127.0.0.1:$hostport${base%/}") == "308:http://127.0.0.1:$hostport${base%/}/" ]]
    [[ $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$hostport/admin") == 404 ]]
  fi
  if [[ "$label" == default ]]; then capture=${TEST_SCREENSHOTS:-}; else capture=; fi
  TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" TEST_SCREENSHOTS="$capture" \
    TEST_COMPOSE_PROJECT="$project" TEST_COMPOSE_ENV="$envfile" npm --prefix "$repo/frontend" test -- queue.spec.ts --output "$qa/queue-$label"
  before=$(curl -fsS "http://127.0.0.1:$hostport${base%/}/api/public/state")
  compose restart queue
  compose up --wait --wait-timeout 60 --pull never
  after=$(curl -fsS "http://127.0.0.1:$hostport${base%/}/api/public/state")
  [[ "$before" == "$after" ]]

  if [[ "$label" == default ]]; then
    compose exec -T queue i2p-queue backup /data/qa-backup.db
    compose cp queue:/data/qa-backup.db "$qa/restored.db"
    python3 - "$qa/restored.db" <<'PY'
import sqlite3
import sys

with sqlite3.connect("file:" + sys.argv[1] + "?mode=ro", uri=True) as db:
    assert db.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    assert db.execute("SELECT COUNT(*) FROM faculties").fetchone() == (6,)
    assert db.execute("SELECT COUNT(*) FROM queue_events").fetchone() == (8,)
    absence = db.execute("""
        SELECT before_number, before_status, after_number, after_status, faculty_name, actor_session
        FROM queue_events WHERE action='absent'
    """).fetchall()
    assert len(absence) == 1 and absence[0][:4] == (2, "called", 2, "absent")
    assert absence[0][4] and absence[0][5]
    assert db.execute("SELECT presentation_room FROM faculties WHERE position=12").fetchone() == ("سالن جلسات 03",)
PY
    COMPOSE_FILE="$repo/compose.yaml" COMPOSE_PROJECT_NAME="$project" COMPOSE_ENV_FILES="$envfile" \
      "$repo/deploy/restore-data.sh" "$qa/restored.db" "$qa/$label-data"
    compose up --wait --wait-timeout 60 --pull never
    [[ "$before" == "$(curl -fsS "http://127.0.0.1:$hostport${base%/}/api/public/state")" ]]
    TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" TEST_TV_SHOTS="${TEST_TV_SHOTS:-}" npm --prefix "$repo/frontend" test -- tv-board.spec.ts --output "$qa/tv-$label"
  fi
  if [[ "$label" == default ]]; then access_capture=${TEST_ACCESS_SHOTS:-}; else access_capture=; fi
  TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" TEST_ACCESS_SHOTS="$access_capture" \
    npm --prefix "$repo/frontend" test -- access.spec.ts --output "$qa/access-$label"
  TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" \
    npm --prefix "$repo/frontend" test -- display.spec.ts --output "$qa/display-$label"
  TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" TEST_RELEASE_SHOTS="${TEST_RELEASE_SHOTS:-}" \
    npm --prefix "$repo/frontend" test -- public-layout.spec.ts --output "$qa/qr-$label"
  if [[ "$label" == default ]]; then
    TEST_ORIGIN="http://127.0.0.1:$hostport" TEST_BASE="$base" TEST_RELEASE_SHOTS="${TEST_RELEASE_SHOTS:-}" \
      npm --prefix "$repo/frontend" test -- reports.spec.ts --output "$qa/reports-$label"
  fi
  compose down
  printf 'Verified %s path on APP_PORT=%s and HOST_PORT=%s.\n' "$label" "$appport" "$hostport"
done
