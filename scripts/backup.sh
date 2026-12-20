#!/usr/bin/env bash
# The one backup: database and images. Takes the place of the last one only after it has been checked.
# Cron on the server runs it once a week: scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
home="$HOME/lockheart-backups"
new="$home/new"
mkdir -p "$home"
rm -rf "$new"
mkdir "$new"

docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$new/database.dump"
docker compose exec -T server tar -C /data/images -czf - . > "$new/files.tar.gz"

# Every table can be read back, and every file comes out whole.
docker compose exec -T db pg_restore -f /dev/null < "$new/database.dump"
docker compose exec -T db pg_restore -l < "$new/database.dump" | grep -q 'TABLE DATA public messages'
tar -tzf "$new/files.tar.gz" > /dev/null
(cd "$new" && sha256sum database.dump files.tar.gz > SHA256SUMS)

rm -rf "$home/latest"
mv "$new" "$home/latest"
echo "$(date -u +%FT%TZ) ok $(du -sh "$home/latest" | cut -f1)"
