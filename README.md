# Collaborative Diagrams

A web app that allows you to collaborate with others on the creation of system architecture diagrams.

In progress. Guest sessions, boards, permissions, and live sync work today, on a plain canvas of boxes. The full editor
is next.

- `backend/`: Java 25, Spring Boot, PostgreSQL
- `frontend/`: TypeScript, React, Vite, Tailwind CSS, TanStack Query and Router
- `protocol/`: conflict-rule cases that both the Java and TypeScript tests must pass

## Run it locally

You need JDK 25, Node 24 or newer, and either Docker or a local PostgreSQL install. On Windows, use Git Bash.

```bash
docker compose up -d             # database on port 5544, or: scripts/dev-db.sh
(cd backend && ./mvnw spring-boot:run)

# in a second terminal
cd frontend && npm install && npm run dev
```

Open http://localhost:5173.

`JAVA_HOME` must point at JDK 25 if another version is your default.

If port 8080 is taken, start the backend with `PORT=8081` and the frontend (or `npm run e2e`) with
`API_URL=http://localhost:8081`.

## Test it

```bash
(cd backend && ./mvnw test)      # starts Postgres through Docker
(cd frontend && npm test)
(cd frontend && npm run e2e)     # needs the backend running
```

The sync tests make random edits while dropping connections, and print a seed when they fail. Replay one with
`SYNC_SEED=<seed> npm run e2e -- convergence`, or `-DargLine=-Dsync.seed=<seed>` for the backend.

Without Docker, start `scripts/dev-db.sh` and point the backend tests at it:

```bash
export TEST_DATABASE_URL=jdbc:postgresql://localhost:5544/diagrams_test
```
