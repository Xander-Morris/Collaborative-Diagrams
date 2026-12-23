# Collaborative Diagrams: design and build plan

## Context

This project replaces Jobs Scraper on Xander's resume. It needs backend systems depth that holds up in an interview, a clean frontend, and a live demo that makes sense within seconds. The repo currently holds only a README.

**Decided by the user**
- Frontend: TypeScript, React, Vite, TailwindCSS, TanStack Query. Backend: Java, Spring Boot, PostgreSQL.
- Sync: server-ordered operation log (chosen over Yjs, which leaves a thin backend, and a custom CRDT, which needs two matching merge implementations).
- Focus: system architecture diagrams.
- Hosting: free tier only.

**Goals:** edits converge under concurrency, disconnects and duplicate sends; the server is the authority on permissions and validity; resume numbers come from a repeatable load test.

**Non-goals:** character-level co-editing inside one label (last commit wins), edits surviving a page reload while offline, freehand drawing, comments, mobile editing (mobile is view-only).

## Constraints that shaped the design

| Finding | Consequence |
|---|---|
| Render free: 512 MB, 0.1 CPU, sleeps after 15 idle minutes, about a minute to wake, plus JVM startup | Demo opens instantly from a bundled template and queues edits until the server wakes |
| Production is one instance | Redis is a config switch, off in production. Multi-instance runs in Docker Compose, integration tests and load tests |
| Neon Postgres scales to zero | No constant database polling in production |
| Frontend and backend are on different sites | REST goes through a Vercel rewrite so cookies are first-party. The WebSocket connects directly to Render using a short-lived ticket |
| Spring Boot 4.1 docs list support up to Java 26; JDK 27 is installed | Target Java 25 LTS |

**Setup needed from the user:** install JDK 25 and Docker Desktop. Before M6: Render, Neon and Vercel accounts, plus a GitHub OAuth app. Maven comes from the wrapper.

## Architecture

```
React editor ── REST via Vercel rewrite ──> Spring Boot ──> Postgres (source of truth)
     └───────── WebSocket + ticket ───────> Room per board
                                              └─ OpBus: in-process | Redis pub/sub
```

### Data model (Flyway, `JdbcClient`; no JPA)
- `app_user`: GitHub id or guest flag, display name, colour
- `board`: owner, title, `head_seq`, link access (`none`/`viewer`/`editor`), `expires_at` for guest boards
- `board_member`: board, user, role (`owner`/`editor`/`viewer`)
- `board_op`: PK `(board_id, seq)`, unique `(board_id, client_op_id)`, actor, `changes jsonb`, timestamp
- `board_snapshot`: board, seq, `state jsonb`, optional label (a label makes it a named version)
- Spring Session JDBC tables

### Operations
- An operation is an atomic list of changes: `create`, `update` (property patch) or `delete`.
- Elements are nodes (service, database, queue, cache, client, external, group, text, basic shapes) or connectors (endpoints, label, style). Z-order uses fractional index keys, with ties broken by id.
- Conflicts resolve per property, in server order. Moving and recolouring the same node at once keeps both edits.
- An update to a deleted element is dropped. A connector to a deleted node is rejected. Deleting a node also deletes its connectors.
- The server broadcasts the **resolved** changes, cascades included, so conflict rules live only in Java and the client reducer stays trivial.

### Commit path
1. Each board's room has a single writer (virtual thread) that drains queued operations into one transaction. Start with one operation per transaction, then add batching in M5 and measure the difference.
2. `SELECT head_seq ... FOR UPDATE` on the board row. This is what keeps ordering correct across instances.
3. Recheck the role. Return the original result if `client_op_id` was already committed.
4. If the room's in-memory state is behind `head_seq`, load the missing operations. Then validate, assign `seq`, insert and update the head.
5. After commit: apply to the room, acknowledge, broadcast, publish to `OpBus`.

Bus delivery is allowed to fail. Receivers ignore duplicates and fill sequence gaps from Postgres. In Redis mode, active rooms also compare `head_seq` every 5 seconds, which covers an instance dying between commit and publish.

### WebSocket protocol (plain JSON over Spring `WebSocketHandler`, no STOMP)
- Client: `hello {ticket, lastSeq}` (the ticket names the board), `submit {opId, changes}`, `presence`
- Server: `welcome {role, headSeq, snapshot | ops}`, `committed {seq, opId, actor, changes}`, `rejected {opId, reason}`, `presence`, `resync`
- The ticket is HMAC-signed, valid for 30 seconds, scoped to a user and board, and sent in `hello` so it never appears in URLs or logs.
- Cursors and in-progress drags are presence messages, throttled and never stored. A drag writes one operation when it ends.
- Send buffers are bounded. Presence is dropped first; a client that stays too slow is disconnected and catches up from `lastSeq`.
- Message size and rate limits per connection. Permission changes go over the bus and disconnect revoked users.
- Tabs hidden for 5 minutes disconnect, so idle tabs don't keep free services awake.

