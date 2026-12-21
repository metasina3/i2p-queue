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
import json
import sys
import urllib.request
import uuid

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

if sys.argv[1] == 'seed':
    _, admin = call('POST', 'auth/admin/login', {'username':'upgrade-admin','password':'disposable-upgrade-admin'})
    faculty, _ = call('POST', 'admin/faculties', {'name':'دانشکده آزمایشی ارتقا','presentation_room':'اتاق 007','position':1,'password':'296183','expected_revision':0,'operation_id':str(uuid.uuid4())},admin)
    _, staff = call('POST','auth/staff/login',{'password':'296183'})
    for action in ['next','absent']:
        faculty,_ = call('POST','staff/actions',{'action':action,'expected_revision':faculty['revision'],'operation_id':str(uuid.uuid4())},staff)
    events,_ = call('GET','admin/events',cookie=admin)
    with open(sys.argv[2], 'w') as f: json.dump(events,f)
else:
    _, admin = call('POST', 'auth/admin/login', {'username':'upgrade-admin','password':'disposable-upgrade-admin'})
    _, staff = call('POST','auth/staff/login',{'password':'296183'})
    rows,_ = call('GET','staff/state',cookie=staff)
    assert rows[0]['status']=='absent' and rows[0]['number']==1 and rows[0]['presentation_room']=='اتاق 007'
    public,_ = call('GET','public/state')
    assert public[0]['status']=='called' and not public[0].get('awaiting_attendance')
    events,_ = call('GET','admin/events',cookie=admin)
    with open(sys.argv[2]) as f: assert events==json.load(f)
PY
python3 "$qa/check.py" seed "$qa/events.json"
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
