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
$dc exec -T postgres pg_dump -U prefill -d prefill -Fc > "$file.part"
# A backup that cannot be listed is not a backup.
$dc exec -T postgres pg_restore --list < "$file.part" > /dev/null
mv "$file.part" "$file"
echo "$(date -u +%FT%TZ) saved $file ($(wc -c < "$file") bytes)"

# Error tracking keeps its own database on the same server, when it is turned on (docs/error-tracking.md).
if $dc exec -T postgres psql -U prefill -d prefill -tAc "select 1 from pg_database where datname = 'bugsink'" | grep -q 1; then
	errors="$dir/errors-$(date -u +%Y%m%d-%H%M%S).dump"
	trap 'rm -f "$file.part" "$errors.part"' EXIT
	$dc exec -T postgres pg_dump -U prefill -d bugsink -Fc > "$errors.part"
	$dc exec -T postgres pg_restore --list < "$errors.part" > /dev/null
	mv "$errors.part" "$errors"
	echo "$(date -u +%FT%TZ) saved $errors ($(wc -c < "$errors") bytes)"
fi

find "$dir" \( -name 'db-*.dump' -o -name 'errors-*.dump' \) -mtime +"$keep" -delete
