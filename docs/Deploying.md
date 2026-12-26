# Deploying

The app runs as one container. The `Dockerfile` builds the frontend, puts it inside the server, and the server answers
for both. With everything on one address, cookies and WebSockets need no special settings.

These steps use free plans: [Render](https://render.com) for the server, [Neon](https://neon.com) for Postgres, and
[Brevo](https://www.brevo.com) for the emails with sign-up codes.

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

## 2. Email

Create a Brevo account, verify the address you want to send from, and make an SMTP key.

| Setting         | Value                             |
| --------------- | --------------------------------- |
| `MAIL_HOST`     | `smtp-relay.brevo.com`            |
| `MAIL_USERNAME` | The login on Brevo's SMTP page    |
| `MAIL_PASSWORD` | The SMTP key, not an API key      |
| `MAIL_FROM`     | The address you verified          |

Free Render servers can't connect to the usual email ports, 25, 465, and 587, so `render.yaml` uses 2525. Any other
provider works too if it has STARTTLS on that port. Without `MAIL_HOST`, codes only appear in the server's log.

## 3. Server

Push the repository to GitHub. In Render, choose **New > Blueprint** and pick it. Render reads `render.yaml` and asks for
the settings above. Each push to `main` then deploys again.

If you use your own domain, set `ALLOWED_ORIGINS` to its address, such as `https://diagrams.example.com`. Render's own
address is allowed already.

## What to expect from free plans

- **The first visit after a quiet spell is slow.** The server sleeps when nobody uses it, and has to start again.
- **Space is limited**, and pasted files are kept in the database. `MEDIA_PER_PERSON` (100 MB) and `MEDIA_TOTAL` (500 MB)
  keep them from filling it. See [Media.md](Media.md).
- **Neon limits how much is read each month** as well. Browsers keep files they have seen, which helps.

## Trying the image locally

With Docker and the development database running:

```bash
docker build -t diagrams .
docker run -p 8080:8080 -e DATABASE_URL=jdbc:postgresql://host.docker.internal:5544/diagrams diagrams
```
