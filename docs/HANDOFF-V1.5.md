# I2P Queue v1.5.0 handoff

The owner asked to commit the work and continue in another chat. The release work is on `codex/i2p-v1.5` in [PR #2](https://github.com/metasina3/i2p-queue/pull/2). The last source change before this handoff is `4a378eb3746202b286eada5b2d4545738bd08716`. At handoff, `main` still points to v1.4.0 at `9953bd7`. A v1.5.0 tag, GHCR image and GitHub Release are pending.

## Implemented

- Independent Tehran workdays, with no automatic queue event. Midnight updates WebSocket subscribers and removes old numbers from the offline TV cache. The existing pending-attendance heartbeat and private absence status carry forward.
- Effective history, real dates from SQLite, direct Persian date and range filters, archived faculty and stable ticket identities across resets. The daily absence counts and the XLSX, PDF and paginated PNG reports use the same timeline reconstruction.
- Faculty archive and restore, session and invite revocation on archive, faithful historical names and recorded rooms. The TV QR is public-only and derived from the runtime origin and base path. Its size and left, center or right position apply live from display settings.
- A configurable bind mount with a guarded database startup. The migration identifies the old named volume through Docker, stops the old container, preserves the volume, and compares a consistent copy before the schema upgrade. The read-only diagnostic reports path, schema, counts and Tehran dates.
- Operating instructions, a changelog and actual Chromium evidence for Full HD, 4K, laptop, tablet and mobile.

[QA gallery](QA.md#v150--tehran-workday-export-and-public-qr) · [Upgrade guide](OPERATIONS.md#ارتقا-از-v140-به-v150) · [Architecture](ARCHITECTURE.md) · [Changelog](../CHANGELOG.md)

## Verified before handoff

- Go formatting, vet, race tests and TypeScript production build passed during development. The last source-only change received fresh Go vet, Go tests and TypeScript type checking.
- The local image passed Compose and Chromium at `/queue`, `/festival/rooms/` and `/`, including restart and restore. The TV matrix covers every roster size from 1 to 16 at 1080p and 4K, plus the 1366, 768, 390 and 320 px evidence captures. The QR was decoded and moved live in two browser contexts. XLSX numeric cells, PDF A4 and embedded branding, and PNG rendering and pagination were inspected.
- An authentic GHCR v1.4.0 container was seeded and upgraded from schema 8 to 10 on a copied bind mount. The fixture retained the original audit rows, the recorded absence, room and staff code. Existing destinations reject a second transfer.
- The full Caddy suite passed locally. The actual Nginx Proxy Manager 2.12.6 image passed the targeted public QR and WSS smoke with a synthetic TLS certificate. Final Nginx and full Nginx Proxy Manager coverage is tracked by the repository CI. The test fixture mounts both `/data` and `/etc/letsencrypt`.

The earlier head's [PR run](https://github.com/metasina3/i2p-queue/actions/runs/50790594852) and [push run](https://github.com/metasina3/i2p-queue/actions/runs/50790584570) were active when this handoff was written. A documentation commit triggers a fresh run. Use the checks attached to the latest PR head for release decisions.

## Resume

1. Fetch the branch and read this handoff. Confirm the latest PR head and check both Actions runs with `gh pr checks 2 -R metasina3/i2p-queue`.
2. Fix any failed tests and wait for the intended head to pass. If a failure comes from the proxy fixture, inspect its logs before changing the product. Native headless acceptance and the named-volume migration scripts are in `deploy/`.
3. With the user’s direction to resume publishing, merge the verified PR into `main`, then dispatch the existing release workflow with `gh workflow run queue.yml -R metasina3/i2p-queue --ref main -f version=v1.5.0`.
4. Wait for the amd64 and arm64 GHCR build, anonymous pull and the published-image Compose checks. Read the resulting digest from the Release and inspect the manifest. Report the exact SHA, links, tests and upgrade instructions only after publication succeeds. The live university server is outside the release workflow.

The reported production history has not been inspected from this workspace. The v1.4.0 history already read SQLite, but it did not enumerate existing dates or isolate the day’s queue state from the previous day. Use `inspect-db` on the actual source and relevant backups to tell whether historical rows are present before attributing the server symptom to missing data.
