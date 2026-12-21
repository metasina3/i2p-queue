# I2P Queue QA

Playwright drove Chromium against the running Go application and a fresh SQLite database. The test creates synthetic faculty records and verifies browser traffic, layout and visible state. Captures contain neither submitted passwords nor session data. The screenshots are lossless WebP at their captured device sizes.

## v1.5.0 — Tehran workday, export and public QR

| View | Chromium captures |
| --- | --- |
| Public TV with 11 faculties | [1080p](screenshots/v1.5.0/tv-board-11-1080.webp) · [4K](screenshots/v1.5.0/tv-board-11-4k.webp) · [1366 × 768](screenshots/v1.5.0/tv-11-1366x768.webp) |
| The public link on phones and tablets | [768 × 1024](screenshots/v1.5.0/tv-11-768x1024.webp) · [390 × 844](screenshots/v1.5.0/tv-board-11-mobile.webp) · [320 × 568](screenshots/v1.5.0/tv-11-320x568.webp) |
| Administration | [Absences](screenshots/v1.5.0/absences.webp) · [Timeline](screenshots/v1.5.0/timeline.webp) · [Reports](screenshots/v1.5.0/reports.webp) · [Live QR settings](screenshots/v1.5.0/qr-settings.webp) |

- The 1080p and 4K matrix covers every roster size from 1 to 16, including 1, 4, 8, 11 and 15. Actual captures use synthetic faculty and room data. The QR image contains the test instance’s public page URL.
- Real Chromium tests decoded the QR, applied position and size through the admin panel and WebSocket, and verified that old numbers clear at Tehran midnight while the browser is offline. The TV regression also covers long names and rooms, nine Persian digits, reduced motion and reconnect.
- The report test exercised the three download formats through the admin interface. The Go tests verify effective attendance, a three-day ledger with a gap, archive and revocation, SQLite counts, authenticated exports, workbook values, PDF pagination and individual PNG pages inside a ZIP.
- An authentic v1.4.0 image populated the old named volume. The migration script checked the preserved audit history, access and room metadata after mounting the copy in the new version and rejected a second copy into that destination. Public and privileged representations of the migrated absence were verified independently.
- Verify with `go test -race -count=1 ./...` under `backend`, and `deploy/verify-image.sh IMAGE`, `deploy/verify-proxies.sh IMAGE`, and `deploy/verify-migration.sh IMAGE`. The branch and release workflows exercise the canonical Dockerfile and record their own results.

## Public display and absence audit

- TV keeps a no-show in the called color with the same number and completes any heartbeat already running. Staff sees the committed absence, including after reconnect. The public HTTP response and WebSocket snapshot both project it as called.
- The browser regression checks a live no-show, the legend, the active heartbeat, reconnect and undo. The Go and SQLite tests cover the audit row, access boundaries, faculty rename, undo, idempotent retry, migration and restoration. The screenshots in the following revision show the earlier public palette. [Current 1080p board](screenshots/private-attendance/tv-board-11-1080.webp) · [Current 4K board](screenshots/private-attendance/tv-board-11-4k.webp)

## Attendance and display settings

Chromium rendered the final Design B with synthetic room assignments and all four queue states. The full-screen board showed 11 faculties in rows of 4–4–3 with «ایده تا محصول دانشگاه ارومیه» centered between the three original marks. The recordings and captures are from the live app.

[Watch the heartbeat recording](screenshots/attendance-display/tv-heartbeat.mp4). A staff member deliberately called ۲ for دانشکده مهندسی و فناوری. The lower-left card grows by 5% on the stronger beat, goes red, eases back and repeats the pair after a pause. The other ten cards stay in place. The 1280 × 720 clip has no audio.

