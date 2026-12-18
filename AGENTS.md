# I2P Queue project rules

Read README.md and docs/ROADMAP.md, docs/ARCHITECTURE.md and docs/DESIGN-DEPLOYMENT.md before implementation.

- Preserve the approved narrow scope: a counter and a single current state per faculty. No team registration, personal names, digital waiting list, sound alerts, or additional services unless approved.
- React + TypeScript frontend, Go backend, SQLite, WebSocket. Use runtime PUBLIC_ORIGIN, BASE_PATH (default /queue; allow / and validated custom prefixes), APP_PORT, HOST_PORT, HOST_BIND_ADDRESS via .env and Compose. No hard-coded /queue, origin or port in app routing, assets, API, WebSocket, redirects, cookies or healthcheck; the same image must work without rebuild across the approved paths and ports. Test root and non-root configs and align reverse proxy examples. Avoid external runtime dependencies on remote fonts or logos.
- Server state is authoritative. Mutations must be authenticated, tenant-scoped, transactional, idempotent and revision-aware. Never claim a mutation succeeded before confirmation. Broadcast only after commit; reconnect with a full snapshot.
- Public output exposes only allowed faculty state. Use Persian digits with no leading zero, RTL and short Persian copy. Use the Unslop design review workflow, including RTL checks; do not introduce decorative filler.
- Public repo: never commit live secrets, password hashes, database files, backups, user data or unverified rights-restricted assets. Do not select or change the software license without owner approval.
- Administrator login uses username + password; bootstrap from ADMIN_USERNAME and ADMIN_PASSWORD in a local runtime .env on a fresh SQLite DB. Never silently overwrite existing credentials on restart; provide documented explicit rotation/recovery. Secret-free .env.example only; never bake runtime secrets into images or release artifacts.
- Deliver a multi-stage Dockerfile and deployment Compose using a persistent SQLite volume and the public GHCR image `ghcr.io/metasina3/i2p-queue`. CI must test before publishing versioned images, with GitHub Releases and verified anonymous pull. Pin deployable versions and record digest/rollback instructions; no fake or unverified release claims.
- Test normal, concurrent, offline/reconnection and persistence cases before marking a milestone complete. Do not deploy to the university domain without approval and passing staging acceptance.
- Keep documentation aligned with the actual code. Do not present planned, mocked or untested work as complete.
