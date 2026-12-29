# The tests

There are three sets, and GitHub Actions runs all of them on every pull request and every push to `main`.

| Set      | Command                                | Runs against                                     |
| -------- | -------------------------------------- | ------------------------------------------------ |
| Backend  | `./mvnw verify` in `backend`           | The whole server, with a real Postgres           |
| Frontend | `npm run test:coverage` in `frontend`  | The whole app in a simulated browser (jsdom)     |
| Browser  | `npm run e2e` in `frontend`            | Real browsers, the real server, and its database |

## Coverage

The backend and frontend sets fail unless they run 100% of lines and branches. No backend code is left out. The frontend
leaves out only the generated route tree. When a check fails, the report shows what was missed:

- Backend: `backend/target/site/jacoco/index.html`
- Frontend: `frontend/coverage/index.html`

In CI, the same reports are attached to the failed run.

Coverage shows that code ran, not that it is right. The tests below are what check that people's boards agree.

## Working together

Collaboration is simulated at each level, because each catches different mistakes.

**On the server**, `CollaborationTest` connects several people to one board over real WebSockets. They move the same
shape, delete what someone else is connecting to, lose edit access halfway, or all draw at once. Each person's screen is
rebuilt only from the messages they received, and at the end all of them must match what a newcomer sees. `PeersTest` does the same with two
whole servers that share only a database, and with lost messages, a crashed server, and database connections cut.

**With an AI**, `BoardToolsTest` connects a real MCP client to the real server, and `ai.spec.ts` watches its diagram grow in
a real browser. `ArrangerTest` lays out random diagrams and checks that nothing overlaps.

**In search**, `SearchTest` repeats, drops, and shuffles the edits on their way to the index, and `KafkaSearchTest` sends
them through a real Kafka that runs inside the test, so it needs no Docker. See [Search.md](Search.md).

**In the app**, `collaboration.test.tsx` opens the whole app twice, as two people, on an in-memory server. Messages move
only when the test says so, so it can decide exactly what each person had seen when they acted. That makes clashes
repeatable instead of a matter of luck.

**In real browsers**, `sharing.spec.ts` and `sync.spec.ts` have two or three people draw, drag, go offline, and come
back. Someone also closes the tab while offline, and their edits have to arrive when they open the board again.

**At random**, three tests of live editing make edits nobody thought of while connections drop and messages repeat, then check that
everyone converges:

- `SyncTest` with a plain client against the real server
- `engine.test.ts` with the real client against the in-memory server, trying 500 different orders of events, in which
  tabs are also closed and opened again
- `convergence.spec.ts` with the real client against the real server

The first and last print a seed when they fail. The [README](../README.md) shows how to replay it.

## Things to know when adding tests

- jsdom has no layout. `src/test/setup.ts` gives React Flow the little it needs, and `src/test/canvas/mouse.ts` drags the
  way React Flow expects.
- jsdom has no IndexedDB either, so `fake-indexeddb` stands in for it. It is emptied after each test.
- `src/test/app.tsx` opens the app at any address, and `src/test/elements.ts` makes shapes.
- Nothing contacts Google or GitHub. `FakeLogin` stands in for them in the backend tests, and `scripts/fake-login.mjs` in
  the browser tests, so the server still does everything it does with the real ones.
- Backend tests make their own accounts and boards, so they can share a database.