| Interface | Chromium captures |
| --- | --- |
| TV with 11 faculties | [1920 × 1080](screenshots/attendance-display/tv-board-11-1080.webp) · [3840 × 2160](screenshots/attendance-display/tv-board-11-4k.webp) · [Mobile viewport](screenshots/attendance-display/tv-board-11-mobile.webp) |
| TV layout and recovery | [16 faculties at 4K](screenshots/attendance-display/tv-board-16-4k.webp) · [Disconnected](screenshots/attendance-display/tv-board-offline-11-1080.webp) · [Reconnected](screenshots/attendance-display/tv-board-reconnected-10-1080.webp) |
| Staff | [Sign-in](screenshots/attendance-display/staff-login.webp) · [Awaiting attendance](screenshots/attendance-display/staff-awaiting-attendance.webp) · [Presenting](screenshots/attendance-display/staff-presenting.webp) · [Absent on mobile](screenshots/attendance-display/staff-absent-mobile.webp) · [Install guidance](screenshots/attendance-display/staff-install-mobile.webp) |
| Administration | [Sign-in](screenshots/attendance-display/admin-login.webp) · [Roster](screenshots/attendance-display/admin-dashboard.webp) · [Create faculty](screenshots/attendance-display/admin-faculty-create.webp) · [Edit faculty](screenshots/attendance-display/admin-faculty-edit.webp) · [History](screenshots/attendance-display/admin-history.webp) |
| Display settings | [Default palette](screenshots/attendance-display/admin-display-defaults.webp) · [Saved custom color with black foreground](screenshots/attendance-display/admin-display-custom.webp) |
| Credentials and sessions | [Live sessions and masked QR](screenshots/attendance-display/admin-sessions-qr.webp) · [PDF and XLSX controls](screenshots/attendance-display/admin-credential-export.webp) |

- Chromium verified layouts from 1 to 16 faculties at Full HD and 4K, including long titles and room labels, nine-digit counters, light mode under a system dark preference and the precise title and logo placement. The animation test measured adjacent calling cards at the 5% red peak and checked that they fit without overlap. A reduced-motion page rendered the static called color.
- Real staff sessions exercised both attendance outcomes, undo, the blocked-next message, rejected concurrent next, missed HTTP responses and reconnect. Palette edits reached both TV and staff without a new pulse, a counter change or a queue event. Reload, reset and offline reconnection restored the correct colors. Existing browser flows covered QR login, revocation of individual and bulk sessions, password reveal, real PDF/XLSX downloads and PWA guidance.
- Go vet and fresh race tests passed. Tests exercised simultaneous staff actions, strict color validation, role and Origin checks, idempotent retries, revision conflicts, schema migrations and SQLite restore. A schema 3 container upgraded to schema 6 on the same volume with the existing password, invite, sessions, room, call and operation replay. Restart and backup retained the new palette and queue history.

- The final non-root image passed Compose at `/queue`, `/festival/rooms` and `/` with distinct app and host ports. Compose also verified backup and restore, and a live screen recovered from a container restart. The Caddy and Nginx runs passed the queue, access and settings suites over HTTPS and WSS.
- The captures were reviewed for RTL placement and clipping at their target sizes. Credential screens were captured with empty password fields and the QR image masked. The recording uses the public board only.

To record again from a disposable test instance, install Playwright FFmpeg and run `display.spec.ts` with `TEST_PULSE_VIDEO` set to a local `.webm` path. `TEST_DISPLAY_SHOTS` and `TEST_TV_SHOTS` capture the display settings and board. Run `tv-board.spec.ts` first on that instance to populate a synthetic board for the recording.

## Design B with presentation rooms

These are Chromium captures of the running application with synthetic faculties and room assignments. The [owner’s Design B mockup](design/tv-b-with-rooms.webp) is the visual reference. The live captures use the same local branding, with a white title and room section above a substantial colored number field. The form captures precede password entry and contain no credentials.

