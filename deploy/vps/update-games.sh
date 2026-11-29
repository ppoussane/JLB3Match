#!/bin/bash
# Puts a new version of the games (Matchday, Road Atlas, admin panel, server) on the VPS.
# Run from anywhere:  bash deploy/vps/update-games.sh
# It builds, copies the build over (keeping the server's .env and uploads), backs up the database,
# installs the server's packages and restarts it. New database migrations run when it starts.
set -euo pipefail
HOST=${HOST:-root@62.3.42.238}
SSH_PORT=${SSH_PORT:-3031}
cd "$(dirname "$0")/../.."

npm run build
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
# Every workspace's package.json is needed for npm ci (add new workspaces here, as in the Dockerfile).
tar cf - package.json package-lock.json games/match3/package.json games/race/package.json server/package.json admin/package.json \
  server/dist/index.js server/dist/index.js.map server/migrations games/match3/dist games/race/dist admin/dist | tar xf - -C "$STAGE"

ssh -p "$SSH_PORT" "$HOST" /usr/local/sbin/backup-sites
rsync -rlptz --delete --chmod=D755,F644 --exclude /.env --exclude /uploads/ --exclude /node_modules/ -e "ssh -p $SSH_PORT" "$STAGE/" "$HOST:/srv/games/"
ssh -p "$SSH_PORT" "$HOST" 'set -e
cd /srv/games
chown root:root /srv/games
npm ci --omit=dev --workspace=server --include-workspace-root=false --ignore-scripts --no-audit --no-fund --loglevel=error
systemctl restart games
for i in $(seq 1 60); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && break; sleep 1; done
echo "games server: $(curl -s http://127.0.0.1:3000/api/health)"
journalctl -u games -n 5 --no-pager -o cat'
