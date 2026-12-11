---
title: Quickstart
description: Run Ganek on your own machine or server with Docker Compose.
sidebar: { order: 1 }
---

Ganek ships as a Docker Compose stack: a FastAPI backend, a Next.js frontend, a background worker, Postgres, Redis and MinIO for CV storage. Everything runs on your machine; nothing phones home.

## Requirements

- Docker with Compose v2 (`docker compose version` works).
- About 2 GB of RAM for the full stack.
- x86-64 or arm64 (Apple Silicon, Graviton and Raspberry Pi 5 all work).
- Time for the first build. The bundled compose file builds the backend and frontend images from source, which takes several minutes on a laptop and longer on a small server or a Raspberry Pi. Later starts reuse the built images. To skip the build, use the [pre-built images](#pre-built-images).

## Start the stack

```bash
git clone https://github.com/ganek-dev/ganek && cd ganek
cp .env.example .env        # edit as needed, see Configuration
sed -i.bak "s/^GANEK_SECRET_KEY=.*/GANEK_SECRET_KEY=$(openssl rand -hex 32)/" .env && rm .env.bak
docker compose up
```

The `sed` line replaces the placeholder `GANEK_SECRET_KEY` in `.env` with a random one. Ganek will not start while that key is empty or still the `change-me` placeholder: the backend and worker exit with an error that names the variable. Generate a secret with `openssl rand -hex 32` and paste it in by hand if you prefer.

On the first start the `migrate` service applies the database migrations and seeds the open question bank, then the app comes up. Open <http://localhost:3000> and follow the setup wizard: it creates your company and the first admin account.

## Check it

In a second terminal, in the same directory:

```bash
docker compose ps
```

`backend`, `frontend`, `worker`, `postgres`, `redis` and `minio` should each show `(healthy)` in the status column. The frontend turns healthy only after the backend does, and the worker can take about a minute. The `migrate` service does not appear here: it runs once and exits. If the backend never starts, read `docker compose logs migrate` first.

Then ask the app itself:

```bash
curl http://localhost:3000/api/health
```

The answer is `{"status":"ok","mode":"single"}`. That request goes through the frontend to the backend, so an `ok` proves both are up.

Ports on the host:

| Service | Address | Notes |
|---|---|---|
| Frontend | `localhost:3000` | the only port you need |
| Backend API | `127.0.0.1:8000` | bound to localhost; keep it behind the frontend or a proxy |
| MinIO | `127.0.0.1:9000`, console `9001` | localhost only; candidates upload through the presigned endpoint you configure |

Postgres and Redis are not published on the host.

## Pre-built images

Every release publishes `ghcr.io/ganek-dev/ganek-backend` and `ghcr.io/ganek-dev/ganek-frontend` tagged with the version (`0.6.0`) and `latest`. Pin a version tag in production and read the [upgrade notes](/self-hosting/#upgrades) before moving.

To run them instead of building, check out the release tag that matches the image, so the compose file and the images agree, and add a `docker-compose.override.yml` next to `docker-compose.yml` (compose reads it automatically):

```bash
git checkout v0.6.0
```

```yaml
services:
  backend: { image: "ghcr.io/ganek-dev/ganek-backend:0.6.0" }
  worker: { image: "ghcr.io/ganek-dev/ganek-backend:0.6.0" }
  migrate: { image: "ghcr.io/ganek-dev/ganek-backend:0.6.0" }
  frontend: { image: "ghcr.io/ganek-dev/ganek-frontend:0.6.0" }
```

```bash
docker compose pull
docker compose up --no-build
```

The published frontend image is built for uploads to `http://localhost:9000`. If you set `GANEK_S3_PUBLIC_ENDPOINT_URL` to anything else, build the frontend yourself (drop its line from the override) so its Content Security Policy allows your upload origin.

The images are self-contained: the backend image carries the open question bank, so a compose file that only references the published images seeds it without a repository checkout. The `./questions` bind mount in the bundled compose file is optional; it exists so a checkout can seed locally edited YAML.

## Your own database

Ganek expects a database of its own. The bundled Postgres has an isolated volume and no published port. If you point Ganek at an existing server instead, create a dedicated database for it and set `GANEK_DATABASE_URL`; do not share a database with another application.

To use your own server:

1. Create an empty database and a user that owns it.
2. Add the URL to `.env`, using the `postgresql+asyncpg://` scheme:

   ```bash
   GANEK_DATABASE_URL=postgresql+asyncpg://ganek:secret@db.example.com:5432/ganek
   ```

3. Check that compose picked it up for the backend, the worker and the migrate job:

   ```bash
   docker compose config | grep GANEK_DATABASE_URL
   ```

4. Run `docker compose up -d`. The migrate job creates the tables and seeds the question bank in your database.

The other services still wait for the bundled `postgres` container on start, but it holds no Ganek data. Once the stack is up you can stop it with `docker compose stop postgres`; the next `docker compose up` starts it again.

## If something is off

- **Port 3000 is taken.** `docker compose up` fails with `port is already allocated` or `address already in use`. Stop the other program (`lsof -i :3000` names it), or publish the frontend on another host port with a `docker-compose.override.yml` (needs Compose 2.24 or newer for `!override`):

  ```yaml
  services:
    frontend:
      ports: !override ["3001:3000"]
  ```

  Then open <http://localhost:3001> and set `GANEK_PUBLIC_BASE_URL=http://localhost:3001` in `.env` so links in emails and the sitemap match.
- **CV upload fails from a phone or another computer.** The candidate's browser uploads straight to object storage at `GANEK_S3_PUBLIC_ENDPOINT_URL`, which defaults to `http://localhost:9000`. On any other device `localhost` is that device, and the bundled MinIO only listens on `127.0.0.1` anyway. Uploads from the machine running the stack work; for anything else, route a hostname the other device can reach to MinIO on port 9000 (see [reverse proxy](/self-hosting/#reverse-proxy)), set `GANEK_S3_PUBLIC_ENDPOINT_URL` to it in `.env` and run `docker compose up -d --build`. The rebuild matters: the address is baked into the frontend's Content Security Policy at build time.
- **Emails are not sent.** No email provider is set by default, so Ganek skips every email and marks it failed with `Email not configured`. Set the `GANEK_SMTP_*` variables (or `GANEK_EMAIL_PROVIDER=mailjet` and its keys) and `GANEK_EMAIL_FROM` in `.env`, see [Configuration](/configuration/), then run `docker compose up -d` so the backend and the worker pick them up.

## Next

- [Configuration](/configuration/): every environment variable with its default.
- [Self-hosting](/self-hosting/): the production checklist, reverse proxy, upgrades, backups.
- [Compliance pack](/compliance/): what to do before your first candidate.
