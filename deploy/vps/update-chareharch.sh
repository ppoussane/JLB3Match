#!/bin/bash
# Puts a new version of Chareharch on the VPS: the last commit in ~/Charehco (commit your changes first).
# Run from anywhere:  bash deploy/vps/update-chareharch.sh
# It builds the page assets, installs the PHP libraries here (the server can't reach Packagist), copies the
# code over (keeping the server's .env and uploaded files), runs new migrations and refreshes the caches.
set -euo pipefail
HOST=${HOST:-root@62.3.42.238}
SSH_PORT=${SSH_PORT:-3031}
SRC=${SRC:-$HOME/Charehco}
export PATH="$HOME/.config/herd-lite/bin:$PATH" PHP_INI_SCAN_DIR="$HOME/.config/herd-lite/bin"

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
(cd "$SRC" && npm run build && git archive --format=tar HEAD | tar xf - -C "$STAGE" && cp -r public/build "$STAGE/public/build")
(cd "$STAGE" && composer install --no-dev --optimize-autoloader --no-interaction --no-progress && rm -rf tests .github phpunit.xml database/database.sqlite)

ssh -p "$SSH_PORT" "$HOST" '/usr/local/sbin/backup-sites && cd /var/www/chareharch && php artisan down --retry=15 || true'
rsync -rlptz --delete --chmod=D755,F644 --exclude /.env --exclude /storage/ --exclude /bootstrap/cache/ --exclude /public/storage \
  -e "ssh -p $SSH_PORT" "$STAGE/" "$HOST:/var/www/chareharch/"
ssh -p "$SSH_PORT" "$HOST" 'set -e
cd /var/www/chareharch
chown -R root:root . && chown root:www-data .env && chown -R www-data:www-data storage bootstrap/cache
php artisan migrate --force --no-interaction
sudo -u www-data php artisan optimize --no-interaction
systemctl reload php8.5-fpm
php artisan up'
