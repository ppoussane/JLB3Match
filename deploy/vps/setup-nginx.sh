#!/bin/bash
# nginx for both sites, with HTTPS: chareharch.ir (Laravel; www redirects to it) and games.chareharch.ir (Node.js:
# Matchday, Road Atlas, the admin panel). Run as root on the server after setup-games.sh and setup-chareharch.sh,
# once the names point here, and after copying update-cdn-ips.sh to /usr/local/sbin/update-cdn-ips (see README.md).
# Running it again is safe: it keeps the certificates.
#
# The names go through ArvanCloud's CDN. nginx takes the visitor's address and protocol from the CDN's headers, but
# only on requests from the CDN's own addresses (update-cdn-ips). Through the CDN, port 80 serves the sites as asked,
# so the CDN decides about HTTPS (its "redirect to HTTPS" setting). Visitors who reach this server directly go to HTTPS.
set -euo pipefail
[ -x /usr/local/sbin/update-cdn-ips ] || { echo "Copy update-cdn-ips.sh to /usr/local/sbin/update-cdn-ips first." >&2; exit 1; }
install -d -m 0755 /var/www/letsencrypt

echo "== CDN addresses"
/usr/local/sbin/update-cdn-ips || [ -f /etc/nginx/conf.d/cdn.conf ]

# If nginx refuses the new settings, the old ones come back (and keep running meanwhile).
backup=/root/nginx-before-setup
rm -rf "$backup"
cp -a /etc/nginx "$backup"
restore() {
  rm -rf /etc/nginx && cp -a "$backup" /etc/nginx
  echo "$1: the previous nginx settings are back (copy in $backup)" >&2
  exit 1
}
apply() {
  nginx -t -q || restore "nginx refused the new settings"
  systemctl reload nginx
}
cat > /etc/cron.d/update-cdn-ips <<'EOF'
# ArvanCloud's address list for nginx, every Monday (see /usr/local/sbin/update-cdn-ips).
17 4 * * 1 root /usr/local/sbin/update-cdn-ips 2>&1 | logger -t update-cdn-ips
EOF

cat > /etc/nginx/conf.d/gzip.conf <<'EOF'
gzip_vary on;
gzip_proxied any;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_types text/plain text/css text/xml application/javascript application/json application/xml image/svg+xml font/ttf;
EOF

cat > /etc/nginx/conf.d/tls.conf <<'EOF'
# HTTPS settings for every site (nginx.conf allows TLS 1.2 and 1.3 only).
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
ssl_session_cache shared:TLS:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
EOF

cat > /etc/nginx/conf.d/visitor.conf <<'EOF'
# The protocol the visitor used. The CDN may reach this server over plain HTTP for a visitor on HTTPS, and says so
# in X-Forwarded-Proto, which is believed only from the CDN ($via_cdn comes from cdn.conf).
map "$via_cdn:$http_x_forwarded_proto" $visitor_scheme {
    "~*^1:https$"  https;
    "~*^1:http$"   http;
    default        $scheme;
}
map $visitor_scheme $visitor_https {
    https    on;
    default  "";
}
EOF

cat > /etc/nginx/snippets/acme.conf <<'EOF'
# Let's Encrypt's check that the names are ours (certbot --webroot).
location ^~ /.well-known/acme-challenge/ {
    root /var/www/letsencrypt;
    default_type text/plain;
}
EOF

# nginx's fastcgi_params, but with the visitor's protocol instead of this connection's: Laravel builds its links
# from HTTPS, and through the CDN the two can differ.
sed -e 's/^\(fastcgi_param\s\+HTTPS\s\+\).*/\1$visitor_https if_not_empty;/' \
    -e 's/^\(fastcgi_param\s\+REQUEST_SCHEME\s\+\).*/\1$visitor_scheme;/' \
    /etc/nginx/fastcgi_params > /etc/nginx/snippets/fastcgi-visitor.conf
[ "$(grep -c -E '\$visitor_(https|scheme)' /etc/nginx/snippets/fastcgi-visitor.conf)" = 2 ] \
  || restore "/etc/nginx/fastcgi_params has changed: check snippets/fastcgi-visitor.conf"

cat > /etc/nginx/snippets/chareharch-app.conf <<'EOF'
# Chareharch (Laravel), see https://laravel.com/docs/deployment#nginx
root /var/www/chareharch/public;
index index.php;
charset utf-8;
client_max_body_size 70m;

add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;

location / {
    try_files $uri $uri/ /index.php?$query_string;
}
location ^~ /build/ {
    expires 1y;
    add_header Cache-Control "public, immutable";
    try_files $uri =404;
}
location = /favicon.ico { access_log off; log_not_found off; }
location = /robots.txt  { access_log off; log_not_found off; }
error_page 404 /index.php;

location ~ ^/index\.php(/|$) {
    fastcgi_pass unix:/run/php/php8.5-fpm.sock;
    fastcgi_split_path_info ^(.+\.php)(/.*)$;
    include snippets/fastcgi-visitor.conf;
    fastcgi_param SCRIPT_FILENAME $realpath_root$fastcgi_script_name;
    fastcgi_param DOCUMENT_ROOT $realpath_root;
    fastcgi_hide_header X-Powered-By;
    fastcgi_read_timeout 120s;
}
location ~ \.php$ { return 404; }
location ~ /\.(?!well-known).* { deny all; }
EOF

