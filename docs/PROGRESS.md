# I2P Queue implementation progress

## 1. Requirements and design direction

- Read the complete documentation at `a9aa89d`. The repository contained requirements only.
- Verified that the public GitHub repository is reachable and that a dedicated implementation branch can be pushed from this Codex workspace.
- Read [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0) at `7b01aa91a3f0074dadc00d6d4b3d098ab12dcbfd`, including the RTL and audit references. There is no existing queue interface to audit before implementation.
- Product — a hall display and two operating panels for the I2P presentation queue at Urmia University.
- Character — formal, quiet, precise.
- World — university wayfinding, with blue-black ink and the event site's burnt orange as references.
- Moments — large Persian numerals on the TV, current status on the secretary's console.
- Signature — a live lower-right connection signal tied to the server snapshot.
- Reviewed the official event and university websites. Public redistribution rights for their marks are unconfirmed. Approved assets can be supplied at runtime.
- Current stage — Go and SQLite core. Remaining — three React interfaces, browser acceptance, deployment and release.

## 2. Queue engine and service

- Implemented SQLite schema v1, serialized transactions, revision checks, operation replay and read-only reconciliation, atomic history, admin bootstrap, Argon2id credentials, role-scoped sessions, throttling and credential revocation.
- Implemented scoped WebSocket snapshots after commit, heartbeat and resource limits. A reconnect always reads the database. Undo and reset end the current undo chain to prevent repeated toggling and undoing a manager's reset as staff.
- `go test ./...` passed concurrent single-winner tests, replay, transitions, reset authorization, cross-faculty isolation, deactivation, duplicate credentials, SQLite restore, and administrator rotation.
- Commit reference — this section ships in `feat: implement transactional queue service and authentication`. Design baseline `e67ee1b`.
- Current stage — React interfaces and browser integration. Remaining — browser evidence, container and release verification.

## 3. React interfaces and browser evidence

- Implemented the Persian RTL TV, secretary and administrator interfaces, including live data, presence, offline controls, replay reconciliation, faculty and credential management and queue history.
- Reviewed the rendered screens against Unslop in pass order. Used a 4 px spacing scale, neutral surfaces, one ink accent and semantic number states, restrained line icons, short Persian copy, local Vazirmatn, logical RTL layouts, focus and touch controls, operational data as the visual, and one short call-only fade that respects reduced motion.
- Fixed the faculty password field's accessible name after the first real-browser run exposed a label and hint rendered as one name. Chromium passed after the fix. The first call reached the TV assertion in 69 ms on the workspace network.
- Captured and inspected the 18 indexed screenshots in `docs/QA.md`. Full HD and 4K use six synthetic faculties. Staff and administration were exercised at 1440 px and 390 px.
- Commit reference — queue service `e7f3213`. Interface work and QA evidence ship with `feat: deliver Persian queue interfaces and browser acceptance`.
- Current stage — container, reverse proxy, operations and release verification. Remaining — staging acceptance on event equipment, official branding files and public publication.

## 4. Container and release engineering

- Built a multi-stage Linux image with non-root runtime, local fonts, a runtime health check and persistent Compose storage. The Cloud build required passing the environment CA as a build-only secret through an untracked Dockerfile adaptation. TLS verification stayed enabled.
- Added Compose configuration for image deployment, Caddy and Nginx examples for all three path modes, online backup and administrator recovery commands, and installation, restore and rollback instructions.
- Added GitHub Actions for Go vet and race testing, TypeScript build, Chromium acceptance against Compose, multi-architecture GHCR publication, anonymous image retesting and Release creation. The Release step checks anonymous access and records the image digest.
- `go vet`, `go test -race -count=1 ./...` and the npm production dependency audit passed. Default, nested and root image runs and HTTPS proxy checks are in progress.
- Commit reference — browser evidence `787e42e`. Deployment workflow and operating guide ship with `build: package the queue and gate GHCR releases on acceptance`.
- Current stage — validate release candidate. Remaining — only publish the tested candidate, verify an anonymous pull, and obtain on-site independent acceptance.

## 5. Release candidate validated locally

