# Deploying to a VPS

Everything runs on your server in Docker. Caddy gets and renews the HTTPS certificate. The database is
Postgres on the same server. The worker carries out runs: it starts Agent37 sandboxes and calls Venice for our models.

```
browser → Caddy (:443) → app (Next.js) ──┐
                                         ├─→ Postgres (data, and the job queue)
                         worker ─────────┘
                           └─→ Agent37 sandbox, Venice, GitHub
```

`docker-compose.prod.yml` runs four containers: `migrate` (applies database migrations, then exits),
`app`, `worker` and `caddy`. Only Caddy publishes ports (80 and 443).

The job queue is [Graphile Worker](https://worker.graphile.org): jobs are rows in Postgres (schema
`graphile_worker`, created by the worker when it starts). The app adds a job with one SQL call; the
worker picks it up at once. No other service is needed.

## What you need

- A VPS with Docker and the Compose plugin. 2 GB of memory runs the app; building the image on the
  server needs about 4 GB (or use the prebuilt images, step 4b).
- A DNS `A` (and `AAAA` if you have IPv6) record for `code.prefill.here` pointing at the server.
- Nothing extra for the database: it runs on the server (step 3). Plan an off-server copy of its backups.
- A Venice API key and an Agent37 API key, each with some balance.
- A GitHub OAuth app and a GitHub App, both pointed at `https://code.prefill.here`.

## 1. Prepare the server

As root, once:

```bash
apt update && apt upgrade -y && apt install -y unattended-upgrades ufw git
ufw default deny incoming && ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw enable
curl -fsSL https://get.docker.com | sh
adduser --disabled-password deploy && usermod -aG docker deploy
```

Then sign in only with an SSH key: in `/etc/ssh/sshd_config` set `PasswordAuthentication no` and
`PermitRootLogin prohibit-password`, and `systemctl reload ssh`. Docker's published ports bypass ufw,
which is why only Caddy publishes any.

## 2. Get the code

As `deploy`:

```bash
git clone https://github.com/sahil0x01/code.git prefill-code && cd prefill-code
cp .env.production.example .env.production && chmod 600 .env.production
```

## 3. Fill in `.env.production`

- `NEXT_PUBLIC_APP_URL=https://code.prefill.here`, `SITE_ADDRESS=code.prefill.here`
- Database: `COMPOSE_PROFILES=db`, a new `POSTGRES_PASSWORD` (`openssl rand -hex 24`) and
  `DATABASE_URL=postgres://prefill:<that password>@postgres:5432/prefill`. The password is set when
  the database is first created; changing it later needs `ALTER USER` as well.
- `BETTER_AUTH_SECRET` and `ENV_ENCRYPTION_KEY`: new values, `openssl rand -base64 32` each.
  `ENV_ENCRYPTION_KEY` must be the same value the worker gets, and must never change once there is data.
- The `GITHUB_*` values from your OAuth app and GitHub App.
- `ADMIN_GITHUB_IDS`: your numeric GitHub id, from `https://api.github.com/users/<your login>`.
  Admins sign in without an invite and see the Admin page.
- `R2_*` only if screen recordings are on.

## 4a. Build and start on the server

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

`--env-file` matters: Compose reads `NEXT_PUBLIC_APP_URL` and `SITE_ADDRESS` from it to build the image
and configure Caddy. Migrations run first on every start; the app waits for them.

## 4b. Or use the prebuilt images

`.github/workflows/publish.yml` builds both images on every push to `main` and pushes them to GHCR. Set
the repository variable `NEXT_PUBLIC_APP_URL` first, since it is built into the image. On the server,
add to `.env.production`:

```
APP_IMAGE=ghcr.io/sahil0x01/code-app:latest
MIGRATE_IMAGE=ghcr.io/sahil0x01/code-migrate:latest
```

then log in once (a GitHub token with `read:packages`, if the packages are private) and start:

```bash
echo "$TOKEN" | docker login ghcr.io -u sahil0x01 --password-stdin
docker compose -f docker-compose.prod.yml --env-file .env.production pull app migrate caddy
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-build
```

