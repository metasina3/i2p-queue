# I2P Queue QA

Playwright drove Chromium against the running Go application and a fresh SQLite database. The test creates synthetic faculty records and verifies browser traffic, layout and visible state. Captures contain neither submitted passwords nor session data. The screenshots are lossless WebP at their captured device sizes.

## Screenshot gallery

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

## Release results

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

## Accelerated load and recovery

Two runs each applied 480 changes in 40 rounds through six independently authenticated secretary sessions. Each round called and presented a number in every faculty. Chromium kept the TV open and reconciled four planned browser disconnections per run. Both runs ended at number 40 for all six faculties. Each run was about three minutes. Connected batches of 12 HTTP mutations reached the TV in 102–250 ms at the 95th percentile and within 537 ms in both runs. The backend's peak sampled RSS was about 81 MiB on the second run. The event-length shift on the actual staging network remains part of independent acceptance.

## Verified behavior

- Backend tests cover one winner for concurrent requests at the same revision, stored replay outcomes, queue transitions and undo, access isolation, duplicate passwords, credential revocation, restart and backup recovery.
- Browser tests cover logins, direct URLs, refresh, locally hosted font and bundled assets, runtime cookie scope, Origin enforcement, queue transitions and history, faculty creation and editing, password rotation and deactivation, and reset confirmation.
- The healthy local run measured 69 ms from the first secretary click to the TV assertion. This measures the test browser's local network and rendering path.
- Offline testing used Chromium network controls on an open TV and secretary panel. Another connected secretary made a change. Both offline clients showed the fresh state after reconnect. A separate interrupted request let the server commit and then dropped the response before reconciliation.
- Layout assertions cover no horizontal overflow in tested viewports, loaded Persian glyphs, RTL and no clipped TV cards for six faculties at both resolutions.
- Independent acceptance still needs the actual faculty list, event devices and a full simulated shift on the staging network.