- Passed Chromium on the same Compose image at the default path, a nested prefix and the root, with distinct host and application ports. An open TV tab recovered from an actual stop and start at all three paths.
- Restored the online backup into Compose, revoked restored sessions and compared the resulting state with the pre-restart data. SQLite integrity and queue-history checks passed.
- Both proxy examples validated. The complete browser lifecycle passed over HTTPS/WSS through Caddy and Nginx in the isolated workspace using local test certificates.
- Fixed the restore helper's file-owner permission and adjusted the cross-platform image so the final stage runs no target-architecture commands.
- The previous CI baseline passed in [GitHub Actions](https://github.com/metasina3/i2p-queue/actions/runs/50348119543). This candidate and the published package are independently gated by the same pipeline.
- Commit reference — deployment pipeline `7bd300f`. Corresponding recovery and cross-build changes ship with `test: verify restart and restore in the release container`.
- Current stage — publishing `v1.0.0` for staging. Remaining — public GHCR verification and Release creation, plus independent acceptance on event equipment.

## 6. Public staging release

- Released [I2P Queue v1.0.0](https://github.com/metasina3/i2p-queue/releases/tag/v1.0.0) from commit `b485ebd1b957303e9197a130a935ed2c29d2394b`. The [tag workflow](https://github.com/metasina3/i2p-queue/actions/runs/50349078736) passed the test, image publication and Release jobs.
- Published `ghcr.io/metasina3/i2p-queue:v1.0.0` for `linux/amd64` and `linux/arm64`. The OCI index digest is `sha256:48dc53d44a3564f280c5b258412ee8587f192cb151d49940bff69a0e590cac5f`.
- Pulled the public image anonymously with an empty Docker client configuration and ran it by digest with Compose. Chromium passed both scenarios at all three paths. Restoring a backup returned the same queue state.
- Downloaded the [release deployment bundle](https://github.com/metasina3/i2p-queue/releases/download/v1.0.0/i2p-queue-deploy-v1.0.0.tar.gz) and confirmed its image digest pin. The extracted Compose project pulled and started without a source checkout or build, and the Chromium lifecycle passed at `/staging/i2p/`.
- Two accelerated six-secretary runs processed 480 committed queue changes each and recovered from four planned disconnections each. Healthy batches reached the TV in 102–250 ms at the 95th percentile across those runs. Peak sampled backend RSS was about 81 MiB.
- Current stage — ready for independent staging acceptance. Runtime acceptance used Linux amd64 and Chromium. The arm64 image was built and its public manifest verified. Event hardware, a full shift, the actual faculty roster, and approved logo files remain for staging acceptance.
- Source review is open in [PR #1](https://github.com/metasina3/i2p-queue/pull/1). Development and testing took place in the isolated Codex workspace and GitHub Actions.

## 7. TV visual acceptance revision

- Continued on `codex/i2p-queue` after technical review. In the Unslop audit, the layout relied on count buckets and fixed heights, the pale surfaces competed with the queue digits, the header used a boxed text surrogate, and the footer took an entire row for connection status.
- Direction — auditorium wayfinding for festival participants. Calm and legible, with a charcoal-navy field, authentic event and university marks, muted state colors on the numbers, and a compact lower-right signal.
- Applied the Unslop passes in order. Balanced spacing and hairlines establish an even rhythm. The palette uses dark neutral structure and semantic state color. A single radio icon replaced the footer. The header uses short Persian copy. Tabular Persian digits and measured title wrapping establish hierarchy. A viewport-aware grid gives the 11-faculty view equal 4–4–3 cards. The authentic marks carry the visual identity. A two-peak 5.2-second pulse highlights a new call and respects reduced motion.
- Retrieved the actual graphics from the official website headers. Verified the source hashes and prepared local PNGs. Public redistribution rights are unconfirmed, so the public screenshot gallery excludes the logo area and the complete branded frames and deployment graphics are available separately in the owner-only review workspace.
- Real Chromium passed all 16 roster counts at Full HD and 4K, tall viewport resize, roster changes, disconnection and fresh snapshot on reconnect. A distinct rendering fixture passed nine digits and 80-character title stress tests.
- The first browser run found that the font's measured line box could extend beyond tall, sparse layouts. Reduced the numeral height cap and reran the geometry assertions successfully.
- Go vet and race tests passed. The production image passed the existing browser lifecycle, restart, backup and restore checks and the new TV matrix under Compose. The lifecycle and TV checks also passed over HTTPS/WSS through Caddy and Nginx with test certificates. The branch is ready for the project owner’s visual acceptance before the next release.

## Owner-requested revision — 2026-12-18
- Received approval to commit the original I2P, University of Urmia and Science & Technology Campus logo images in the public repository. Added the three WebP assets and recorded the new requirements in [NEXT-REVISION.md](NEXT-REVISION.md).
- Owner rejected dark TV styling and requested bright TV branding, direct QR access, staff password reveal, live session administration, PWA installation guidance, and PDF/XLSX exports.
- Status: requirements and assets only; application integration, tests, screenshots and a new release remain pending. The previous visual revision is not accepted. No claim of production deployment.

## Light theme and bundled branding

- Resumed open PR #1 at `aae475d`. The selected workspace contained no earlier checkout, stash or unfinished project files.
- Applied the owner-approved Unslop direction of formal Persian university signage. Replaced the dark field and boxed header with a light neutral field, a geometrically centered title, authentic marks and a thin orange border on white cards. The digits and corner connection signal retain semantic colors. The tested adaptive layout and motion behavior carry forward.
- The image now includes the approved WebP files and the TV serves all three through the configured base path. Removed the earlier optional PNG mount and download instructions.
- TypeScript and production asset build passed. Extended the Chromium matrix to assert logo loading, title geometry and forced light color scheme. Browser evidence, secure access, sessions, exports, installation and deployment verification are pending.
- The first Chromium run against the non-root image exposed unreadable logo files from a restrictive checkout umask. The Docker copy now makes the public artwork readable to the runtime user. The nine-digit and 80-character stress case passed on the first run.

## Faculty access, synchronized sessions and installation

- Added SQLite schema v2 with AES-256-GCM (random per-record nonce and faculty identity binding), an independent persistent key, hash-only migration, protected 24-hour invite digests and credential-free access auditing. Password rotation and deactivation invalidate invites and faculty sessions in the same transaction. Invite revocation and individual/bulk session revocation remain separate operations.
- Added the Persian staff/admin reveal flow, locally rendered printable/downloadable QR, fragment exchange, active session listings with distinct WebSocket presence and confirmations for remote logout. Session invalidation is checked in the same transaction as queue writes and by the scoped WebSocket on updates and reconnect.
- Added a staff-only runtime manifest, two local icons, a service worker with no fetch handler and a dismissible native or manual home-screen prompt. Dismissal is the only private-interface setting stored by the app.
- Go tests passed migration, faculty isolation, no-store secret responses, invite expiry/regeneration/revocation, concurrent session revocation and queue mutation, and restart rejection of revoked sessions. TypeScript production build passed. Full browser, export and deployment verification are pending.

## Credential export

- Added authenticated, no-store PDF and XLSX downloads. Each request verifies the current administrator password and live session. Argon2id remains the password verifier. Current credentials are decrypted only for explicit reveal or download and the operation is audited without recording secret values.
- XLSX has a right-to-left worksheet and explicit text cells. PDF embeds OFL-licensed Vazirmatn 33.003 with Persian shaping and repeats the headers on later pages. Unsupported glyphs are represented by code point in the PDF, with the original value retained in XLSX.
- Go export tests passed authorization, reauthentication, attachment signatures, literal handling of a formula-like string, RTL workbook view, legacy markers and successful export audit. The Chromium TV geometry matrix passed all 16 roster counts at 1080p and 4K. Full access, download and proxy verification continues.

## Deployment handoff and recovery

- Rewrote the Persian operations guide with pinned Compose install, Caddy/Nginx, runtime settings, operator controls, both key backups, hash-only migration, restore and rollback. New backups restored to this revision use `revoke-access` to discard both restored sessions and QR invites.
- Added repeatable proxy verification using fresh containers and disposable local TLS. Compose verification now exercises the access flows at all three base paths. Nginx sample access logs omit query strings. The source Compose config requires an explicit image pin, which the deployment workflow supplies.
- The Cloud Docker daemon needed a build-only CA bundle. Its storage also filled during repeated builds, so task build cache was cleared. The production Dockerfile now caches Go dependencies and compilation without storing them in build layers. The production image contains the binary, static web build, artwork and font licenses.
- Browser runs found two issues after the initial service checks. The non-root logo directory now keeps traversal permission as well as readable artwork. An invite opened in an already loaded staff tab now triggers the same fragment cleanup and exchange as a fresh navigation. The access test decodes the downloaded QR before signing in.

## Integrated verification and visual refinements

- Go vet and race tests passed, including rate limiting, schema migration, revocation during a queue write and export authorization. The deployed-image Chromium run passed queue lifecycle, real restart, backup and restore, the full TV matrix and the access suite at `/queue`, `/festival/rooms` and `/`.
- Both HTTPS/WSS proxy tests passed with local certificates and secure cookies. The Caddy test uses an explicit redirect to its nonstandard TLS port. Both test proxies forward the base path and serve WebP payloads identical to the approved source files.
- Reviewed the full TV frames, staff and administrator views, and the exported PDF. The staff heading now gives the connection label its own line on narrow screens. The access dialog gives sessions and QR/password controls side-by-side space on desktop. QR print layout hides the background roster so long rosters do not add pages. Verification of the final print treatment and screenshot publication is in progress.
- The printed QR rendered on one page even with a long administrator roster. A rasterized print decoded back to the clean staff path with its fragment-only invitation. No printed QR or unredacted export is included in the repository.
- Native install completion now uses the same non-sensitive dismissal flag as the manual prompt. This suppresses repeat prompts after a reload of an ordinary browser tab on the same origin. Help text follows the current platform, and the Chromium suite checks reload behavior and separate manual guidance.

## Owner review package

- Published 20 lossless browser and PDF evidence frames in [QA](QA.md), including 11 faculties at 1920 × 1080 and 3840 × 2160, 16 faculties and the long-title stress case, staff on mobile, the install prompt and both administrator access and export workflows. The gallery masks the QR and all example password values. The test revokes the invite and disposes of its database.
- Application changes through `f810b89` were built as the non-root Linux amd64 review image (`sha256:593d8e83ffca309f1ca15df150def71d6b8bc21a2e49a5c1f7f07b0d35c4f375`, local image ID). Go vet and race passed. The TypeScript production build passed and the npm production dependency audit reported zero vulnerabilities. The same image uses distinct ports at all three base paths. Full verification details and commands are in [QA](QA.md).
- PR #1 is ready for independent staging acceptance on the university network and actual event hardware. Proposed next version `v1.1.0`. The existing tag workflow tests the version, publishes amd64 and arm64 OCI images, verifies anonymous pull and creates the digest-pinned GitHub Release bundle. The new version awaits owner acceptance. The published `v1.0.0` tag still resolves to `b485ebd`.
- GitHub PR CI passed the full application and proxy matrix. The parallel push run stalled at different Caddy browser steps in two attempts. The proxy fixture published TCP ports while advertising HTTP/3, so it now advertises only HTTP/1.1 and HTTP/2. This changes the test fixture only. The queue and access tests continue to exercise TLS and WSS through both proxies.

## Owner selected design B and added presentation rooms — 2026-12-19
- Owner selected the two-section scoreboard concept (white faculty/location area with large white numbers on semantic red/green surfaces). Added a synthetic design mockup and the explicit room-field specification in [TV-B-ROOMS.md](TV-B-ROOMS.md).
- Implementation and acceptance pending. Room assignments in the reference image are placeholders, not actual event locations; the existing application has not been changed by this documentation commit.

## Design B and presentation rooms

- Resumed `codex/i2p-queue` at owner reference commit `32aa269`. SQLite schema 3 adds the optional public `presentation_room` label. Admin create/edit uses the existing revision-checked transaction and committed WebSocket snapshot. Omitted or null edit fields keep the stored label, and an empty string or the unchanged «اتاق» prefix clears it.
- Go vet and race tests passed. The v2-to-v3 test keeps a queued number, Argon2id-backed credential, active session, reusable QR invite and prior operation replay. Additional tests cover Unicode and control characters, API scoping, conflict recovery between a room edit and a staff action, and SQLite backup/restore. Design B, browser captures and deployment regression are in progress.
- Implemented the selected Design B in React. The white label band, lower red/green/gray number field, two-entry legend, original marks and physical lower-right signal match the owner’s reference. The Unslop RTL review kept title and room hierarchy, isolated mixed Persian/Latin labels and confined the existing call pulse to the number field. Browser comparison drove adjustments to line fitting and the 16-card layout.
- The admin editor starts new rooms with editable «اتاق », and the staff panel and roster reflect committed room edits. Chromium verified room creation, online update, offline retention and reconnect without a queue state change from the edit. The live 1–16 board matrix and the nine-digit/80-character stress case passed at 1080p and 4K. Full image and proxy regression and publication of the browser gallery are next.
- Built and tested the non-root Linux amd64 image from `2f61c30` (local image ID `sha256:405e6c45425f7c8b14a0301d5e4b436465af18845c78dafd3f3673dbf35a3ecd`). Compose passed the lifecycle, access and restart suites at `/queue`, `/festival/rooms` and `/`. The default-path backup and restore preserved the edited room and the queue snapshot. Both Caddy and Nginx passed HTTPS/WSS and access regressions.
- Upgraded the actual previous schema 2 review image on the same disposable Docker volume. The existing queue, password reveal, QR invite and staff sessions worked through the upgrade. A room edit reached both the original and the invite-created session without changing their queue state.
- Captured, visually reviewed and published 13 synthetic-data browser frames in the [Design B gallery](QA.md#design-b-with-presentation-rooms). The gallery includes 11 and 16 faculties at Full HD and 4K, mobile, offline and reconnect, both admin forms, and room display for staff. Owner acceptance remains pending for the event hardware and actual room assignments. PR #1 remains the review vehicle for the proposed `v1.1.0` candidate.

## 17. Final owner changes

- Added the absent state and the attendance gate in SQLite transactions. Only a deliberate next action increments the queue. Attend, mark absent and undo each retain distinct history and replay behavior.
- Migrated the faculty and history tables with a foreign-key integrity check. Sessions, invite access, room metadata and existing operation replay passed the migration regression.
- `go test ./...` passed, including concurrent attendance and next operations from two staff sessions.
- In progress: live display colors, staff controls, motion, and browser and deployment evidence.
- Added SQLite-backed display colors and an administrator-only, revision-checked API. WebSocket snapshots read the current palette and queue data together. Permission, cross-origin rejection, strict color validation, replay, restore and queue isolation passed in Go tests.
- Built the centered RTL staff controls, matching Design B number and room sections, manager palette previews and a two-beat number-field pulse. Chromium passed the staff lifecycle and live display settings suites, including cross-client attendance, color change, reconnect and undo. The 1–16 TV layout matrix passed. The long-label regression exposed room-highlight insets that reduced fit at Full HD. Removed the insets and verified the nine-digit/80-character case again.
- In progress: full image, proxy and same-volume migration runs, plus the final evidence gallery.
- The first attendance candidate passed Compose at all three base paths and Caddy and Nginx over HTTPS/WSS. A same-volume upgrade from the previous Design B image preserved credentials, the invite, sessions, rooms, current queue and operation replay. Restart and offline backup checks confirmed the saved palette and ordered history.
- The owner then approved orange and blue defaults, a longer Persian TV title and a full-card heartbeat. Schema 6 upgrades the untouched palette and retains saved choices. The new heartbeat animates two pairs of unequal beats with a pause, while the grid reserves space for neighboring calls. Final browser, image and recording checks are in progress.
- Go vet and fresh race tests passed for the final refinements. Chromium verified all roster sizes from 1 to 16, exact title and logo placement, room-label fit, red peak color and 5% expansion without neighboring overlap at 1080p and 4K. The native browser also passed attendance, reconnect, palette save/reset and the final heartbeat recording flow. Same-volume schema 3 to 6 migration, restart and backup passed.
- Final production-image checks passed at the default, nested and root paths, including container restart and volume restore. Caddy and Nginx passed HTTPS/WSS with attendance and palette coverage. The legacy QR/session/reveal/export and installation workflows passed again.
- Verified and committed the 1080p and 4K boards, staff and administrator screens, safe access captures, and the 11-faculty public-board recording. PR #1 awaits owner acceptance on the event hardware.

## 18. Public TV and absence audit

- TV and its public snapshot keep an absent number in the called state. Staff and manager snapshots retain the actual absence. The original heartbeat runs its course, and only the next call starts a new one.
- Schema 7 extends the append-only queue history with the acting session reference and the faculty name at the time of each action. Prior history remains available, and the operations guide includes a query for all recorded absences.
- The local deployment image built successfully. The branch CI run packages its tested Linux amd64 image and Compose configuration as a downloadable artifact.
- Go vet and race tests passed. Chromium verified the public board at 1080p and 4K and the staff attendance flow over Caddy and Nginx. A same-volume schema 6 upgrade to schema 7 and SQLite backup verified existing history and the new absence audit.

## 19. v1.5.0 workday, ledger and deployment

- Started from `main` at `9953bd7` (v1.4.0). Go vet and fresh race tests passed for the new workday, archive, reporting, QR and diagnostics code. TypeScript production build passed.
- v1.4.0 stored queue events without a day-scoped counter. Its date navigation requested a one-day range without exposing actual dates present in the database. Its TV retained a 24-hour snapshot independent of the business day. This revision splits current state from history, exposes Tehran dates with actual calls, and distinguishes a disconnected screen from an empty date. Whether the reported server still has its original events requires the new read-only inspection on that server.
- Bind-mount initialization and migration now reject an empty or ambiguous destination during upgrade. Local image and release QA are in progress.
- The real v1.4.0 container migrated from its named volume to a bind-mounted directory with the two audit events, a room, the six-digit staff credential and both original runtime keys intact. The verifier validated the result and rejected a second copy into the populated destination.
- Browser checks found that the QR canvas library writes the pixel dimensions as inline CSS. The public rendering keeps those dimensions for image resolution and uses the configured CSS width for placement and display.
- Restored the established 1080p room-text thresholds while reserving a separate QR footer. The full Chromium roster sweep and the nine-digit/80-character stress case passed. Browser tests also decoded the public QR, verified live settings and offline Tehran midnight, and downloaded all report formats. The screenshots in QA use the verified browser captures.
- Verified live QR changes and Tehran-midnight cache handling through the Nginx Proxy Manager 2.12.6 image over HTTPS/WSS. The isolated fixture mounts its own `/data` and `/etc/letsencrypt`. The expanded TV roster and archival access test fixtures use stable faculty IDs to avoid selecting an earlier synthetic faculty with the same name.
- Owner requested a pause at this checkpoint. The final source, evidence, and release continuation are recorded in [the v1.5.0 handoff](HANDOFF-V1.5.md). PR #2 is still open, and the final GitHub acceptance and v1.5.0 publication remain pending.

## 20. v1.5.0 release verification

- Resumed PR #2 at `bbaba116` and preserved the feature branch history. The handoff head passed both [PR acceptance](https://github.com/metasina3/i2p-queue/actions/runs/50791508583) and [branch acceptance](https://github.com/metasina3/i2p-queue/actions/runs/50791499322), including Caddy, Nginx and Nginx Proxy Manager.
- Added the official marks, report period, RTL print layout and repeating headers to XLSX. Native date/time values display with their Persian calendar dates. The workbook test reads the exported file back and verifies the logos, date formatting, cell values and print layout.
- Extended the authentic v1.4.0 migration fixture to cover a current day and two historical days separated by a gap. The fixture verifies the migrated audit rows, the selectable dates and old attendance, plus ticket 1 for the first new call of the historical faculty.
- Added a WebSocket test covering an online Tehran rollover in all three scopes and immediate staff socket revocation on archive. The browser acceptance covers offline rollover independently.
- Continue with PR acceptance on the final head, merge to `main`, then dispatch `queue.yml` for `v1.5.0`. Verify the public image and GitHub Release from that workflow.
