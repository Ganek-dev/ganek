Ganek reads its settings from environment variables, in the compose stack via the `.env` file next to `docker-compose.yml` (`cp .env.example .env`). This page is generated from `.env.example`, so it lists the same variables with the same defaults. Optional variables are commented out in the example; "unset" means the feature stays off until you set one.

## Core

For an external Postgres server see [Your own database](/quickstart/#your-own-database).

## Email

Interview invites travel as a calendar file in the booking, reschedule and cancellation emails. SMTP sends it as a proper calendar part, so Outlook, Gmail and Apple Calendar update the event in place on a reschedule or cancel. Mailjet carries it as a plain attachment: recipients add it to their calendar, and a later change arrives as a new file.

For SPF, DKIM and DMARC see [Email deliverability](/self-hosting/#email-deliverability).

## Job page views

The [GDPR guide](/compliance/self-hosting-gdpr-guide/) explains how page views are counted without cookies or identifiers.

## Demo workspace

How the public demo is built: [Demo data](/self-hosting/#demo-data).

## Production hardening checklist

The production checklist lives on one page: [Self-hosting, Production checklist](/self-hosting/#production-checklist). The end of `.env.example` keeps a short copy for anyone reading the file.

## Operator plane (hosted instances)

- **Export** returns one tenant as JSON: users, jobs and one DSAR-shaped bundle per candidate, CV links presigned.
- **Delete** takes `DELETE /api/v1/ops/tenants/{id}` with `{"confirm_slug": "<slug>"}`. The tenant must be suspended first and cannot be the operator's own workspace.
- **Delete is final across restores.** CVs and the logo are removed first, and blind erasure tombstones make `scripts/restore.sh` delete the tenant again after restoring an older backup.
- **The tenant sees suspensions and exports** in its activity feed, without the operator's name.
