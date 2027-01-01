# Collaborative Diagrams

A web app that allows you to collaborate with others on the creation of diagrams/text with any combination of shapes/text.
This app draws inspiration from Mural. 

Accounts, boards, search, sharing, live sync, version history, exports, and an editor with text boxes, sticky
notes, shapes, connectors, colours, copy and paste, pictures and videos, and undo work today. People can also have their
own AI draw on a board while they watch, such as to map out an article: see [docs/AiDrawing.md](docs/AiDrawing.md). See [docs/Editor.md](docs/Editor.md) for how the editor works, and [docs/Accounts.md](docs/Accounts.md) for
accounts and sharing, [docs/Testing.md](docs/Testing.md) for the tests, and [docs/Performance.md](docs/Performance.md)
for load test results, [docs/History.md](docs/History.md) for undo and earlier versions,
[docs/Exports.md](docs/Exports.md) for PNG, SVG, and PDF files, [docs/Media.md](docs/Media.md) for pasted pictures and
videos, [docs/Search.md](docs/Search.md) for search and why it can use Kafka,
[docs/RateLimiting.md](docs/RateLimiting.md) for limits on how fast one person can go,
[docs/Deploying.md](docs/Deploying.md) for putting it online,
and [docs/SeveralServers.md](docs/SeveralServers.md) for running more than one backend.
For a system overview, see [docs/Architecture.md](docs/Architecture.md).

- `backend/`: Java 25, Spring Boot, PostgreSQL, and optionally Kafka
- `frontend/`: TypeScript, React, Vite, Tailwind CSS, TanStack Query and Router
- `protocol/`: conflict-rule and drawing cases that both the Java and TypeScript tests must pass

## Run it locally

You need JDK 25, Node 24 or newer, and either Docker or a local PostgreSQL install. On Windows, use Git Bash.

```bash
docker compose up -d             # database on port 5544, or: scripts/dev-db.sh
(cd backend && ./mvnw spring-boot:run)

# in a second terminal
cd frontend && npm install && npm run dev
```

Open http://localhost:5173. People log in with Google or GitHub, which needs keys from them. To do without, start the
backend with `SPRING_PROFILES_ACTIVE=fake-login` and run `node scripts/fake-login.mjs`, which pretends to be both. See
[docs/RunningInstructions.md](docs/RunningInstructions.md#logging-in).

`JAVA_HOME` must point at JDK 25 if another version is your default.

If port 8080 is taken, start the backend with `PORT=8081` and the frontend (or `npm run e2e`) with
`API_URL=http://localhost:8081`.

## Test it

```bash
(cd backend && ./mvnw verify)             # starts Postgres through Docker
(cd frontend && npm run test:coverage)
(cd frontend && npm run e2e)              # needs the backend running with the fake-login profile
```

The first two fail below 100% coverage, and so does CI. `./mvnw test` and `npm test` skip that check.

The sync tests make random edits while dropping connections, and print a seed when they fail. Replay one with
`SYNC_SEED=<seed> npm run e2e -- convergence`, or `-DargLine=-Dsync.seed=<seed>` for the backend.

Without Docker, start `scripts/dev-db.sh` and point the backend tests at it:

```bash
export TEST_DATABASE_URL=jdbc:postgresql://localhost:5544/diagrams_test
```
