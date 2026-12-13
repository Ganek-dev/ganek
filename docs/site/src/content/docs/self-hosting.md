---
title: Self-hosting
description: Production checklist, reverse proxy, upgrades, backups and restore, email deliverability, scaling.
sidebar: { order: 3 }
---

Candidate personal data lives in your Ganek instance, so the production checklist is also a GDPR checklist. The [compliance pack](/compliance/) covers the controller side; this page covers the box.

## Production checklist

- **HTTPS everywhere.** Terminate TLS at your reverse proxy and set `GANEK_COOKIE_SECURE=true` (it defaults to `false` for plain-HTTP development). Quiz, status and interview links are bearer tokens; plain HTTP exposes them.
- **Backend behind the proxy.** The default compose binds port 8000 to `127.0.0.1`. Keep it that way, or publish it only behind a proxy. `GANEK_TRUST_PROXY_HEADERS` reads `X-Forwarded-For`; a directly reachable backend lets clients spoof their IP and dodge the rate limits.
- **Change every default credential.** `POSTGRES_PASSWORD`, `GANEK_S3_ACCESS_KEY`, `GANEK_S3_SECRET_KEY`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, and a fresh `GANEK_SECRET_KEY` plus `GANEK_ENCRYPTION_KEY`.
- **Frontend port 3000 on localhost.** Your reverse proxy is the only way in: [bind port 3000 to localhost](#bind-port-3000-to-localhost).
- **MinIO stays private.** The console and API bind to localhost. Candidates only need the presigned-upload origin in `GANEK_S3_PUBLIC_ENDPOINT_URL`.
- **Redis.** The compose network keeps it internal. Any other topology needs `requirepass` (`redis://:password@host:6379/0`); job payloads reference candidate data.
- **Email over TLS.** Keep `GANEK_SMTP_STARTTLS=true` for anything beyond a local catcher; candidate names and links transit email.
- **Encryption at rest.** The app sets no S3 server-side-encryption headers. Enable encryption on the storage layer (MinIO KMS or SSE, disk encryption, or a provider that encrypts by default), and on the Postgres volume.
- **Backups follow erasure.** If you back up the database or the CV bucket, keep the rotation window at or below your configured retention period, and never restore erased candidates: completing the rotation completes the erasure. See [Backups and restore](#backups-and-restore).
- **Set `GANEK_PUBLIC_BASE_URL`** so emails and the sitemap carry the right origin.

## Reverse proxy

Route the public hostname to the frontend on port 3000. The frontend proxies `/api/*` to the backend, so one upstream is enough. Two rules:

- **Overwrite `X-Forwarded-For`, never append to it.** The backend rate-limits on the first address in that header, so a proxy that appends lets a client pick its own address. Caddy overwrites it by default; in nginx set it to `$remote_addr`.
- **Keep port 3000 away from the internet.** The default compose publishes the frontend on all interfaces, so a client could skip the proxy and send any header. [Bind it to localhost](#bind-port-3000-to-localhost) with a compose override; a host firewall alone does not close it.

Candidates upload CVs straight to object storage with presigned URLs. Give that its own hostname, route it to MinIO on port 9000, set `GANEK_S3_PUBLIC_ENDPOINT_URL` to it (for example `https://uploads.example.com`), then rebuild the frontend image (`docker compose up --build -d`) so its Content Security Policy allows the origin. The proxy must keep the `Host` header as the browser sent it: the upload URL is signed against it.

### Caddy

Caddy on the same host as the compose stack. It gets the certificates, overwrites `X-Forwarded-For`, sets `X-Forwarded-Proto` and keeps `Host`.

```text title="Caddyfile"
careers.example.com {
	reverse_proxy localhost:3000
}

# optional: CV uploads, GANEK_S3_PUBLIC_ENDPOINT_URL=https://uploads.example.com
uploads.example.com {
	reverse_proxy localhost:9000
}
```

If Caddy runs as a container on the compose network instead, use `frontend:3000` and `minio:9000` as upstreams.

### nginx

Bring your own certificates (certbot or similar). nginx refuses bodies over 1 MB by default; logos go up to 2 MB through the frontend and CVs up to `GANEK_CV_MAX_SIZE_MB` (10 by default) to the uploads host.

```nginx title="/etc/nginx/conf.d/ganek.conf"
server {
    listen 443 ssl;
    server_name careers.example.com;
    ssl_certificate     /etc/ssl/careers.example.com/fullchain.pem;
    ssl_certificate_key /etc/ssl/careers.example.com/privkey.pem;
    client_max_body_size 4m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 443 ssl;
    server_name uploads.example.com;
    ssl_certificate     /etc/ssl/uploads.example.com/fullchain.pem;
    ssl_certificate_key /etc/ssl/uploads.example.com/privkey.pem;
    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:9000;
        proxy_set_header Host $http_host;  # with the port, as signed
        proxy_request_buffering off;
    }
}
```

### Bind port 3000 to localhost

Docker writes its own iptables rules for published ports, and they run before ufw and firewalld see the traffic. A firewall rule that blocks 3000 therefore leaves it open. Bind the port to `127.0.0.1` instead, in a `docker-compose.override.yml` next to `docker-compose.yml` (needs Compose 2.24 or newer for `!override`):

```yaml title="docker-compose.override.yml"
services:
  frontend:
    ports: !override ["127.0.0.1:3000:3000"]
```

`!override` replaces the published ports. Without it Compose appends the new mapping to the default `3000:3000`, and the port stays open on every interface. MinIO (9000, 9001) and the backend (8000) already bind to `127.0.0.1` in the default compose, so they need no override.

Apply it with `docker compose up -d`, then check: `docker compose ps frontend` lists `127.0.0.1:3000->3000/tcp` and no `0.0.0.0:3000`. The proxy on the same host still reaches `localhost:3000`; a proxy container on the compose network uses `frontend:3000` and needs no published port at all.

### Custom domain

A self-hosted instance serves its careers page on whatever hostname the proxy routes to the frontend, so your own domain needs no extra feature. Point its DNS at the proxy, use it as the site address in the Caddyfile or the nginx `server_name`, and set `GANEK_PUBLIC_BASE_URL` to it (for example `https://careers.example.com`) so the links in candidate emails, the sitemap and the Open Graph URLs use it.

In multi mode, `GANEK_TENANT_DOMAIN` serves each company on `<slug>.<domain>`: the proxy sends `*.<domain>` to the frontend with a wildcard certificate. Unset, each company's careers page lives at `/c/<slug>`.

The Custom domain card under Settings, Branding (a company claims its own domain with a DNS TXT record) belongs to the hosted Team plan and does not show on a self-hosted instance.

## Demo data

An empty workspace shows little. `scripts/dev_seed.sh` builds **ACME Ganek** inside the running backend container: three users, seven published jobs that read like real postings and carry screening questions, one curated questionnaire (the SRE job serves it instead of tag-auto picks), 26 fictional applicants with CVs and 17 completed quizzes driven through the real quiz engine, with realistic answer timings, three hires, a couple of integrity flags, notes, a spread of stages over the last three weeks, a source on every application (LinkedIn, Google, a newsletter link, a referring site) and 30 days of page views per job and source, so the job overview reads like a live careers page. Everything is fictional; candidate addresses end in `@example.com`, so no mail can reach a real inbox.

```sh
scripts/dev_seed.sh            # create if missing
scripts/dev_seed.sh --reset    # delete and rebuild
```

Log in as `erika@acme.example` with `ganek-demo-1` (set `GANEK_DEMO_PASSWORD` before seeding to choose another); `jonas@acme.example` is a member and `max@acme.example` a reviewer, both with the same password. The careers page is at `/c/acme`. In single mode `/` serves the oldest company, which is ACME Ganek on a fresh database. The seed is deterministic and idempotent: running it again leaves an existing ACME Ganek alone unless you pass `--reset`.

**Public demo instance.** The project runs one at [demo.ganek.dev](https://demo.ganek.dev). This is how it is built:

1. Run a separate stack with SMTP unset. The demo's candidates cannot receive mail anyway.
2. Set `GANEK_DEMO_PASSWORD` to something other than the default. The seed and the nightly reset both read it.
3. Seed it with `scripts/dev_seed.sh`.
4. Set `GANEK_DEMO_RESET_SLUG=acme` in its `.env`. The worker then deletes and rebuilds that company every night at 04:07 UTC, so visitors always find the same workspace.
5. Set `GANEK_DEMO_MODE=true`. Never set this on a real workspace.

What demo mode changes:

- **Applying works end to end, but nothing a visitor enters is kept.** Name, email and links are replaced with fictional values before they are stored, the message is dropped, and CV upload is refused: every application gets one sample PDF instead. No email leaves the box.
- **The shared login stays usable.** Changing the password or two-factor settings, signing out everywhere, inviting or editing users and connecting Google are refused.
- **Everything else stays open.** Branding, company settings, jobs, quizzes, API keys and webhooks can be changed; the nightly reset puts them back.
- **The frontend knows.** The sign-in options endpoint reports `demo: true` and the shared login, so the app shows a demo banner and the login page offers one-click sign-in as the demo admin.

## Upgrades

1. Read the release notes on GitHub. A release that adds a migration says so.
2. Back up first (below).
3. Update the code or the images, depending on how you run Ganek:
   - **Built from source** (the bundled compose file): check out the new release tag and rebuild. `main` is for development and can carry migrations no release has yet, so a production install follows release tags, not `main`:

     ```bash
     git fetch --tags
     git checkout v<new>
     docker compose up --build -d
     ```
   - **[Pre-built images](/quickstart/#pre-built-images)**: check out the new release tag (`git checkout v<new>`), bump the tag in `docker-compose.override.yml`, then `docker compose pull && docker compose up -d --no-build`. Keep `--no-build`: the bundled services still carry their `build:` sections, so `--build` would build from source and replace the pulled images under the same name.

   The `migrate` service applies pending migrations and seeds the question bank; the backend and the worker start only after it finished successfully, so new code never runs against the old schema. Nothing runs migrations by hand. If a migration fails, the backend and the worker stay down: read `docker compose logs migrate`, fix the cause (or restore the backup) and run `docker compose up -d` again.
4. Do not downgrade across a migration. Restore the backup instead.

The backend exposes `GET /api/health` for your uptime checks.

## Backups and restore

`scripts/backup.sh [dir]` writes a Postgres custom-format dump and a tarball of the CV bucket volume into one directory. `scripts/restore.sh <db.dump> [cvs.tgz]` restores both.

:::caution[Bundled Postgres only]
The database part of both scripts runs inside the bundled `postgres` container. If `GANEK_DATABASE_URL` points at [your own database](/quickstart/#your-own-database), `backup.sh` skips the dump, still writes the CV bucket tarball from the bundled MinIO volume and exits with status 3; `restore.sh` stops before touching anything. Both print the commands below with your host, port, user, database and volume filled in. Back up your database with `pg_dump`:

```bash
pg_dump -h db.example.com -p 5432 -U ganek -Fc -f ganek-db-$(date -u +%Y%m%dT%H%M%SZ).dump ganek
```

To restore it and keep erased candidates erased, save the live tombstones first, restore the database and the CV bucket volume, let the stack migrate, merge the tombstones back and replay them:

```bash
pg_dump -h db.example.com -p 5432 -U ganek --data-only --inserts --on-conflict-do-nothing -t erasure_tombstones -f tombstones.sql ganek
docker compose stop backend worker frontend
pg_restore -h db.example.com -p 5432 -U ganek -d ganek --clean --if-exists --no-owner --exit-on-error ganek-db-<ts>.dump
docker compose stop minio
docker run --rm -v ganek-minio-data:/data -v "$PWD/ganek-cvs-<ts>.tgz:/backup.tgz:ro" alpine sh -c 'find /data -mindepth 1 -delete && tar xzf /backup.tgz -C /data'
docker compose up -d
psql -h db.example.com -p 5432 -U ganek -d ganek -v ON_ERROR_STOP=1 -f tombstones.sql
docker compose exec -T backend uv run python -m app.services.tombstones
```

`ganek-minio-data` is the bundled MinIO volume; the script prints the name your compose file uses. With your own S3 storage instead of the bundled MinIO, back the bucket up with your provider's tooling.
:::

The restore is erasure-aware: it keeps the live erasure tombstones, restores, runs the `migrate` service before the backend starts, merges the tombstones back and replays them, so candidates erased after the backup was taken stay erased. Two rules follow from the GDPR side:

- Keep the backup rotation window at or below your configured retention period.
- Never restore erased candidates by hand; completing the rotation completes the erasure.

The [GDPR guide](/compliance/self-hosting-gdpr-guide/) has the policy wording for your records.

## Email deliverability

Candidate emails (quiz invites, status updates, interview invites with their calendar file) only help when they land. The interviewer receives the same calendar file, so no calendar connection is needed on either side. For the sender domain in `GANEK_EMAIL_FROM`:

- Publish SPF for your relay or for Mailjet, sign with DKIM, and add a DMARC record.
- With `GANEK_EMAIL_PROVIDER=mailjet`, set `GANEK_EMAIL_WEBHOOK_SECRET` and point Mailjet's event webhook at `https://ganek:<secret>@your-host/api/v1/email/webhooks/mailjet`. Bounced and complained addresses go on a suppression list and are skipped from then on; the email trail on each application shows the state.
- Switching provider makes the provider a processor. Record it, see the GDPR guide.

## Scaling

The worker handles emails, reminders and the nightly retention purge. Run as many worker containers as you like: cron jobs are deduplicated across replicas. Interview booking takes a database advisory lock per interviewer, so concurrent candidates cannot double-book a slot. Postgres on the box is fine at launch scale; move it to a managed EU provider only when you want managed, not for performance.

## Logs

Every backend log line carries the request id, returned to the client as `X-Request-ID`. `GANEK_LOG_FORMAT=json` is for log shippers. Optional Sentry reporting is scrubbed before sending and off until you set a DSN; nothing leaves the box otherwise.
