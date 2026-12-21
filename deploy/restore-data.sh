#!/usr/bin/env bash
set -euo pipefail

backup=${1:?Usage: deploy/restore-data.sh BACKUP_FILE [DATA_DIRECTORY]}
data=${2:-./data}
case "$backup" in /*) ;; *) backup="$PWD/$backup";; esac
case "$data" in /*) ;; *) data="$PWD/$data";; esac
export I2P_DATA_DIR="$data"
image=$(docker compose config --images)
docker compose stop queue
docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
  --mount "type=bind,src=$backup,dst=/backup.db,readonly" \
  --mount "type=bind,src=$data,dst=/data" --entrypoint sh "$image" -ec '
    stage=$(mktemp -d /data/.i2p-restore.XXXXXX)
    i2p-queue snapshot-db /backup.db "$stage/queue.db"
    previous=$(mktemp -d /data/.previous.XXXXXX)
    for name in queue.db queue.db-wal queue.db-shm; do
      if [ -e "/data/$name" ]; then mv "/data/$name" "$previous/$name"; fi
    done
    chmod 600 "$stage/queue.db"
    chown 10001:10001 "$stage/queue.db"
    mv "$stage/queue.db" /data/queue.db
    rmdir "$stage"
    printf "Previous database retained at %s\n" "$previous"
  '
docker compose run --rm --no-deps queue revoke-access
