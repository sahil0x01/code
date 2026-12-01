#!/bin/sh
# Restores the newest backup into a throwaway database and counts its users and runs.
set -eu
cd "$(dirname "$0")/.."
file="$(ls -t "${BACKUP_DIR:-/root/backups}"/db-*.dump | head -1)"
dc="docker compose -f docker-compose.prod.yml --env-file .env.production"
run() { $dc exec -T postgres "$@"; }
trap 'run dropdb -U prefill --if-exists restore_check' EXIT
run dropdb -U prefill --if-exists restore_check
run createdb -U prefill restore_check
run pg_restore -U prefill -d restore_check --exit-on-error < "$file"
run psql -U prefill -d restore_check -At -c "select 'users ' || count(*) from \"user\"" -c "select 'runs ' || count(*) from run" -c "select 'credit entries ' || count(*) from credit_entry"
echo "restored $file"
