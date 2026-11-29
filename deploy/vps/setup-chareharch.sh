#!/bin/bash
# Runs on the server as root: Chareharch (Laravel) on PHP 8.5-FPM and MySQL.
set -euo pipefail
secret() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32; }
APP=/var/www/chareharch

install -d -m 0755 $APP
tar xzf /root/chareharch-release.tgz -C $APP

if [ ! -f $APP/.env ]; then
  DB_PASS=$(secret); ADMIN_PASS=$(secret)
  mysql <<SQL
CREATE DATABASE IF NOT EXISTS chareharch CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'chareharch'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON chareharch.* TO 'chareharch'@'localhost';
FLUSH PRIVILEGES;
SQL
  cat > $APP/.env <<ENV
APP_NAME=Chareharch
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_URL=https://chareharch.ir

APP_LOCALE=fa
APP_FALLBACK_LOCALE=en
APP_FAKER_LOCALE=en_US
APP_MAINTENANCE_DRIVER=file
BCRYPT_ROUNDS=12

# Daily log files, kept 14 days (storage/logs). Debug level keeps the emails the "log" mailer writes.
LOG_CHANNEL=stack
LOG_STACK=daily
LOG_DAILY_DAYS=14
LOG_DEPRECATIONS_CHANNEL=null
LOG_LEVEL=debug

DB_CONNECTION=mysql
DB_HOST=localhost
DB_SOCKET=/var/run/mysqld/mysqld.sock
DB_PORT=3306
DB_DATABASE=chareharch
DB_USERNAME=chareharch
DB_PASSWORD=${DB_PASS}

SESSION_DRIVER=database
SESSION_LIFETIME=120
SESSION_ENCRYPT=false
SESSION_PATH=/
SESSION_DOMAIN=null

BROADCAST_CONNECTION=log
FILESYSTEM_DISK=local
# Nothing is queued yet, so jobs run straight away (no worker needed).
QUEUE_CONNECTION=sync
CACHE_STORE=database

# No mail service yet: emails are written to the log. Put an SMTP account here to really send them.
MAIL_MAILER=log
MAIL_SCHEME=null
MAIL_HOST=127.0.0.1
MAIL_PORT=2525
MAIL_USERNAME=null
MAIL_PASSWORD=null
MAIL_FROM_ADDRESS="no-reply@chareharch.ir"
MAIL_FROM_NAME="\${APP_NAME}"

VITE_APP_NAME="\${APP_NAME}"

# The site admin, created on the first deploy (change the password in the site after signing in).
ADMIN_EMAIL=ppoussane@gmail.com
ADMIN_PASSWORD=${ADMIN_PASS}

# Contact page details (leave empty to hide a line)
CONTACT_EMAIL=
CONTACT_PHONE=
CONTACT_ADDRESS=
CONTACT_ADDRESS_FA=
CONTACT_INSTAGRAM=
ENV
  echo "chareharch: database, user and .env created"
fi

cd $APP
chown -R root:root $APP
chown root:www-data .env && chmod 640 .env
grep -q "^APP_KEY=base64:" .env || php artisan key:generate --force --no-interaction
php artisan migrate --force --no-interaction
php artisan db:seed --force --no-interaction
php artisan storage:link --force --no-interaction >/dev/null
chown -R www-data:www-data storage bootstrap/cache
sudo -u www-data php artisan optimize --no-interaction
php artisan about --only=environment,cache,drivers 2>/dev/null | head -30

# PHP limits: competition files up to 50 MB (Livewire's upload rule)
cat > /etc/php/8.5/fpm/conf.d/99-chareharch.ini <<INI
upload_max_filesize = 64M
post_max_size = 70M
memory_limit = 256M
max_execution_time = 60
expose_php = Off
INI
systemctl restart php8.5-fpm
echo "php-fpm: $(systemctl is-active php8.5-fpm)"
