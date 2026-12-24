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

### Sign-up codes

Signing up asks for a code sent by email. Nothing is really sent by default: the code is in the backend's log, and in a
file named after the address in `.local\mail`.

To send real email, create a file named `.env` in the repo root and restart the backend. Git ignores this file. Any
provider that offers SMTP with STARTTLS works. For [Resend](https://resend.com):

```properties
MAIL_HOST=smtp.resend.com
MAIL_PORT=587
MAIL_USERNAME=resend
MAIL_PASSWORD=<your Resend API key>
MAIL_FROM=onboarding@resend.dev
```

`onboarding@resend.dev` only delivers to the email of the Resend account itself. To reach anyone else, verify a domain
at Resend and use an address on it as `MAIL_FROM`.

Environment variables with the same names win over the file, which is how to set them on a server. Always set `MAIL_HOST`
where real people sign up.

To go back to codes in the log for one terminal, run `$env:MAIL_HOST = " "` before starting the backend. The space
matters, because PowerShell deletes a variable set to nothing.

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

Browser tests, with the database and backend running, and the backend started with `$env:MAIL_HOST = " "`,
because they read the codes from `.local\mail`. They use Microsoft Edge. If a frontend is already
running on port 5173 they use it, so it must have been started with `$env:API_URL` set. Otherwise they start one:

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
