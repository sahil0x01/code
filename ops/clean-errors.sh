#!/bin/sh
# Daily: deletes error reports older than 90 days from Bugsink. See docs/error-tracking.md.
set -eu
cd "$(dirname "$0")/.."
days="${ERRORS_KEEP_DAYS:-90}"
dc="docker compose -f docker-compose.prod.yml --env-file .env.production"
$dc exec -T bugsink bugsink-manage delete_old_events --days "$days"
echo "$(date -u +%FT%TZ) removed error reports older than $days days"
