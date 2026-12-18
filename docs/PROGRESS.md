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
- Commit reference — this section ships in `feat: implement transactional queue service and authentication`; design baseline `e67ee1b`.
- Current stage — React interfaces and browser integration. Remaining — browser evidence, container and release verification.

## 3. React interfaces and browser evidence

- Implemented the Persian RTL TV, secretary and administrator interfaces, including live data, presence, offline controls, replay reconciliation, faculty and credential management and queue history.
- Reviewed the rendered screens against Unslop in pass order. Used a 4 px spacing scale, neutral surfaces, one ink accent and semantic number states, restrained line icons, short Persian copy, local Vazirmatn, logical RTL layouts, focus and touch controls, operational data as the visual, and one short call-only fade that respects reduced motion.
- Fixed the faculty password field's accessible name after the first real-browser run exposed a label and hint rendered as one name. Chromium passed after the fix. The first call reached the TV assertion in 69 ms on the workspace network.
- Captured and inspected the 18 indexed screenshots in `docs/QA.md`. Full HD and 4K use six synthetic faculties; staff and administration were exercised at 1440 px and 390 px.
- Commit reference — queue service `e7f3213`; interface work and QA evidence ship with `feat: deliver Persian queue interfaces and browser acceptance`.
- Current stage — container, reverse proxy, operations and release verification. Remaining — staging acceptance on event equipment, official branding files and public publication.

## 4. Container and release engineering

- Built a multi-stage Linux image with non-root runtime, local fonts, a runtime health check and persistent Compose storage. The Cloud build required passing the environment CA as a build-only secret through an untracked Dockerfile adaptation. TLS verification stayed enabled.
- Added Compose configuration for image deployment, Caddy and Nginx examples for all three path modes, online backup and administrator recovery commands, and installation, restore and rollback instructions.
- Added GitHub Actions for Go vet and race testing, TypeScript build, Chromium acceptance against Compose, multi-architecture GHCR publication, anonymous image retesting and Release creation. The Release step checks anonymous access and records the image digest.
- `go vet`, `go test -race -count=1 ./...` and the npm production dependency audit passed. Default, nested and root image runs and HTTPS proxy checks are in progress.
- Commit reference — browser evidence `787e42e`; deployment workflow and operating guide ship with `build: package the queue and gate GHCR releases on acceptance`.
- Current stage — validate release candidate. Remaining — only publish the tested candidate, verify an anonymous pull, and obtain on-site independent acceptance.

## 5. Release candidate validated locally

- Passed Chromium on the same Compose image at the default path, a nested prefix and the root, with distinct host and application ports. An open TV tab recovered from an actual stop and start at all three paths.
- Restored the online backup into Compose, revoked restored sessions and compared the resulting state with the pre-restart data. SQLite integrity and queue-history checks passed.
- Both proxy examples validated. The complete browser lifecycle passed over HTTPS/WSS through Caddy and Nginx in the isolated workspace using local test certificates.
- Fixed the restore helper's file-owner permission and adjusted the cross-platform image so the final stage runs no target-architecture commands.
- The previous CI baseline passed in [GitHub Actions](https://github.com/metasina3/i2p-queue/actions/runs/50348119543). This candidate and the published package are independently gated by the same pipeline.
- Commit reference — deployment pipeline `7bd300f`; corresponding recovery and cross-build changes ship with `test: verify restart and restore in the release container`.
- Current stage — publishing `v1.0.0` for staging. Remaining — public GHCR verification and Release creation, plus independent acceptance on event equipment.
