# Moving a server to the prefill names (one time)

On 2026-12-01 every internal name changed to prefill. A server set up before that still runs with the
old names in three places that the code cannot change by itself:

- the Docker Compose project, which is part of every volume name (the database lives in a volume),
- the Postgres role and database,
- the sandbox templates on Agent37.

Do these steps once, in order, when you deploy the first version with the new names. The database is
copied, never moved, so the old volume stays as a fallback until you delete it at the end.

Below, `OLD` is the old Compose project name and `NEW` is `prefill-code-prod`:

```sh
OLD=$(docker volume ls --format '{{.Name}}' | sed -n 's/_pgdata$//p' | grep -v '^prefill-code-prod$')
NEW=prefill-code-prod
echo "$OLD"   # check it is the old project name before going on
dc="docker compose -f docker-compose.prod.yml --env-file .env.production"
```

## 1. Before you start

- Make sure no run is working (the Admin page, or `select count(*) from run where status = 'running'`).
- Take a backup: `ops/backup-db.sh`.
- Build the sandbox templates under their new names, from your computer:
  `AGENT37_API_KEY=... pnpm --filter @prefill/sandbox agent37:templates`. Put the two names it prints
  in `.env.worker` (`AGENT37_TEMPLATE`, `AGENT37_BROWSER_TEMPLATE`).

## 2. Stop the old stack

```sh
docker compose -p "$OLD" -f docker-compose.prod.yml --env-file .env.production down
```

## 3. Copy the volumes to the new project name

```sh
for v in pgdata caddy_data caddy_config; do
  docker volume create "${NEW}_$v"
  docker run --rm -v "${OLD}_$v:/from:ro" -v "${NEW}_$v:/to" alpine sh -c 'cp -a /from/. /to/'
done
```

## 4. Rename the database role and databases

The role cannot rename itself, so a temporary superuser does it and is then removed. The role keeps its
password and owns everything it owned before.

```sh
$dc up -d postgres
q() { $dc exec -T postgres psql -v ON_ERROR_STOP=1 -U "$1" -d "$2" -tAc "$3"; }
q OLDROLE postgres "create role rename_tmp with login superuser"
q rename_tmp postgres "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname <> 'postgres' and pid <> pg_backend_pid()"
q rename_tmp postgres "alter role OLDROLE rename to prefill"
q rename_tmp postgres "alter database OLDDB rename to prefill"
# Only if error tracking is on: its database keeps the name bugsink.
q prefill postgres "drop role rename_tmp"
q prefill prefill "select current_user, current_database(), (select count(*) from \"user\")"
```

`OLDROLE` and `OLDDB` are the role and database from the old `DATABASE_URL` (both were the same name).
Check the last line shows `prefill|prefill` and your user count.

If the password does not work after the rename (only with old MD5 passwords), set it again without
typing it on the command line:

```sh
$dc exec -T postgres psql -U prefill -d postgres -c "\password prefill"
```

## 5. Point the app at the new names

In `.env.production` and `.env.worker`, change the user and database in `DATABASE_URL` to `prefill`
(the password stays):

```sh
sed -i -E 's#postgres://[^:]+:([^@]*)@postgres:5432/[^?]*#postgres://prefill:\1@postgres:5432/prefill#' .env.production .env.worker
```

## 6. Start the new version

```sh
$dc up -d --build
$dc ps
```

Sign in, open a chat, and start a small run to check the sandbox templates.

## 7. Clean up, a week later

When everything has worked for a while, remove the old volumes:

```sh
docker volume rm "${OLD}_pgdata" "${OLD}_caddy_data" "${OLD}_caddy_config"
```

## What changes for existing data

- Chats keep the branch they already have. New chats get `prefill/chat-…` branches.
- Pull requests opened before the change have their proof section marked with the old name. If one of
  those chats records proof again, the pull request gets a second proof section; the newest is the
  one to read.
- Sandboxes still running with the old label when the worker restarts are not found by the stale
  sandbox sweep, which is why step 1 waits for runs to finish.

## Outside this repository

- The GitHub App's name and slug (shown on pull requests as the author) are set in the app's settings
  on GitHub. Rename it there, then update `GITHUB_APP_SLUG` in `.env.production`.
