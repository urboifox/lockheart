#!/usr/bin/env bash
# Renders the Play Store screenshots into store/screenshots (needs Chrome).
cd "$(dirname "$0")"
for p in 1:home 2:draw 3:drawings; do
  google-chrome --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --virtual-time-budget=3000 \
    --user-data-dir="$(mktemp -d)" --window-size=1080,2160 --screenshot="$PWD/../screenshots/${p/:/-}.png" "file://$PWD/screenshots.html?n=${p%%:*}" 2>/dev/null
done
