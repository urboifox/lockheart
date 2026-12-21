#!/usr/bin/env bash
# Every night (cron on the server): the database for the last 7 days (one file per weekday, each replaced a week later)
# and one copy of the images, replaced every night. Nothing is replaced before the new one has been checked.
# What someone deletes is out of every backup within a week.
#
# A copy goes to Cloudflare R2 when the keys in ~/lockheart-backups/r2.env are set. (Not in .env: the app doesn't need
# them.) It's locked with backup-cert.crt, which can't open anything. The key that can is not on this server:
#   openssl cms -decrypt -binary -inform DER -in Mon-database.dump.enc -inkey private-key.pem -out database.dump
#   openssl cms -decrypt -binary -inform DER -in files.tar.gz.enc -inkey private-key.pem -out files.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
home="${BACKUP_DIR:-$HOME/lockheart-backups}"
day="$(LC_ALL=C date -u +%a)"
new="$home/new"
sent="$home/sent"
mkdir -p "$home"
exec 9>"$home/.lock"
flock -n 9 || { echo "another backup is running"; exit 1; }
trap 'rm -rf "$new" "$sent"' EXIT
say() { echo "$(date -u +%FT%TZ) $*"; }

rm -rf "$new" "$sent"
mkdir "$new"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$new/database.dump" < /dev/null
docker compose exec -T server tar -C /data/images -czf - . > "$new/files.tar.gz" < /dev/null

# Every table can be read back, and every file comes out whole.
docker compose exec -T db pg_restore -f /dev/null < "$new/database.dump"
docker compose exec -T db pg_restore -l < "$new/database.dump" | grep 'TABLE DATA public messages' > /dev/null
tar -tzf "$new/files.tar.gz" > /dev/null

mv "$new/database.dump" "$home/$day-database.dump"
mv "$new/files.tar.gz" "$home/files.tar.gz"
say "ok $day: database $(du -h "$home/$day-database.dump" | cut -f1), images $(du -h "$home/files.tar.gz" | cut -f1)"

# --- copy to R2 ---
keys="$home/r2.env"
setting() { sed -n "s/^$1=//p" "$keys" 2>/dev/null | tail -n 1 | tr -d "\r\"'" | sed 's/[[:space:]]*$//'; }
endpoint="$(setting R2_ENDPOINT || true)" bucket="$(setting R2_BUCKET || true)"
key_id="$(setting R2_ACCESS_KEY_ID || true)" secret="$(setting R2_SECRET_ACCESS_KEY || true)"
if [ -z "$endpoint" ] || [ -z "$bucket" ] || [ -z "$key_id" ] || [ -z "$secret" ]; then
  say "not copied to R2: the keys in $keys are not all set"
  exit 0
fi
# Cloudflare shows the endpoint with or without the bucket on the end.
endpoint="${endpoint%/}"; endpoint="${endpoint%/"$bucket"}"

# The keys go in on stdin so they never show up in the process list.
r2() {
  printf 'user = "%s:%s"\n' "$key_id" "$secret" |
    curl -K - -sS --fail --retry 3 --max-time 1800 --aws-sigv4 "aws:amz:auto:s3" "$@"
}

mkdir "$sent"
for file in "$day-database.dump" files.tar.gz; do
  url="$endpoint/$bucket/$file.enc"
  openssl cms -encrypt -binary -stream -aes-256-gcm -outform DER -in "$home/$file" -out "$sent/up" scripts/backup-cert.crt
  r2 -o /dev/null -T "$sent/up" "$url" || { say "FAILED to copy $file to R2"; exit 1; }
  # It only counts when the same bytes come back.
  r2 -o "$sent/back" "$url" && cmp -s "$sent/up" "$sent/back" || { say "FAILED: $file in R2 does not match"; exit 1; }
done
say "copied to R2: $day"
