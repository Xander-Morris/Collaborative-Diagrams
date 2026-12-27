# Running the app (PowerShell)

Every command here is for PowerShell. Each block starts from the repo root.

You need JDK 25, Node 24 or newer, and PostgreSQL. The paths below assume PostgreSQL 19 and Eclipse Temurin JDK 25.0.5
in their default folders, so change them if yours differ.

The backend runs on port 8081 here, which leaves the default 8080 free for other projects.

## First-time setup

Skip this if `.local\pg` already exists. It creates a database just for this project, separate from any other Postgres on
your machine.

```powershell
$env:Path = "C:\Program Files\PostgreSQL\19\bin;$env:Path"
initdb -D .local/pg -U diagrams --auth=trust --encoding=UTF8 --locale=C
pg_ctl -D .local/pg -w -l .local/pg.log -o "-p 5544 -c listen_addresses=localhost" start
createdb -h localhost -p 5544 -U diagrams diagrams
createdb -h localhost -p 5544 -U diagrams diagrams_test
```

Then install the frontend packages:

```powershell
cd frontend
npm install
```

## Start the app

### 1. Database

Check whether it is already running:

```powershell
$env:Path = "C:\Program Files\PostgreSQL\19\bin;$env:Path"
pg_ctl -D .local/pg status
```

If it says `no server running`, start it:

```powershell
pg_ctl -D .local/pg -w -l .local/pg.log -o "-p 5544 -c listen_addresses=localhost" start
```

### 2. Backend

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot"
$env:PORT = "8081"
cd backend
.\mvnw.cmd spring-boot:run
```

It is ready when the log says `Started Application`. Leave this terminal open.

Backend changes apply by themselves. VS Code's Java extension compiles a file when you save it, and Spring Boot devtools
then restarts the app in about a second. In an editor that doesn't compile on save, run `.\mvnw.cmd compile` in another
terminal. Changes to `pom.xml` or environment variables still need Ctrl+C and a fresh start.

### 3. Frontend

In a second terminal:

```powershell
$env:API_URL = "http://localhost:8081"
cd frontend
npm run dev
```

Open http://localhost:5173.

### Logging in

There are two ways to log in while developing.

**With a pretend Google and GitHub**, which needs no setup. In a third terminal:

```powershell
node scripts/fake-login.mjs
```

Then restart the backend from step 2 with this set first:

```powershell
$env:SPRING_PROFILES_ACTIVE = "fake-login"
```

The buttons now lead to a page where you type any name and email. The same email is the same person. Never use this
where real people sign up.

**With the real ones.** Make a Google client and a GitHub OAuth app as [Deploying.md](Deploying.md) describes, but with
these addresses. GitHub allows one address for each app, so the one you deploy needs its own.

| Where                       | Address                                         |
| --------------------------- | ----------------------------------------------- |
| Google redirect URI         | `http://localhost:5173/api/auth/finish/google`  |
| GitHub homepage             | `http://localhost:5173`                         |
| GitHub callback URL         | `http://localhost:5173/api/auth/finish/github`  |

Put the keys in a file named `.env` in the repo root, which Git ignores, and restart the backend:

```properties
GOOGLE_CLIENT_ID=<from Google>
GOOGLE_CLIENT_SECRET=<from Google>
GITHUB_CLIENT_ID=<from GitHub>
GITHUB_CLIENT_SECRET=<from GitHub>
```

Environment variables with the same names win over the file, which is how to set them on a server. With neither, the
buttons lead to an error page at Google or GitHub.

### Search with Kafka

Search works without Kafka. To send edits through it, as [Search.md](Search.md) describes, start Docker Desktop, and then
Kafka:

```powershell
docker compose --profile kafka up -d kafka
```

Restart the backend from step 2 with the profile added:

```powershell
$env:SPRING_PROFILES_ACTIVE = "fake-login,kafka"
```

Leave out `fake-login` to log in with the real Google and GitHub. If Kafka is somewhere else than `localhost:9092`, set
`$env:KAFKA_SERVERS`. To stop it:

```powershell
docker compose --profile kafka stop kafka
```

## Stop the app

Press Ctrl+C in the backend and frontend terminals. The database keeps running until you stop it:

```powershell
$env:Path = "C:\Program Files\PostgreSQL\19\bin;$env:Path"
pg_ctl -D .local/pg -w stop
```

## Run the tests

Backend, with the database running:

```powershell
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot"
$env:TEST_DATABASE_URL = "jdbc:postgresql://localhost:5544/diagrams_test"
cd backend
.\mvnw.cmd verify
```

Frontend, which needs no database or backend:

```powershell
cd frontend
npm run test:coverage
```

Both fail below 100% coverage, as CI does. [Testing.md](Testing.md) says how to find what was missed.

Browser tests, with the database and backend running, and the backend started with
`$env:SPRING_PROFILES_ACTIVE = "fake-login"`. They use Microsoft Edge. They start the pretend Google and GitHub unless
it is already running. If a frontend is already running on port 5173 they use it, so it must have been started with
`$env:API_URL` set. Otherwise they start one:

```powershell
$env:API_URL = "http://localhost:8081"
cd frontend
npm run e2e
```

## Troubleshooting

- **`Port 8081 was already in use`**: set `$env:PORT` to another port, and use the same port in `$env:API_URL`.
- **`This page didn't load`, `Request failed (404)`**: the frontend is probably calling another project on port 8080.
  Press Ctrl+C in its terminal, set `$env:API_URL = "http://localhost:8081"`, and run `npm run dev` again.
- **`npm.ps1 cannot be loaded because running scripts is disabled`**: use `npm.cmd` in place of `npm`.
- **Java version errors**: `$env:JAVA_HOME` must point at JDK 25. `$env:` settings last only until you close the
  terminal, so set them again in each new one.
