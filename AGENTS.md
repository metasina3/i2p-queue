# I2P Queue project rules

Read README.md and docs/ROADMAP.md, docs/ARCHITECTURE.md and docs/DESIGN-DEPLOYMENT.md before implementation.

- Preserve the approved narrow scope: a counter and a single current state per faculty. No team registration, personal names, digital waiting list, sound alerts, or additional services unless approved.
- React + TypeScript frontend, Go backend, SQLite, WebSocket. Keep all routes usable under /queue/; avoid external runtime dependencies on remote fonts or logos.
- Server state is authoritative. Mutations must be authenticated, tenant-scoped, transactional, idempotent and revision-aware. Never claim a mutation succeeded before confirmation. Broadcast only after commit; reconnect with a full snapshot.
- Public output exposes only allowed faculty state. Use Persian digits with no leading zero, RTL and short Persian copy. Use the Unslop design review workflow, including RTL checks; do not introduce decorative filler.
- Public repo: never commit live secrets, password hashes, database files, backups, user data or unverified rights-restricted assets. Do not select or change the software license without owner approval.
- Test normal, concurrent, offline/reconnection and persistence cases before marking a milestone complete. Do not deploy to the university domain without approval and passing staging acceptance.
- Keep documentation aligned with the actual code. Do not present planned, mocked or untested work as complete.
