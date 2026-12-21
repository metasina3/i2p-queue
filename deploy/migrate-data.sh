#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: deploy/migrate-data.sh NEW_IMAGE [DATA_DIRECTORY] [OLD_CONTAINER]}
data=${2:-./data}
container=${3:-}
if [[ -z "$container" ]]; then container=$(docker compose ps -aq queue); fi
[[ -n "$container" ]] || { echo "Specify the previous queue container ID" >&2; exit 1; }
volume=$(docker inspect "$container" --format '{{range .Mounts}}{{if and (eq .Destination "/data") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}')
[[ -n "$volume" ]] || { echo "The old container has no named volume at /data" >&2; exit 1; }
mkdir -p -- "$data"
case "$data" in /*) ;; *) data="$PWD/$data";; esac
runner() {
  docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
    --mount "type=volume,src=$volume,dst=/source,readonly" \
    --mount "type=bind,src=$data,dst=/data" --entrypoint sh "$image" "$@"
}
runner -ec '
  test -s /source/queue.db
  test -z "$(ls -A /data)" || { echo "Destination is not empty; keep both databases and investigate" >&2; exit 1; }
'
docker stop "$container" >/dev/null
runner -ec '
  test -z "$(ls -A /data)"
  i2p-queue snapshot-db /source/queue.db /data/queue.db
  chmod 600 /data/queue.db
  chmod 700 /data
  chown 10001:10001 /data/queue.db /data
'
printf 'Copied and verified. Source volume preserved: %s\n' "$volume"
