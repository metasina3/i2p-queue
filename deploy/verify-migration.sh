#!/usr/bin/env bash
set -euo pipefail

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Usage: deploy/verify-migration.sh IMAGE}
old=${QA_OLD_IMAGE:-ghcr.io/metasina3/i2p-queue:v1.4.0}
qa=$(mktemp -d "$repo/.image-qa.XXXXXX")
name="i2p-volume-$(basename "$qa" | cut -d. -f3 | tr '[:upper:]' '[:lower:]')"
cleanup() {
  docker rm -f "$name" "$name-new" >/dev/null 2>&1 || true
  docker volume rm "$name-data" >/dev/null 2>&1 || true
  docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE --cap-add FOWNER \
    --mount "type=bind,src=$qa,dst=/qa" --entrypoint sh "$image" -ec 'rm -rf /qa/data' >/dev/null 2>&1 || true
  rm -rf -- "$qa"
}
trap cleanup EXIT
umask 077
docker image inspect "$old" >/dev/null 2>&1 || docker pull "$old"
docker volume create "$name-data" >/dev/null
cat > "$qa/test.env" <<ENV
PUBLIC_ORIGIN=http://127.0.0.1:3124
BASE_PATH=/queue
APP_PORT=8224
ALLOW_INSECURE_HTTP=true
ADMIN_USERNAME=upgrade-admin
ADMIN_PASSWORD=disposable-upgrade-admin
STAFF_LOOKUP_KEY=$(openssl rand -base64 32)
FACULTY_PASSWORD_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
wait_health() { curl -fsS --retry 8 --retry-all-errors --retry-delay 1 -o /dev/null http://127.0.0.1:3124/queue/healthz 2>/dev/null; }
docker run -d --name "$name" -p 127.0.0.1:3124:8224 --env-file "$qa/test.env" \
  --mount "type=volume,source=$name-data,target=/data" "$old" >/dev/null
wait_health || { docker logs "$name"; exit 1; }
cat > "$qa/check.py" <<'PY'
import datetime
import json
import sqlite3
import sys
import urllib.request
import uuid
from zoneinfo import ZoneInfo

origin = 'http://127.0.0.1:3124'
def call(method, route, payload=None, cookie=None):
    headers = {'Origin': origin}
    if cookie:
        headers['Cookie'] = cookie
    if payload is not None:
        payload = json.dumps(payload).encode()
        headers['Content-Type'] = 'application/json'
    with urllib.request.urlopen(urllib.request.Request(origin+'/queue/api/'+route, data=payload, headers=headers, method=method)) as response:
        data = response.read()
        token = response.headers.get('Set-Cookie','').split(';',1)[0]
        return (json.loads(data) if data else None), token

def login(role, password, username=None):
    data = {'password': password}
    if username:
        data['username'] = username
    return call('POST', 'auth/'+role+'/login', data)[1]

def seed(admin, name, pin, outcomes):
    faculty, _ = call('POST', 'admin/faculties', {'name': name, 'presentation_room': 'اتاق 007',
        'position': 1, 'password': pin, 'expected_revision': 0, 'operation_id': str(uuid.uuid4())}, admin)
    staff = login('staff', pin)
    for outcome in outcomes:
        for action in ['next', outcome]:
            faculty, _ = call('POST', 'staff/actions', {'action': action, 'expected_revision': faculty['revision'],
                'confirm': True, 'operation_id': str(uuid.uuid4())}, staff)
    return faculty

mode, path = sys.argv[1:]
if mode == 'seed':
    admin = login('admin', 'disposable-upgrade-admin', 'upgrade-admin')
    seed(admin, 'دانشکده امروز', '296183', ['absent'])
    old = seed(admin, 'دانشکده دارای سابقه', '296184', ['present', 'absent'])
    events, _ = call('GET', 'admin/events', cookie=admin)
    with open(path, 'w') as f:
        json.dump({'events': events, 'old_id': old['faculty_id']}, f)
elif mode == 'date-fixture':
    with open(path) as f:
        data = json.load(f)
    with sqlite3.connect(path + '.db') as db:
        events = sorted((e for e in data['events'] if e['faculty_id'] == data['old_id']), key=lambda e: e['revision'])
        assert len(events) == 4
        today = datetime.datetime.now(ZoneInfo('Asia/Tehran')).date()
        days = [today - datetime.timedelta(days=n) for n in (3, 1)]
        for index, event in enumerate(events):
            stamp = datetime.datetime.combine(days[index // 2], datetime.time(12, index), ZoneInfo('Asia/Tehran'))
            event['created_at'] = int(stamp.timestamp())
            db.execute('UPDATE queue_events SET created_at=? WHERE faculty_id=? AND revision=?',
                (event['created_at'], data['old_id'], event['revision']))
        assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
        assert not db.execute('PRAGMA foreign_key_check').fetchall()
    data['days'] = [day.isoformat() for day in days]
    with open(path, 'w') as f:
        json.dump(data, f)
else:
    with open(path) as f:
        data = json.load(f)
    admin = login('admin', 'disposable-upgrade-admin', 'upgrade-admin')
    staff = login('staff', '296183')
    rows, _ = call('GET', 'staff/state', cookie=staff)
    assert rows[0]['status'] == 'absent' and rows[0]['number'] == 1 and rows[0]['presentation_room'] == 'اتاق 007'
    public, _ = call('GET', 'public/state')
    assert public[0]['status'] == 'called' and not public[0].get('awaiting_attendance')
    events, _ = call('GET', 'admin/events', cookie=admin)
    assert events == data['events']
    oldest, newest = data['days']
    days, _ = call('GET', 'admin/timeline/days', cookie=admin)
    assert days[1:] == [newest, oldest], days
    history, _ = call('GET', f'admin/timeline?from={oldest}&to={newest}', cookie=admin)
    assert [(e['day'], e['number'], e['status'], e['faculty_id']) for e in history] == [
        (newest, 2, 'absent', data['old_id']), (oldest, 1, 'presenting', data['old_id']),
    ], history
    old_staff = login('staff', '296184')
    rows, _ = call('GET', 'staff/state', cookie=old_staff)
    assert rows[0]['number'] == 0 and rows[0]['status'] == 'idle'
    result, _ = call('POST', 'staff/actions', {'action': 'next', 'expected_revision': rows[0]['revision'],
        'operation_id': str(uuid.uuid4())}, old_staff)
    assert result['number'] == 1 and result['status'] == 'called'
    after, _ = call('GET', f'admin/timeline?from={oldest}&to={newest}', cookie=admin)
    assert after == history
PY
python3 "$qa/check.py" seed "$qa/events.json"
# Date only the synthetic legacy audit rows. All credentials, settings and
# events were written by v1.4.0, using its schema and normal endpoints.
docker exec "$name" i2p-queue backup /data/qa-fixture.db
docker cp "$name:/data/qa-fixture.db" "$qa/events.json.db"
chmod 600 "$qa/events.json.db"
python3 "$qa/check.py" date-fixture "$qa/events.json"
docker stop "$name" >/dev/null
docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
  --mount "type=volume,source=$name-data,target=/data" \
  --mount "type=bind,src=$qa/events.json.db,dst=/fixture.db,readonly" --entrypoint sh "$image" -ec '
    # This is the disposable acceptance volume, after v1.4.0 has closed it.
    test ! -e /data/queue.db-wal && test ! -e /data/queue.db-shm
    cp /fixture.db /data/queue.db
    chmod 600 /data/queue.db
    chown 10001:10001 /data/queue.db
  '
"$repo/deploy/migrate-data.sh" "$image" "$qa/data" "$name"
if "$repo/deploy/migrate-data.sh" "$image" "$qa/data" "$name" 2>/dev/null; then
  echo 'Migration allowed a second transfer into populated storage' >&2
  exit 1
fi
docker volume inspect "$name-data" >/dev/null
docker run -d --name "$name-new" -p 127.0.0.1:3124:8224 --env-file "$qa/test.env" \
  -e REQUIRE_EXISTING_DB=true --mount "type=bind,source=$qa/data,target=/data" "$image" >/dev/null
wait_health || { docker logs "$name-new"; exit 1; }
python3 "$qa/check.py" verify "$qa/events.json"
docker exec "$name-new" i2p-queue inspect-db /data/queue.db