| Screen | Capture |
| --- | --- |
| TV, 11 faculties in 4–4–3 rows | [1080p](screenshots/design-b/tv-board-11-1080.webp) · [4K](screenshots/design-b/tv-board-11-4k.webp) |
| TV, 16 faculties and long labels | [1080p](screenshots/design-b/tv-board-16-1080.webp) · [4K](screenshots/design-b/tv-board-16-4k.webp) |
| TV on mobile | [390 × 844 viewport](screenshots/design-b/tv-board-11-mobile.webp) |
| TV connection recovery | [Offline at 1080p](screenshots/design-b/tv-board-offline-11-1080.webp) · [Offline at 4K](screenshots/design-b/tv-board-offline-11-4k.webp) · [Reconnected at 1080p](screenshots/design-b/tv-board-reconnected-10-1080.webp) |
| Administrator room field | [Faculty roster](screenshots/design-b/admin-dashboard.webp) · [Create faculty](screenshots/design-b/admin-faculty-create.webp) · [Edit faculty](screenshots/design-b/admin-faculty-edit.webp) |
| Staff room display | [Desktop](screenshots/design-b/staff-panel.webp) · [Mobile](screenshots/design-b/mobile-staff-panel.webp) |

- The browser matrix exercised every count from 1 to 16 at 1920 × 1080 and 3840 × 2160. It measured equal cards and centered partial rows, tested the three tones and thin orange border, and verified the division between labels and numbers. Separate stress snapshots use nine-digit numbers and 80-character faculty and room labels. The mobile check covered a centered partial row, room fit and horizontal overflow. The committed frames show real live synthetic data from the server.
- The end-to-end room scenario filled the editable «اتاق » default, updated the room in an open administrator, staff and TV context, and held the previous room while the TV and one staff browser were disconnected. The room edit preserved the queue number and state, produced no pulse, and reached the offline views in the reconnect snapshot. The test verifies Persian digits including leading zeros and a missing room line when unset.
- Go’s schema 2 migration test used real encrypted credentials, an existing session, a valid invite and a committed call. The same test exercises v3 backup restoration and concurrent queue/room writes with a stale revision. Additional cases validate optional JSON values, trimming, label length and characters, role boundaries and plaintext label values in the public projection.
- The non-root image built from the Design B application and test changes at `2f61c30` passed Compose at `/queue`, `/festival/rooms` and `/` on distinct app and host ports. Default-path backup and restore kept the edited room and the original queue-event count. Caddy and Nginx passed the HTTPS/WSS lifecycle and access suites. A separate same-volume upgrade from the previous schema 2 review image verified the existing password, invite, sessions and queue, then wrote the new room.
- Use `TEST_TV_SHOTS` for the TV frames and `TEST_SCREENSHOTS` for the operator panels with the [existing image verification](#reproduce-the-revision-checks). The QA SQLite backup check includes the edited room. Physical viewing distance and the actual university room assignments remain part of owner acceptance.

## Historical white-card light revision

The test data is synthetic. This earlier gallery shows the complete approved branding. The QR image is masked in the browser capture, and the test revoked that invite before publication. Captures are lossless WebP at their recorded dimensions. Passwords, cookie values, invite fragments, databases and export files are excluded from the gallery.

| Screen | Capture |
| --- | --- |
| TV, 11 faculties, 4–4–3 | [Full HD](screenshots/light/tv-board-11-1080.webp) · [4K](screenshots/light/tv-board-11-4k.webp) |
| TV, 16 faculties and long Persian title | [Full HD](screenshots/light/tv-board-16-1080.webp) · [4K](screenshots/light/tv-board-16-4k.webp) |
| TV on mobile and offline at 4K | [Mobile](screenshots/light/tv-board-11-mobile.webp) · [Offline 4K](screenshots/light/tv-board-offline-11-4k.webp) |
| Staff login and queue controls | [Login](screenshots/light/staff-login.webp) · [Desktop](screenshots/light/staff-panel.webp) · [Mobile](screenshots/light/staff-panel-mobile.webp) · [Offline](screenshots/light/staff-disconnected.webp) |
| Staff home-screen prompt | [Mobile installation guidance](screenshots/light/staff-install-mobile.webp) |
| Admin login and roster | [Login](screenshots/light/admin-login.webp) · [Roster](screenshots/light/admin-dashboard.webp) · [Mobile roster](screenshots/light/mobile-admin-dashboard.webp) |
| Admin faculty and history | [Create](screenshots/light/admin-faculty-create.webp) · [Edit](screenshots/light/admin-faculty-edit.webp) · [History](screenshots/light/admin-history.webp) |
| Admin faculty access and export | [Live sessions and masked QR](screenshots/light/admin-sessions-qr.webp) · [Credential export dialog](screenshots/light/admin-credential-export.webp) · [PDF rendering with password values masked](screenshots/light/credential-pdf.webp) |

### Verification

- Playwright drove Chromium at 1920 × 1080 and 3840 × 2160 for every count from 1 to 16. The eleven-card view used 4–4–3 with a centered final row. Tests assert title centering, physical logo placement, all three original images loaded, thin outlines, local font loading, light color scheme under a system dark preference, and no TV clipping. The stress fixture covers an 80-character title and nine Persian digits. The TV preserves its last snapshot offline and suppresses repeat pulses on reconnect.
- Browser tests decode the downloaded QR before signing in. The one-page browser print also decoded back to the scoped staff invitation. The QR works from a fresh or already-open staff tab, where the fragment is removed before exchange. Two browser contexts share the queue revision. Individual and bulk logout reach the affected sessions, including an offline client on reconnect. Concurrent writes from both browser contexts at the same revision produced one commit and one conflict. Login with an invalidated invite returns to the password form. The staff manifest and worker use the active base path. Tests check that Cache Storage stays empty.
- Backend tests cover migration of hash-only faculty passwords and existing sessions, encryption key validation, authenticated encryption scoped to each faculty, access isolation and CSRF checks, invite expiry and rotation, concurrent queue writes and revocation, restart, no-store responses, download authorization, credential-free audit and XLSX formula protection.
- The exported PDF was rendered using Poppler and inspected for Persian shaping, layout and clipping. The font is embedded. The workbook was also opened independently with openpyxl to verify its RTL view, text cells and content. Browser tests verified both download signatures.
- The same non-root image passed Compose at `/queue`, `/festival/rooms` and `/` with different host and application ports. An open TV recovered after an actual container restart at each path. The default configuration passed SQLite backup integrity, restore and recovery of the previous public queue snapshot. Caddy at `/queue` and Nginx at `/festival/rooms` passed local TLS redirects, WSS, Secure cookies, the lifecycle and the access suite. Tests compared each deployed WebP to the source file byte for byte.

### Reproduce the revision checks

```sh
(cd backend && go vet ./... && go test -race -count=1 ./...)
npm --prefix frontend ci
npm --prefix frontend run build
(cd frontend && npx playwright install --with-deps chromium)
docker build -t i2p-queue:qa .
deploy/verify-image.sh i2p-queue:qa
deploy/verify-proxies.sh i2p-queue:qa
```

`TEST_SCREENSHOTS`, `TEST_TV_SHOTS` and `TEST_ACCESS_SHOTS` take absolute directories for PNG captures. `TEST_EXPORT_FILES` is for private inspection of disposable test downloads. The deployed university host, viewing distance and actual iOS/Safari install flow still need independent owner acceptance. The v1.0.0 release and its tag have been preserved.

## Historical dark TV revision (superseded)

Playwright drove the running application through the real admin HTTP API and public WebSocket. The browser displayed each active roster size from 1 through 16 at 1920 × 1080 and 3840 × 2160. It checked the card bounds, equal tile size, centering of each row, and separation of the text and numerals. Eleven cards formed 4–4–3 at both TV resolutions. The same browser tab reflowed at 900 × 1380 and returned to 4–4–3 when resized back. It also reflowed when a faculty was added and when five were disabled.

The live roster includes long Persian titles and multi-digit queue numbers. A separate rendering test supplies the maximum nine-digit format and an 80-character title to the real browser through an intercepted WebSocket. A fresh call runs a 5.2-second pulse in the default motion setting. The reduced-motion browser displays the new number and called state immediately. The disconnect test keeps the last board on screen, shows a message at the bottom right and then applies a newer snapshot after reconnect.

### TV review gallery

The images below are real Chromium captures cropped below the official marks. The viewport column gives the full browser resolution before cropping. The earlier captures predate the owner’s approval to include the three official images.

| Screen | Source viewport | What it shows |
| --- | --- | --- |
| [11 faculties, Full HD](screenshots/tv-board-11-1080.webp) | 1920 × 1080 | Equal 4–4–3 panels, a centered final row and a long title |
| [11 faculties, 4K](screenshots/tv-board-11-4k.webp) | 3840 × 2160 | The same arrangement at native 4K |
| [1 faculty](screenshots/tv-board-1-1080.webp) | 1920 × 1080 | One centered panel with a large call number |
| [6 faculties](screenshots/tv-board-6-1080.webp) | 1920 × 1080 | The board adapts to a smaller roster |
| [10 faculties](screenshots/tv-board-10-1080.webp) | 1920 × 1080 | Two complete rows and a centered pair |
| [12 faculties](screenshots/tv-board-12-1080.webp) | 1920 × 1080 | Three full rows of equal tiles |
| [16 faculties](screenshots/tv-board-16-1080.webp) | 1920 × 1080 | The tested maximum roster with every tile visible |
| [Disconnected at Full HD](screenshots/tv-board-offline-11-1080.webp) | 1920 × 1080 | Eleven retained panels and a compact disconnect message |
| [Disconnected at 4K](screenshots/tv-board-offline-11-4k.webp) | 3840 × 2160 | The same corner treatment at 4K |
| [Reconnected at Full HD](screenshots/tv-board-reconnected-10-1080.webp) | 1920 × 1080 | The later number and roster replace cached state |

The existing browser lifecycle and restart suite passed at the default, nested and root runtime paths against the candidate image. The default configuration also passed the online SQLite backup and restore check and the TV matrix. Go vet, race tests and the TypeScript production build passed. Both proxy examples passed the lifecycle and TV checks over HTTPS/WSS with local test certificates. Measured numeral contrast against the card surfaces is 8.32:1 for called, 8.75:1 for presenting and 9.21:1 for idle.

The current test and capture instructions are listed under the light revision above.

## v1.0.0 screenshot gallery

| Screen | Viewport | What it shows |
| --- | --- | --- |
| [TV before first call](screenshots/tv-idle-1080.webp) | 1920 × 1080 | Six faculties with grey, idle counters |
| [TV with mixed queue states](screenshots/tv-mixed-1080.webp) | 1920 × 1080 | Called in brick red, presenting in green, idle in grey |
| [TV at 4K](screenshots/tv-mixed-4k.webp) | 3840 × 2160 | The same live board with proportional type and spacing |
| [TV offline](screenshots/tv-disconnected.webp) | 1920 × 1080 | Last snapshot remains visible with an offline bar |
| [TV reconnected](screenshots/tv-reconnected.webp) | 1920 × 1080 | Fresh number appears without a reload or replayed call effect |
| [Secretary login](screenshots/staff-login.webp) | 1440 × 900 | One faculty password field |
| [Secretary panel](screenshots/staff-panel.webp) | 1440 × 900 | Current number, presenting state and three queue controls |
| [Secretary panel offline](screenshots/staff-disconnected.webp) | 1440 × 900 | Disconnection banner and disabled controls |
| [Administrator login](screenshots/admin-login.webp) | 1440 × 900 | Separate username and password fields |
| [Administrator dashboard](screenshots/admin-dashboard.webp) | 1440 × 900 | Faculty order, status and row actions |
| [Add faculty](screenshots/admin-faculty-create.webp) | 1440 × 900 | Form for name, position, access and faculty password |
| [Edit faculty](screenshots/admin-faculty-edit.webp) | 1440 × 900 | Faculty details and display/access controls |
| [Queue history](screenshots/admin-history.webp) | 1440 × 900 | Recorded queue transitions and the confirmed reset |
| [TV on mobile](screenshots/mobile-tv.webp) | 390 × 844 | Two-column display |
| [Secretary login on mobile](screenshots/mobile-staff-login.webp) | 390 × 844 | Touch-width login form |
| [Secretary panel on mobile](screenshots/mobile-staff-panel.webp) | 390 × 844 | Stacked number and actions |
| [Administrator login on mobile](screenshots/mobile-admin-login.webp) | 390 × 844 | Mobile username and password form |
| [Administrator dashboard on mobile](screenshots/mobile-admin-dashboard.webp) | 390 × 844 | Faculty rows and actions stack without horizontal scrolling |

## Repeat locally

Run these commands from the repository root with Node and Docker Compose installed.

```sh
npm --prefix frontend ci
(cd frontend && npx playwright install --with-deps chromium)
docker build -t i2p-queue:qa .
deploy/verify-image.sh i2p-queue:qa
```

The test uses disposable containers and databases. Set `TEST_SCREENSHOTS` to an absolute output directory to write PNG captures, or set `CHROMIUM_PATH` to use an installed Chromium. For a fresh staging instance, `TEST_ORIGIN`, `TEST_BASE`, `TEST_ADMIN_USERNAME` and `TEST_ADMIN_PASSWORD` can point the suite to that instance. The lifecycle test creates and changes records, so give it a disposable database.

## v1.0.0 release results

| Check | Result |
| --- | --- |
| Go formatting, vet and race tests | Passed |
| TypeScript and production asset build | Passed |
| Chromium on Compose at `/queue/`, `/festival/rooms/` and `/` | Two scenarios passed at each path with distinct host and application ports |
| Browser watching a real container restart | Last state stayed visible, connection fell offline, then the tab recovered automatically |
| Online backup and Compose restore | SQLite integrity check passed. Freshly opened restored database returned the same queue state after session revocation |
| Caddy and Nginx | Both example configurations loaded successfully. Full browser lifecycle passed over local HTTPS/WSS through Caddy at `/queue/` and Nginx at `/festival/rooms/` |
| Public GHCR image | Anonymous pull passed. The published digest passed two Chromium scenarios at each of the three base paths and the Compose backup/restore check |
| Downloaded release bundle | Compose pulled the pinned image and started it without source or a build. The lifecycle passed at `/staging/i2p/` with a separate host and application port |

[GitHub Actions release run](https://github.com/metasina3/i2p-queue/actions/runs/50349078736) · [GitHub Release](https://github.com/metasina3/i2p-queue/releases/tag/v1.0.0)

## v1.0.0 accelerated load and recovery

Two runs each applied 480 changes in 40 rounds through six independently authenticated secretary sessions. Each round called and presented a number in every faculty. Chromium kept the TV open and reconciled four planned browser disconnections per run. Both runs ended at number 40 for all six faculties. Each run was about three minutes. Connected batches of 12 HTTP mutations reached the TV in 102–250 ms at the 95th percentile and within 537 ms in both runs. The backend's peak sampled RSS was about 81 MiB on the second run. The event-length shift on the actual staging network remains part of independent acceptance.

## v1.0.0 baseline verification

- Backend tests cover one winner for concurrent requests at the same revision, stored replay outcomes, queue transitions and undo, access isolation, duplicate passwords, credential revocation, restart and backup recovery.
- Browser tests cover logins, direct URLs, refresh, locally hosted font and bundled assets, runtime cookie scope, Origin enforcement, queue transitions and history, faculty creation and editing, password rotation and deactivation, and reset confirmation.
- The healthy local run measured 69 ms from the first secretary click to the TV assertion. This measures the test browser's local network and rendering path.
- Offline testing used Chromium network controls on an open TV and secretary panel. Another connected secretary made a change. Both offline clients showed the fresh state after reconnect. A separate interrupted request let the server commit and then dropped the response before reconciliation.
- Layout assertions cover no horizontal overflow in tested viewports, loaded Persian glyphs, RTL and no clipped TV cards for six faculties at both resolutions.
- Independent acceptance still needs the actual faculty list, event devices and a full simulated shift on the staging network.
