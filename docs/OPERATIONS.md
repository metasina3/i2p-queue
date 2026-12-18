# Staging operations

## Install a released image

1. Download the deployment bundle from the [GitHub Release](https://github.com/metasina3/i2p-queue/releases). Extract it on a Docker host with Docker Engine 25 or later and Compose v2. Each bundle pins an image digest in `.env.example`.
2. Run `umask 077`, then `cp .env.example .env` and `chmod 600 .env`. Set `PUBLIC_ORIGIN` to the canonical HTTPS origin with no path. Set `BASE_PATH` to `/queue`, `/` or the subpath used by the proxy. Use one stable Compose project directory or set `COMPOSE_PROJECT_NAME=i2p-queue` in the local file so the instance keeps the same volume across release bundles.
3. For the first start, set `ADMIN_USERNAME` (3–48 ASCII letters, digits, dot, underscore or hyphen) and `ADMIN_PASSWORD` (unique, preferably 24 or more randomly generated characters). Generate the separate `STAFF_LOOKUP_KEY` with `openssl rand -base64 32`. Keep that key in protected offline recovery storage alongside the deployment's secrets. Single-quote passwords in Compose dotenv syntax when they include dollar signs. The first boot validates credentials before committing the new database schema. A later restart preserves the stored login. On successful setup, remove the bootstrap username and password from the service environment by clearing them in `.env` and recreating the container.
4. Choose the [Caddyfile](../deploy/Caddyfile) or [Nginx configuration](../deploy/nginx.conf). Configure the same origin and prefix. Leave `HOST_BIND_ADDRESS=127.0.0.1` for a proxy on the same host. Set `HOST_PORT` to the proxy upstream port, and `APP_PORT` to the container port. If you use Nginx, install [the shared proxy include](../deploy/i2p-queue-proxy.inc) at `/etc/nginx/i2p-queue-proxy.inc`. Configure DNS and certificates for the selected hostname. The examples include default, nested and dedicated root virtual hosts. Apply only the relevant site. Both proxies forward the path unchanged. Caddy upgrades WebSocket automatically. Nginx uses an explicit upgrade map.
5. The proxy examples overwrite `X-Real-IP`. Set `TRUST_PROXY_CIDRS` to the immediate proxy's address as seen by the app, for example a specific Docker bridge gateway as a `/32` when the Docker port is exposed only through that host. With the setting empty, throttling uses the direct peer address. Restrict upstream port access to the proxy host or private proxy network.
6. Run `docker compose pull` and `docker compose up -d --wait`. Check `docker compose ps`, validate your proxy with `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile` or `nginx -t`, and reload it. Confirm the TV, `staff` and `admin` routes, the connection indicator, and a synthetic call before operational use. The Go health check targets the configured path and port inside the container.

The same image runs on any valid origin, prefix and ports. Accept traffic only after TLS is configured. Local test hosts can use `PUBLIC_ORIGIN=http://127.0.0.1:<HOST_PORT>` and `ALLOW_INSECURE_HTTP=true`. Browser test users need the exact configured origin for authentication and WebSocket reads.

### Approved logos

Use both official PNGs for visual acceptance. The operator can obtain them from the private review workspace or prepare a local copy with the repository script and Inkscape. The script checks the exact source digests and rasterizes the festival SVG while preserving its original colors and transparency. [Private branding download](https://6ccb7f43b52c8191b2d2ac3e24513316--3000--preview.chatgpt.site/review/)

```sh
deploy/prepare-branding.sh /srv/i2p-queue/branding
```

- `event.png` comes from the same official image used by the festival site's header. [Festival logo source](https://i2p.urmia.ac.ir/event-logo.svg)
- `university.png` is the mark used in the university site's header. [University logo source](https://urmia.ac.ir/assets/6ed3019a/images/logo.png)

Place both approved files in a directory that UID 10001 can traverse and read, set `BRANDING_HOST_DIR` to that directory in `.env` and use both Compose files.

```sh
docker compose -f compose.yaml -f deploy/compose.branding.yaml up -d --wait
```

Each PNG can be up to 512 KiB and 1600 × 1600. Use the same Compose files on subsequent operations to preserve the mount. The application reads these files at startup and serves them under its configured path from the same origin. Check that the festival's orange mark and the university's blue mark appear in the TV header. The repository and images carry the setup procedure. The assets are kept separately because their public redistribution rights have not been established.

## Run the event

- Administrator — sign in on `admin`, add each faculty in display order, and share a unique random password with its secretary through an approved private channel. Disabling a faculty removes it from the TV and ends its sessions. Rotating a password also ends those sessions. Reset a counter only after confirming the correct faculty.
- Secretary — sign in on `staff` with the faculty password. Use «نوبت بعدی» to call a number, «ورود به جلسه» when that number enters, and «بازگردانی آخرین تغییر» to correct the last eligible change. The updated state appears after server confirmation.
- TV operator — open the configured base URL and use the browser's full-screen control. A red number is called, green is presenting, and a grey dash is idle. During a disconnection, the screen retains the last received state and shows «اتصال قطع شده». Staff can resume after the connection indicator returns. A request missing its acknowledgment is checked by its original operation ID.
- If the service fails — keep the last displayed state visible, check proxy and container health, and restore service before resuming calls. Agree on a temporary in-person procedure with event staff if the outage is prolonged.

## Rotate or recover the administrator

Update `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` to the new values. Stop the service and run the explicit rotation.

```sh
docker compose stop queue
docker compose run --rm --no-deps queue rotate-admin
docker compose up -d --wait
```

The operation revokes administrator sessions. Remove the bootstrap values from the live environment after you have verified the new login. Keep `STAFF_LOOKUP_KEY` unchanged. The system uses it to find existing faculty credentials, so restoring the SQLite database requires the key used by that backup.

## Online backup

Use a new name each time. The executable creates a consistent SQLite snapshot with `VACUUM INTO`, then syncs the file and its directory. Allow space for both the live database and its backup.

```sh
umask 077
mkdir -p backups
chmod 700 backups
backup_name="queue-$(date -u +%Y%m%dT%H%M%SZ).db"
docker compose exec -T queue i2p-queue backup "/data/$backup_name"
docker compose cp "queue:/data/$backup_name" "backups/$backup_name"
chmod 600 "backups/$backup_name"
sqlite3 "backups/$backup_name" 'PRAGMA integrity_check;'   # Expect: ok
```

Copy the verified file to protected off-host storage before removing the extra copy in the data volume. Keep database and environment backups out of Git and release artifacts. Prefer versioned backups and periodically perform a restore against an isolated Compose project and test origin.

## Restore a backup

1. Choose the matching prior backup and look up its stable lookup key. Check it with SQLite `PRAGMA integrity_check` and record the pinned image reference used when it was made. Before replacing the current database, take a fresh backup if it is readable.
2. Keep the service stopped and stage the verified file in the existing volume. The following commands reuse the same project and volume.

   ```sh
   docker compose stop queue
   docker compose cp backups/verified.db queue:/data/.restore.db
   queue_container=$(docker compose ps -aq queue)
   queue_volume=$(docker inspect "$queue_container" --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
   test -n "$queue_volume"
   queue_image=$(docker inspect "$queue_container" --format '{{.Config.Image}}')
   docker run --rm --user 0:0 --network none --cap-drop ALL --cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER \
     -v "$queue_volume:/data" --entrypoint sh "$queue_image" -ec '
       test -s /data/.restore.db
       chown 10001:10001 /data/.restore.db
       chmod 600 /data/.restore.db
       rm -f /data/queue.db-wal /data/queue.db-shm
       mv /data/.restore.db /data/queue.db
     '
   docker compose run --rm --no-deps queue revoke-sessions
   docker compose up -d --wait
   ```

3. Confirm counts, faculty activity and logins. Review whether credentials changed after the restored backup and rotate any credentials that need to remain revoked. Resume live calls once the operator verifies the restored state.

## Upgrade and rollback

- Before upgrade, save the current digest, matching deployment bundle, configured proxy and a verified online backup. Keep the database backed up away from the Docker volume.
- Set `QUEUE_IMAGE` to the new release digest printed in that release and preserve the existing project name and key. Run `docker compose pull` and `docker compose up -d --wait`. Test UI paths, session behavior and a staging call.
- For rollback, select the previous digest and matching Compose file. If the schema changed, use the backup taken before the upgrade and the restore procedure above while the app is stopped. Restoring an older backup also rolls back the queue changes after that snapshot. For a compatible schema, keep the current database. Verify health and state before reopening the panels.
- To check anonymous download on a separate system, run `docker --config "$(mktemp -d)" pull ghcr.io/metasina3/i2p-queue:v1.0.0`. Use the release digest for reproducible restores.

The server is designed for one writable instance with local persistent storage. Open the QA gallery linked from the [release notes](https://github.com/metasina3/i2p-queue/releases) for the independent acceptance plan.