cat > /etc/nginx/snippets/games-app.conf <<'EOF'
# The games server (Node.js on 127.0.0.1:3000): Matchday, Road Atlas, admin panel, API.
# It trusts one proxy (TRUST_PROXY=1 in /srv/games/.env): this one, which passes on the visitor's own address.
client_max_body_size 20m;
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $visitor_scheme;
    proxy_read_timeout 60s;
}
EOF

http_sites() {
  cat <<'EOF'
# Written by setup-nginx.sh (Games repository, deploy/vps).

# Unknown names, or the bare IP address: close the connection.
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    include snippets/acme.conf;
    location / { return 444; }
}

# Port 80. Through the CDN: served as asked (the CDN decides about HTTPS). Straight to this server: HTTPS.
server {
    listen 80;
    listen [::]:80;
    server_name chareharch.ir;
    include snippets/acme.conf;
    if ($via_cdn = 0) { return 301 https://chareharch.ir$request_uri; }
    include snippets/chareharch-app.conf;
}

server {
    listen 80;
    listen [::]:80;
    server_name www.chareharch.ir;
    include snippets/acme.conf;
    if ($via_cdn = 0) { return 301 https://chareharch.ir$request_uri; }
    location / { return 301 $visitor_scheme://chareharch.ir$request_uri; }
}

server {
    listen 80;
    listen [::]:80;
    server_name games.chareharch.ir;
    include snippets/acme.conf;
    if ($via_cdn = 0) { return 301 https://games.chareharch.ir$request_uri; }
    include snippets/games-app.conf;
}
EOF
}

https_sites() {
  cat <<'EOF'

# Port 443. A connection that names no site (the CDN might not) gets the main site's certificate; unknown names
# are closed.
server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    http2 on;
    server_name _;
    ssl_certificate     /etc/letsencrypt/live/chareharch.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chareharch.ir/privkey.pem;
    location / { return 444; }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name chareharch.ir;
    ssl_certificate     /etc/letsencrypt/live/chareharch.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chareharch.ir/privkey.pem;
    include snippets/acme.conf;
    include snippets/chareharch-app.conf;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name www.chareharch.ir;
    ssl_certificate     /etc/letsencrypt/live/chareharch.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chareharch.ir/privkey.pem;
    include snippets/acme.conf;
    location / { return 301 $visitor_scheme://chareharch.ir$request_uri; }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name games.chareharch.ir;
    ssl_certificate     /etc/letsencrypt/live/games.chareharch.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/games.chareharch.ir/privkey.pem;
    include snippets/acme.conf;
    include snippets/games-app.conf;
}
EOF
}

have_certs() {
  [ -s /etc/letsencrypt/live/chareharch.ir/fullchain.pem ] && [ -s /etc/letsencrypt/live/games.chareharch.ir/fullchain.pem ]
}

rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/sites.conf /etc/nginx/sites-enabled/sites.conf
sed -i 's/^\s*#\s*server_tokens off;/\tserver_tokens off;/' /etc/nginx/nginx.conf

if ! have_certs; then
  echo "== port 80 only, until the certificates exist"
  # Without certificates there is no HTTPS to send anyone to yet.
  http_sites | sed '/if (\$via_cdn = 0)/d' > /etc/nginx/sites-available/sites.conf
  apply
fi

echo "== certificates (Let's Encrypt, no email address)"
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/reload-nginx <<'EOF'
#!/bin/sh
# A renewed certificate takes effect when nginx reloads (certbot.timer renews them).
systemctl reload nginx
EOF
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/reload-nginx
cert() { # cert NAME DOMAIN...
  local name=$1 args=()
  shift
  for d in "$@"; do args+=(-d "$d"); done
  certbot certonly --webroot -w /var/www/letsencrypt --cert-name "$name" "${args[@]}" \
    --agree-tos --register-unsafely-without-email --non-interactive --keep-until-expiring --expand
}
cert chareharch.ir chareharch.ir www.chareharch.ir
cert games.chareharch.ir games.chareharch.ir

echo "== both ports"
{ http_sites; https_sites; } > /etc/nginx/sites-available/sites.conf
apply

echo "== checks (on this server, straight in, not through the CDN)"
for h in chareharch.ir www.chareharch.ir games.chareharch.ir; do
  printf "%-20s http  " "$h"; curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -H "Host: $h" http://127.0.0.1/
  printf "%-20s https " "$h"; curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" --resolve "$h:443:127.0.0.1" "https://$h/"
done
for p in /race/ /admin/ /api/health; do
  printf "%-26s " "games.chareharch.ir$p"; curl -s -o /dev/null -w "%{http_code}\n" --resolve "games.chareharch.ir:443:127.0.0.1" "https://games.chareharch.ir$p"
done
printf "%-26s " "unknown name, https"; curl -sk -o /dev/null -w "%{http_code}\n" --resolve "example.com:443:127.0.0.1" https://example.com/ || echo "closed"
certbot certificates 2>/dev/null | grep -E "Certificate Name|Domains|Expiry"
