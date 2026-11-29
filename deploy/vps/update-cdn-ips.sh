#!/bin/bash
# Keeps nginx's list of ArvanCloud CDN addresses current (/etc/nginx/conf.d/cdn.conf). Only requests from these
# addresses may say who the visitor is (X-Real-IP) and how they came in (X-Forwarded-Proto); from anywhere else nginx
# ignores those headers. Installed as /usr/local/sbin/update-cdn-ips and run every Monday (/etc/cron.d/update-cdn-ips).
set -euo pipefail
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

URL=https://www.arvancloud.ir/en/ips.txt
OUT=/etc/nginx/conf.d/cdn.conf

list=$(curl -fsS -m 30 "$URL" | tr -d '\r' | grep -E '^[0-9a-fA-F:.]+(/[0-9]{1,3})?$' || true)
count=$(printf '%s\n' "$list" | grep -c . || true)
# A short list, or one with a huge range in it, is a broken download: keep the old list.
if [ "$count" -lt 5 ] || printf '%s\n' "$list" | grep -qE '/([0-9]|1[01])$'; then
  echo "update-cdn-ips: the list at $URL looks wrong ($count lines); keeping the current one" >&2
  exit 1
fi

new=$(mktemp)
old=$(mktemp)
trap 'rm -f "$new" "$old"' EXIT
{
  echo "# ArvanCloud's CDN addresses, from $URL."
  echo "# Written by /usr/local/sbin/update-cdn-ips every week: don't edit."
  echo
  echo "# Requests from the CDN: the visitor's own address is in X-Real-IP (the CDN sets it)."
  printf 'set_real_ip_from %s;\n' $list
  echo "real_ip_header X-Real-IP;"
  echo
  echo "# \$via_cdn is 1 when the request came from the CDN (\$realip_remote_addr is the address that connected)."
  echo "geo \$realip_remote_addr \$via_cdn {"
  echo "    default 0;"
  printf '    %s 1;\n' $list
  echo "}"
} > "$new"

[ -f "$OUT" ] && cmp -s "$new" "$OUT" && exit 0
[ -f "$OUT" ] && cp "$OUT" "$old"
install -m 0644 "$new" "$OUT"
if nginx -t -q; then
  systemctl reload nginx
  echo "update-cdn-ips: $count CDN address ranges"
else
  if [ -s "$old" ]; then install -m 0644 "$old" "$OUT"; else rm -f "$OUT"; fi
  echo "update-cdn-ips: nginx refused the new list; kept the old one" >&2
  exit 1
fi
