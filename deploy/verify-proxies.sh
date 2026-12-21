#!/usr/bin/env bash
set -euo pipefail

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
image=${1:?Usage: deploy/verify-proxies.sh IMAGE}
qa=$(mktemp -d "$repo/.proxy-qa.XXXXXX")
run_id=$(basename "$qa" | cut -d. -f3 | tr '[:upper:]' '[:lower:]')
network="i2p-proxy-$run_id"
queue="$network-queue"
proxy="$network-proxy"
cleanup() {
  docker rm -fv "$proxy" "$queue" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  if [[ -d "$qa/npm" ]]; then
    docker run --rm --network none --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE --cap-add FOWNER \
      --mount "type=bind,src=$qa,dst=/qa" --entrypoint sh "$image" -ec 'rm -rf /qa/npm' >/dev/null 2>&1 || true
  fi
  rm -rf -- "$qa"
}
trap cleanup EXIT

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
  -addext 'subjectAltName=IP:127.0.0.1' -keyout "$qa/tls.key" -out "$qa/tls.crt" 2>/dev/null
fingerprint=$(openssl x509 -in "$qa/tls.crt" -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256 -binary | openssl base64 -A)
docker network create "$network" >/dev/null

expect_redirect() {
  local from=$1 to=$2 actual
  actual=$(curl -sS --cacert "$qa/tls.crt" -o /dev/null -w '%{http_code}:%{redirect_url}' "$from")
  if [[ "$actual" != "308:$to" ]]; then
    printf 'Redirect from %s returned %s, expected 308:%s\n' "$from" "$actual" "$to" >&2
    return 1
  fi
}

for scenario in 'caddy /queue 3441 3081' 'nginx /festival/rooms 3442 3082' 'npm /queue 3443 3083'; do
  read -r kind base tls_port http_port <<< "$scenario"
  origin="https://127.0.0.1:$tls_port"
  envfile="$qa/queue.env"
  (umask 077; cat > "$envfile" <<ENV
PUBLIC_ORIGIN=$origin
BASE_PATH=$base
APP_PORT=8190
ADMIN_USERNAME=qa-admin
ADMIN_PASSWORD=synthetic-only-admin
STAFF_LOOKUP_KEY=$(openssl rand -base64 32)
FACULTY_PASSWORD_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
  )
  docker run -d --name "$queue" --network "$network" --env-file "$envfile" "$image" >/dev/null
  rm -f -- "$envfile"
  if [[ "$kind" == caddy ]]; then
    # Only TCP ports are published for this test. Do not advertise a QUIC endpoint.
    {
      printf '{\n\thttp_port %s\n\thttps_port %s\n\tdefault_sni 127.0.0.1\n\tauto_https disable_redirects\n\tservers {\n\t\tprotocols h1 h2\n\t}\n}\n\n' "$http_port" "$tls_port"
      sed -e '/^rooms\.example\.org/,$d' -e "s|^queue.example.org {|https://127.0.0.1:$tls_port {\n  tls /qa/tls.crt /qa/tls.key|" \
        -e "s|127.0.0.1:8080|$queue:8190|" "$repo/deploy/Caddyfile"
      printf '\nhttp://127.0.0.1:%s {\n\tredir %s{uri} 308\n}\n' "$http_port" "$origin"
    } > "$qa/Caddyfile"
    docker create --name "$proxy" --network "$network" -p "127.0.0.1:$tls_port:$tls_port" -p "127.0.0.1:$http_port:$http_port" \
      -e "NO_PROXY=$queue,127.0.0.1,localhost" -e "no_proxy=$queue,127.0.0.1,localhost" \
      caddy:2-alpine caddy run --config /qa/Caddyfile --adapter caddyfile >/dev/null
    docker cp "$qa" "$proxy:/qa"
    docker start "$proxy" >/dev/null
    docker exec "$proxy" caddy validate --config /qa/Caddyfile --adapter caddyfile
  elif [[ "$kind" == nginx ]]; then
    sed -e "s|listen 80;|listen $http_port;|g" -e "s|listen 443 ssl;|listen $tls_port ssl;|g" \
      -e "s|127.0.0.1:8080|$queue:8190|" -e 's|server_name rooms.example.org;|server_name 127.0.0.1;|g' \
      -e 's|/etc/letsencrypt/live/[^/]*/fullchain.pem|/qa/tls.crt|g' -e 's|/etc/letsencrypt/live/[^/]*/privkey.pem|/qa/tls.key|g' \
      -e "s|https://rooms.example.org|$origin|g" "$repo/deploy/nginx.conf" > "$qa/nginx.conf"
    docker create --name "$proxy" --network "$network" -p "127.0.0.1:$tls_port:$tls_port" -p "127.0.0.1:$http_port:$http_port" nginx:alpine >/dev/null
    docker cp "$qa" "$proxy:/qa"
    docker cp "$qa/nginx.conf" "$proxy:/etc/nginx/conf.d/default.conf"
    docker cp "$repo/deploy/i2p-queue-proxy.inc" "$proxy:/etc/nginx/i2p-queue-proxy.inc"
    docker start "$proxy" >/dev/null
    docker exec "$proxy" nginx -t
  else
    mkdir -p "$qa/npm/nginx/custom" "$qa/npm/letsencrypt"
    cat > "$qa/npm/nginx/custom/http_top.conf" <<CONF
