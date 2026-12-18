#!/usr/bin/env bash
# Backs up the Postgres database and the images volume into ./backups/<timestamp>/.
# Run from the repo root on the machine running docker compose. Safe while the app is running.
set -euo pipefail
cd "$(dirname "$0")/.."
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="backups/$STAMP"
mkdir -p "$OUT"

echo "Dumping database..."
docker compose exec -T db pg_dump -U lockheart -d lockheart --format=custom > "$OUT/lockheart.dump"

echo "Archiving images volume..."
docker run --rm \
  -v lockheart_images:/data/images:ro \
  -v "$PWD/$OUT":/backup \
  alpine tar czf /backup/images.tar.gz -C /data images

ls -lh "$OUT"
echo "Backup written to $OUT"
