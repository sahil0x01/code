# Error tracking with Bugsink

Crashes in the web app and the worker are reported to [Bugsink](https://www.bugsink.com), a small
self-hosted error tracker that accepts the standard Sentry SDKs. It runs on the same server as the
app, in one container, and keeps its data in its own `bugsink` database on the same Postgres.
Nothing goes to a third party.

It is optional. Without a DSN the app sends nothing, and the browser does not even download the SDK.

## What is reported

- **Web app, server:** errors in pages, route handlers, server actions and the proxy
  (`onRequestError` in `apps/web/src/instrumentation.ts`).
- **Web app, browser:** uncaught errors and failed promises, and a crash of the root layout
  (`instrumentation-client.ts`, `app/global-error.tsx`). Errors that came from the server are
  dropped here, because the server already reported them.
- **Worker:** any error a job throws, tagged with the job's name (`apps/worker/src/errors.ts`). The
  job is still retried as before. A run the agent could not finish is not an error here: its reason
  is saved on the run and shown in the app.

## What a report holds, and what it does not

A report holds the error message, the stack trace with a few lines of our own code, the page address,
and the browser or Node version. It holds no cookies, headers, request or response bodies, query
strings, user details, breadcrumbs, local variables, database queries, or AI prompts and outputs
(`dataCollection` is turned off item by item, and `stripPersonalData` removes the rest). Before a
server or worker report is sent, every secret value in that process's environment (API keys, the
database password, the auth secret) is replaced with `[hidden]` (`@prefill/secrets/scrub`).
No tracing, sessions or replays are collected.

Reports older than 90 days are deleted every day, and Bugsink keeps at most the latest 10,000 per
project.

## Set it up on the server

1. Add a DNS record for the address you want, for example `errors.prefill.here`, pointing at the
   server (with Cloudflare: DNS only, like the app's record).
2. In `.env.production`:

   ```sh
   COMPOSE_PROFILES=db,errors
   ERRORS_ADDRESS=errors.prefill.here
   BUGSINK_SECRET_KEY=   # openssl rand -base64 50
   ```

3. Start it, and Caddy gets a certificate for the new address:

   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env.production up -d bugsink caddy
   ```

4. Create your login. It asks for the password, so it never sits in a file:

   ```sh
   docker compose -f docker-compose.prod.yml --env-file .env.production exec bugsink bugsink-manage createsuperuser
   ```

5. Sign in at `https://errors.prefill.here`, create a team, and two projects: `web` and `worker`.
   Each project shows its DSN.
6. Put the DSNs in place:
   - `.env.production`: `NEXT_PUBLIC_SENTRY_DSN=` the **web** DSN. It is built into the app, so
     rebuild the app (`up -d --build app`).
   - `.env.worker`: `SENTRY_DSN=` the **worker** DSN, then restart the worker.
7. Delete old reports every day, next to the backup:

   ```sh
   printf '47 3 * * * root /opt/prefill-code/ops/clean-errors.sh >> /var/log/prefill-errors.log 2>&1\n' > /etc/cron.d/prefill-errors
   ```

`ops/backup-db.sh` also backs up the `bugsink` database when it exists, as `errors-*.dump`.

Bugsink can send email when a new issue appears. That needs SMTP settings (`EMAIL_HOST` and the
others in Bugsink's documentation) added to the `bugsink` service.

## Notes

- Bugsink's documentation says PostgreSQL "probably" works but is less tested than MySQL. We
  checked version 2.7.1 on Postgres 18: it migrates, takes events from the web app and the worker,
  and shows them.
- The image version is pinned (`bugsink/bugsink:2.7.1`). Read the release notes before raising it.
- Usage pings to Bugsink's makers are off (`PHONEHOME=False`), and only the admin can add people.
- The web DSN is public by design: browsers must be able to send to it. Bugsink limits how many
  events it accepts, so it cannot be flooded.