server {
    listen $http_port;
    server_name 127.0.0.1;
    return 308 $origin\$request_uri;
}
server {
    listen $tls_port ssl;
    server_name 127.0.0.1;
    ssl_certificate /qa/tls.crt;
    ssl_certificate_key /qa/tls.key;
    location = $base { return 308 $origin$base/; }
    location ^~ $base/ {
        set \$forward_scheme http;
        set \$server "$queue";
        set \$port 8190;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        include /etc/nginx/conf.d/include/proxy.conf;
    }
}
CONF
    docker create --name "$proxy" --network "$network" -p "127.0.0.1:$tls_port:$tls_port" -p "127.0.0.1:$http_port:$http_port" \
      -e DISABLE_IPV6=true -e IP_RANGES_FETCH_ENABLED=false \
      --mount "type=bind,src=$qa/npm,dst=/data" --mount "type=bind,src=$qa/npm/letsencrypt,dst=/etc/letsencrypt" \
      jc21/nginx-proxy-manager:2.12.6 >/dev/null
    mkdir -p "$qa/certs"
    cp "$qa/tls.crt" "$qa/tls.key" "$qa/certs/"
    docker cp "$qa/certs" "$proxy:/qa"
    docker start "$proxy" >/dev/null
  fi
  if ! curl -fsS --cacert "$qa/tls.crt" --retry 25 --retry-all-errors --retry-delay 1 -o /dev/null "$origin$base/healthz"; then
    docker logs "$proxy" >&2
    exit 1
  fi
  expect_redirect "http://127.0.0.1:$http_port$base/" "$origin$base/"
  expect_redirect "$origin$base" "$origin$base/"
  for mark in i2p university campus; do
    cmp "$repo/assets/branding/$mark.webp" <(curl -fsS --cacert "$qa/tls.crt" "$origin$base/branding/$mark.webp")
  done
  # Verify the protected page and actual unauthenticated API before starting the browser.
  # Health and logos alone do not prove that the application routes are ready.
  curl -fsS --cacert "$qa/tls.crt" --retry 5 --retry-all-errors --retry-delay 1 -o "$qa/admin.html" "$origin$base/admin"
  grep -q '<script' "$qa/admin.html"
  [[ $(curl -sS --cacert "$qa/tls.crt" -o /dev/null -w '%{http_code}' "$origin$base/api/auth/me") == 401 ]]
  # Let Docker bridge/veth changes settle before Chromium subscribes to netlink.
  # Otherwise Linux Chromium can cancel arbitrary requests with ERR_NETWORK_CHANGED.
  sleep 4
  for suite in queue access display public-layout; do
    suite_dir="$qa/playwright-$kind-$suite"
    if ! NODE_EXTRA_CA_CERTS="$qa/tls.crt" TEST_ORIGIN="$origin" TEST_BASE="$base" TEST_TLS_SPKI="$fingerprint" npm --prefix "$repo/frontend" test -- "$suite.spec.ts" --output "$suite_dir"; then
      printf '\nProxy acceptance failed: %s (%s)\n' "$kind" "$suite" >&2
      # Fixture-only diagnostics; preserve them before the temporary directory is removed.
      find "$suite_dir" -name error-context.md -type f -print -exec head -n 100 {} \; >&2
      docker logs --tail 100 "$proxy" >&2 || true
      docker logs --tail 100 "$queue" >&2 || true
      exit 1
    fi
  done
  docker rm -fv "$proxy" "$queue" >/dev/null
  printf 'Verified %s HTTPS and WSS at %s.\n' "$kind" "$base"
done
