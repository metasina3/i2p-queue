#!/usr/bin/env bash
set -euo pipefail

data=${1:-./data}
mkdir -p -- "$data"
image=$(I2P_DATA_DIR="$data" docker compose config --images)
case "$data" in /*) ;; *) data="$PWD/$data";; esac
docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
  --mount "type=bind,src=$data,dst=/data" --entrypoint sh "$image" -ec '
    test -z "$(ls -A /data)" || { echo "Data directory is not empty" >&2; exit 1; }
    chmod 700 /data
    chown 10001:10001 /data
  '
I2P_DATA_DIR="$data" docker compose run --rm --no-deps queue init-db
