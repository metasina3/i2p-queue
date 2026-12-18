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
