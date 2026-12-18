#!/usr/bin/env bash
# Restores a backup made by backup.sh:  deploy/restore.sh backups/<timestamp>
# WARNING: replaces the current database contents and images.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=${1:?usage: deploy/restore.sh backups/<timestamp>}

docker compose stop server
docker compose exec -T db pg_restore -U lockheart -d lockheart --clean --if-exists < "$DIR/lockheart.dump"
docker run --rm -v lockheart_images:/data/images -v "$PWD/$DIR":/backup alpine \
  sh -c 'rm -rf /data/images/* && tar xzf /backup/images.tar.gz -C /data'
docker compose start server
echo "Restored from $DIR"
