#!/bin/sh
# Daily database backup on the server. Keeps 14 days in /root/backups. See docs/deploy-vps.md.
set -eu
cd "$(dirname "$0")/.."
umask 077
dir="${BACKUP_DIR:-/root/backups}"
keep="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$dir"
file="$dir/db-$(date -u +%Y%m%d-%H%M%S).dump"
dc="docker compose -f docker-compose.prod.yml --env-file .env.production"
trap 'rm -f "$file.part"' EXIT
$dc exec -T postgres pg_dump -U nullfuse -d nullfuse -Fc > "$file.part"
# A backup that cannot be listed is not a backup.
$dc exec -T postgres pg_restore --list < "$file.part" > /dev/null
mv "$file.part" "$file"
find "$dir" -name 'db-*.dump' -mtime +"$keep" -delete
echo "$(date -u +%FT%TZ) saved $file ($(wc -c < "$file") bytes)"
