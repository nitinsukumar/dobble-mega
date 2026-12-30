#!/usr/bin/env bash
# Copies the code to the VPS and rebuilds the containers there.
#   VPS=root@<vps-ip> ./deploy/deploy.sh
set -euo pipefail
VPS="${VPS:?set VPS, e.g. root@<vps-ip>}"
DIR="${REMOTE_DIR:-/opt/games}"
cd "$(dirname "$0")/.."
rsync -az --delete \
  --exclude node_modules --exclude private --exclude dist --exclude dist-site --exclude data --exclude .git --exclude .superpowers --exclude test-results --exclude playwright-report --exclude server/cricket-data/raw --exclude server/cricket-data/work.db --include server/cricket-data/library.db --exclude '*.db*' --exclude .env \
  ./ "$VPS:$DIR/"
ssh "$VPS" "cd $DIR/deploy && docker compose up -d --build && docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile && docker compose ps"
