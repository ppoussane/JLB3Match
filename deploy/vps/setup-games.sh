#!/bin/bash
# Runs on the server as root: MySQL databases and users, then the games server as a systemd service.
set -euo pipefail
secret() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32; }

# ---- MySQL: local connections only, two databases with their own users
grep -q "^bind-address\s*=\s*127.0.0.1" /etc/mysql/mysql.conf.d/mysqld.cnf && echo "mysql: listens on 127.0.0.1 only"

install -d -m 0755 /srv/games
if [ ! -f /srv/games/.env ]; then
  GAMES_DB_PASS=$(secret); GAMES_ADMIN_PASS=$(secret)
  mysql <<SQL
CREATE DATABASE IF NOT EXISTS games CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'games'@'localhost' IDENTIFIED BY '${GAMES_DB_PASS}';
CREATE USER IF NOT EXISTS 'games'@'127.0.0.1' IDENTIFIED BY '${GAMES_DB_PASS}';
GRANT ALL PRIVILEGES ON games.* TO 'games'@'localhost';
GRANT ALL PRIVILEGES ON games.* TO 'games'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
  cat > /srv/games/.env <<ENV
# Games server: Tarkib at /tarkib/, Jaddeh at /jaddeh/, admin panel at /admin/, behind nginx on https://charehco.ir.
# The admin login is created on the first start only; change its password in the admin panel (Admins).
PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=games
DB_USER=games
DB_PASSWORD=${GAMES_DB_PASS}
ADMIN_USERNAME=ppoussane@gmail.com
ADMIN_PASSWORD=${GAMES_ADMIN_PASS}
TRUST_PROXY=1
UPLOAD_DIR=/srv/games/uploads
NODE_ENV=production
ENV
  echo "games: database, user and .env created"
fi

# ---- the games server
id games >/dev/null 2>&1 || useradd --system --home-dir /srv/games --shell /usr/sbin/nologin games
tar xzf /root/games-release.tgz -C /srv/games
install -d -o games -g games -m 0755 /srv/games/uploads
chown root:games /srv/games/.env && chmod 640 /srv/games/.env
cd /srv/games
npm ci --omit=dev --workspace=server --include-workspace-root=false --ignore-scripts --no-audit --no-fund --loglevel=error

cat > /etc/systemd/system/games.service <<UNIT
[Unit]
Description=Games server (Tarkib, Jaddeh, admin panel)
After=network.target mysql.service
Wants=mysql.service

[Service]
User=games
Group=games
WorkingDirectory=/srv/games/server
EnvironmentFile=/srv/games/.env
ExecStart=/usr/bin/node --enable-source-maps dist/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/srv/games/uploads

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now games.service >/dev/null 2>&1
systemctl restart games.service
for i in $(seq 1 30); do curl -sf http://127.0.0.1:3000/api/health >/dev/null && break; sleep 1; done
echo "health: $(curl -s http://127.0.0.1:3000/api/health)"
journalctl -u games -n 20 --no-pager -o cat