## 5. Check it

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production ps
curl -fsS https://code.prefill.here/api/health
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f app
```

## 6. The worker

Build the Agent37 templates once (see `agent37.md`), then fill in `.env.worker` from
`.env.worker.example` (`chmod 600`). It holds the model and sandbox keys, which only the worker sees.
Add `PARALLEL_API_KEY` to let the agent search the web (see `web-access.md`).
The worker starts with the rest of the stack in step 4.

Credits are the only limit on what a user spends on our models: runs share one balance and stop when it
is used up, which can leave it slightly below zero. Other settings, all optional:

| Setting | File | Default | What |
| --- | --- | --- | --- |
| `MAX_RUNNING_PER_USER` | `.env.worker` | 5 | runs one user has working at once |
| `WORKER_CONCURRENCY` | `.env.worker` | 10 | runs at once for everyone; keep it within your Agent37 sandbox limit |
| `AGENT37_INSTANCE_TYPE` | `.env.worker` | `vm` | `vm` can run Docker and costs 2.5 times `default`; rebuild the templates after the images change (see `agent37.md`) |
| `FREE_CREDITS_PER_MONTH` | `.env.production` | 50 | accounts without an invite that get free credits each month |
| `FREE_CREDITS_MIN_ACCOUNT_DAYS` | `.env.production` | 30 | how old such an account's GitHub account must be |

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f worker
```

It runs up to `WORKER_CONCURRENCY` runs at once (default 10) in one pool, and the upkeep in a second
pool so long runs never hold it up:

| Job | When | What |
| --- | --- | --- |
| `run-agent` | when a message is sent | starts the run; if it has to wait for room, it comes back in 10 s |
| `watch-merge` | when Merge is pressed | checks the merge every 30 s until it ends |
| `sweep-runs` | every minute | requeues runs whose worker died, re-adds lost jobs, charges finished runs |
| `merge-pulls` | every 5 minutes | a safety net for merges whose watcher was lost |
| `cleanup-recordings` | every 10 minutes | deletes leftover Agent37 sandboxes and expired recordings |
| `refresh-stats` | hourly | the public numbers |

A restart cuts running runs short; the sweep puts them back in the queue and they resume from their
last saved commit.

## 7. GitHub

- OAuth app callback: `https://code.prefill.here/api/auth/callback/github`
- GitHub App webhook: `https://code.prefill.here/api/webhooks/github`, with the same secret as
  `GITHUB_APP_WEBHOOK_SECRET`. Setup URL: `https://code.prefill.here/dashboard/projects`.

## Error tracking

Optional: crashes reported to our own Bugsink on this server. Setup in [error-tracking.md](error-tracking.md).

## Database and backups

Postgres runs in the `postgres` container, keeps its data in the `pgdata` volume and publishes no
port. **Never run `docker compose down -v`: it deletes the data.**

Back up every day and check that a backup restores:

```bash
printf '17 3 * * * root /opt/prefill-code/ops/backup-db.sh >> /var/log/prefill-backup.log 2>&1\n' > /etc/cron.d/prefill-backup
```

```bash
/opt/prefill-code/ops/backup-db.sh && /opt/prefill-code/ops/restore-check.sh
```

Backups go to `/root/backups` and are kept for 14 days. They are on the same disk as the database, so
also copy them somewhere else; from your own computer, for example:

```bash
rsync -a prefill-vps:/root/backups/ ~/prefill-backups/
```

To restore over the live database, stop the app and worker first:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production stop app worker
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  pg_restore -U prefill -d prefill --clean --if-exists --single-transaction < /root/backups/<file>.dump
docker compose -f docker-compose.prod.yml --env-file .env.production start app worker
```

## Updating

```bash
git pull && docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

(or `pull` and `up -d --no-build` with prebuilt images). This rebuilds the app and the worker together.
`docker image prune -f` now and then frees old images.

## After the first deploy

1. Sign in with your admin GitHub account and open Admin.
2. Invite people by GitHub username, or invite a waitlist email (it matches a GitHub account whose
   verified email it is). Everyone gets 200 free credits once per GitHub account.
3. Give credits from the Users list. Revoking an invite signs that person out.
4. Run one real task end to end and go through the checks in `agent37.md`.
5. Set a spending limit in the Venice and Agent37 dashboards as a last guard.

## Hardening already in place

- Only Caddy publishes ports; HTTP redirects to HTTPS; certificates renew on their own.
- The app, worker and migrate containers run as a non-root user with no Linux capabilities and
  `no-new-privileges`. The worker has its own env file, so the app never holds the model and sandbox keys.
- Logs rotate at 10 MB, five files per container, so they cannot fill the disk.
- Every response carries a CSP that forbids framing, HSTS, `nosniff`, a strict referrer policy and a
  permissions policy.
- Caddy replaces any `X-Forwarded-For` a client sends, so sign-in rate limits see the real IP.