### Snapshots and history
- Snapshot every 200 operations, off the commit path. Loading a board means latest snapshot plus later operations.
- Prune operations only when they are older than 7 days **and** covered by a snapshot. A client behind the pruned range gets `resync` and is told its unsent edits were discarded.
- Restoring a version commits a normal operation containing the diff, so collaborators see it live and it can itself be reverted.
- Cleanup (guest boards after 24 hours, pruning) runs at startup and hourly, since the host may sleep through a schedule.

### Auth
GitHub OAuth plus one-click guests, so no passwords or reset emails. HttpOnly session cookies with CSRF protection on REST; origin check on the WebSocket. Share links carry the board's link access level.

## Frontend

- **Reuse from `../JobsScraper/frontend`:** the setup for TanStack Router, shadcn, Tailwind 4, Vitest, MSW, oxlint and Prettier.
- **Canvas:** `@xyflow/react` in controlled mode, for pan, zoom, selection and connection handling. Effort goes into sync and design rather than rebuilding those.
- **Two kinds of state, kept apart:**
  - TanStack Query owns REST data: board list, members, versions. Uses a query key factory, shared `queryOptions`, route-loader prefetching, cursor pagination, and optimistic rename/delete with rollback. WebSocket events invalidate members and versions.
  - A framework-free `SyncEngine` owns the live document, exposed through `useSyncExternalStore` with per-element subscriptions.
- **SyncEngine:** `view = confirmed + pending`. A remote commit applies to `confirmed` and pending edits replay on top. Reconnect uses backoff with jitter and resends pending operations with the same ids.
- **Undo:** reverses only your own edits, and only properties that still hold the value you set.
- **Screens:** landing, board list, editor (tool rail, canvas, inspector, presence, share dialog, version history), and demo.
- **`/demo`:** two live editors side by side as two guests on a private copy of a board showing this app's own architecture. One pane has a "Disconnect" switch, so a lone visitor can watch edits diverge and reconcile. Shows "Waking server" while the backend starts.
- **Look:** quiet neutral interface, with colour reserved for people and node types. Light and dark themes. Use the frontend-design skill for M4, and show the user the direction before building it out.

## Layout

```
backend/    Spring Boot: auth/, board/, sync/ (Room, OpCommitter, OpBus, protocol), history/
frontend/   src/sync/ (engine), src/canvas/, src/features/, src/routes/
protocol/   JSON fixtures read by both Java and TypeScript tests
loadtest/   Node harness that reuses frontend/src/sync
compose.yaml   Postgres, Redis, two backend instances, Caddy load balancer
```

## Milestones

Each one ends working and tested. Work on feature branches, writing tests first for sync and commit logic.

1. **Foundation:** save this design to `docs/superpowers/specs/`, scaffold both apps, Compose, Flyway, CI, guest sessions, board CRUD with roles.
2. **Sync core:** protocol fixtures, commit path, rooms, `SyncEngine`, reconnect. Proven with a bare canvas of draggable boxes in two browsers.
3. **Editor:** all node types, connectors, inspector, multi-select, copy/paste, undo, presence and drag previews.
4. **Product and design:** visual design pass, board list, sharing, GitHub login, version history, snapshots and pruning, `/demo`.
5. **Scale and proof:** `RedisOpBus`, two-instance tests, backpressure, batching, metrics (Micrometer), load test with before/after results.
6. **Ship:** Render, Neon and Vercel deployment, JVM memory limits and startup tuning (AOT cache), README with architecture diagram and measured results.

M1 to M4 plus M6 already make a complete resume project. If time runs short, M5 can follow the first deploy, but the multi-instance and performance claims wait for it.

## Verification

- **Backend integration (Testcontainers):** concurrent submits yield gapless sequences; duplicate `opId` commits once; revoked and viewer users can't write; snapshot plus operations equals full replay; restore works.
- **Convergence:** seeded random runs with several clients under delay, drops, duplicates and reconnects. Every client must equal the server's state. Failing seeds are printed for replay. `fast-check` covers `SyncEngine` alone.
- **Contract:** Java and TypeScript both pass the `protocol/` fixtures.
- **Multi-instance:** two app contexts share Postgres and Redis; dropped bus messages are recovered from Postgres.
- **End to end (Playwright):** two browsers edit together, one goes offline and reconciles, undo leaves the other user's edits alone, `/demo` is usable with the backend down.
- **Load test:** clients and boards vs committed operations per second and p50/p99 submit-to-delivery latency, recording hardware and settings.
- **Production check:** cold visit to `/demo` in a private window after the backend has slept.

## Draft resume bullets (fill in only from measured results)

- Built a real-time collaborative architecture diagram editor in Java, Spring Boot, React, and PostgreSQL, using a server-ordered operation log with idempotent writes and optimistic client rebasing.
- Synchronized multiple server instances through Redis pub/sub with PostgreSQL gap recovery, sustaining **[X]** ops/sec at **[Y]** ms p99 across **[Z]** clients in load tests.
