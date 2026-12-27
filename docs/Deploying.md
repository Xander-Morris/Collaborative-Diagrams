# Deploying

The app runs as one container. The `Dockerfile` builds the frontend, puts it inside the server, and the server answers
for both. With everything on one address, cookies and WebSockets need no special settings.

These steps use free plans: [Render](https://render.com) for the server and [Neon](https://neon.com) for Postgres.
Logging in with Google and GitHub is free too.

## 1. Database

Create a project in Neon and open its connection details. **Turn connection pooling off**, so that the host has no
`-pooler` in it. Servers tell each other about edits with `LISTEN`, which doesn't work through the pooler.

Neon shows one address, `postgresql://USER:PASSWORD@HOST/DATABASE?...`. The server wants it in three parts:

| Setting             | Value                                                |
| ------------------- | ---------------------------------------------------- |
| `DATABASE_URL`      | `jdbc:postgresql://HOST/DATABASE?sslmode=require`    |
| `DATABASE_USERNAME` | `USER`                                               |
| `DATABASE_PASSWORD` | `PASSWORD`                                           |

The server creates its tables when it first starts.

## 2. Google and GitHub logins

Both need to know the app's address. Render's is `https://NAME.onrender.com`, where `NAME` is the `name` in
`render.yaml`, unless someone else has it. If you use another address, replace it everywhere below.

**Google**: in the [Google Cloud console](https://console.cloud.google.com), make a project, then open
[Google Auth Platform](https://console.cloud.google.com/auth/overview) and choose **Get started**.

1. Fill in the app's name and your email. Choose **External** as the audience.
2. Under **Clients**, create a client of the type **Web application**.
3. Add the authorised redirect URI `https://NAME.onrender.com/api/auth/finish/google`.
4. Copy the client ID and secret.
5. Under **Audience**, choose **Publish app**. Until then, only the test users you list there can log in. The app only
   asks for a name and email, which doesn't need Google's review.

**GitHub**: open **Settings > Developer settings > OAuth Apps** and choose **New OAuth App**.

1. The homepage is `https://NAME.onrender.com`.
2. The authorization callback URL is `https://NAME.onrender.com/api/auth/finish/github`.
3. Copy the client ID, and generate a client secret.

| Setting                | Value                       |
| ---------------------- | --------------------------- |
| `GOOGLE_CLIENT_ID`     | From Google                 |
| `GOOGLE_CLIENT_SECRET` | From Google. Keep it secret |
| `GITHUB_CLIENT_ID`     | From GitHub                 |
| `GITHUB_CLIENT_SECRET` | From GitHub. Keep it secret |

These go into Render, not into a file in the repository:

- **First deploy:** Render asks for them in step 3.
- **Already deployed:** open the service in Render's dashboard, choose **Environment**, add the four settings and save
  with a deploy. Render doesn't ask for settings added to `render.yaml` later.

To log in on your own computer, put them in `.env` instead. See [RunningInstructions.md](RunningInstructions.md#logging-in).

If a button leads to an error about the redirect address, the one given there isn't exactly the one the app uses.

## 3. Server

Push the repository to GitHub. In Render, choose **New > Blueprint** and pick it. Render reads `render.yaml` and asks for
the settings above. Each push to `main` then deploys again.

If you use your own domain, set `ALLOWED_ORIGINS` to its address, such as `https://diagrams.example.com`. Render's own
address is allowed already. Also change the addresses at Google and GitHub.

## What to expect from free plans

- **The first visit after a quiet spell is slow.** The server sleeps when nobody uses it, and has to start again.
- **Space is limited**, and pasted files are kept in the database. `MEDIA_PER_PERSON` (100 MB) and `MEDIA_TOTAL` (500 MB)
  keep them from filling it. See [Media.md](Media.md).
- **Kafka is off**, since it would need another server. Search works the same without it. See [Search.md](Search.md#without-kafka).
- **Neon limits how much is read each month** as well. Browsers keep files they have seen, which helps.

## Trying the image locally

With Docker and the development database running:

```bash
docker build -t diagrams .
docker run -p 8080:8080 -e DATABASE_URL=jdbc:postgresql://host.docker.internal:5544/diagrams diagrams
```
