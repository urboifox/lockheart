#!/usr/bin/env bash
# Lets thumb kiss (a WebSocket on /touch) through nginx. Run once on the server:
#   sudo bash ~/lockheart/deploy/allow-live.sh
# Only touches the Lockheart site file, keeps a copy, and puts it back if nginx doesn't accept the result.
set -euo pipefail
SITE="${1:-/etc/nginx/sites-available/lockheart}"
if grep -q 'location = /touch' "$SITE"; then
  echo "Already done, nothing to change."
  exit 0
fi
COPY="$(dirname "$SITE")/lockheart.before-live"
cp -p "$SITE" "$COPY"
awk '
  !done && /^[[:space:]]*location \/ \{/ {
    print "    # Thumb kiss: a connection that stays open."
    print "    location = /touch {"
    print "        proxy_pass http://127.0.0.1:3200;"
    print "        proxy_http_version 1.1;"
    print "        proxy_set_header Upgrade $http_upgrade;"
    print "        proxy_set_header Connection \"upgrade\";"
    print "        proxy_set_header Host $host;"
    print "        proxy_set_header X-Real-IP $remote_addr;"
    print "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;"
    print "        proxy_set_header X-Forwarded-Proto $scheme;"
    print "        proxy_read_timeout 60s;"
    print "    }"
    print ""
    done = 1
  }
  { print }
' "$COPY" > "$SITE"
if ! grep -q 'location = /touch' "$SITE" || ! nginx -t; then
  cp -p "$COPY" "$SITE"
  echo "nginx did not accept it. The old file is back, nothing changed."
  exit 1
fi
systemctl reload nginx
echo "Done. Thumb kiss is live."
