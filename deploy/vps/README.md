# The live server: chareharch.ir

One Ubuntu 26.04 VPS (IranServer, in Iran) runs everything directly, without Docker, behind nginx. The domain's DNS is at ArvanCloud, and its CDN sits in front of all three names.

| Site | Address | On the server |
|---|---|---|
| Chareharch (Laravel 13) | https://chareharch.ir (www redirects) | `/var/www/chareharch`, PHP 8.5-FPM |
| Matchday | https://games.chareharch.ir | `/srv/games`, Node.js 24, service `games` |
| Road Atlas | https://games.chareharch.ir/race/ | same server as Matchday |
| Games admin panel | https://games.chareharch.ir/admin/ | same; the only admin is ppoussane@gmail.com |

Both sites use MySQL 8.4 on the same machine (databases `chareharch` and `games`, local connections only).

## Connecting

```bash
ssh -p 3031 root@62.3.42.238
```

SSH takes keys only (this computer's and the Windows laptop's). The provider's web console still accepts the root password.

## Putting a new version up

```bash
bash deploy/vps/update-games.sh          # Matchday, Road Atlas, admin panel and server, from this repository
bash deploy/vps/update-chareharch.sh     # the last commit in ~/Charehco (commit first)
```

Both take a backup first, keep the server's settings and uploaded files, and run new database migrations.

## Settings and passwords

| | Settings file | After changing it |
|---|---|---|
| Games | `/srv/games/.env` | `systemctl restart games` |
| Chareharch | `/var/www/chareharch/.env` | `cd /var/www/chareharch && sudo -u www-data php artisan optimize` |

Both admin accounts (ppoussane@gmail.com) were given a temporary password on 2026-11-29 (told in chat, never written in this repository). Change it at the first sign-in: games on the Admins page, Chareharch under Settings → Security. `ADMIN_PASSWORD` in the `.env` files is only read when an admin account is first created, so it is not the password anymore.

**Private for now (since 2026-11-29):** both sites open for the admin only.
- Games: `ADMIN_ONLY=1`. Everyone else gets the admin panel's sign-in, and the games' files and API answer 401. Signing in there opens the games in that browser (or installed app) for 12 hours. To open them to everyone: `ADMIN_ONLY=0`, then restart the games.
- Chareharch: `SITE_PRIVATE=true`. Everyone else gets the sign-in page (no sign-ups), and anyone else who signs in is signed out. To open it: `SITE_PRIVATE=false`, then run `optimize`.

Chareharch's email goes to its log (`MAIL_MAILER=log`) until an SMTP account is set in its `.env` (`MAIL_MAILER=smtp`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`). Until then, sign-up verification emails and contact-form notifications are not delivered (contact messages still appear in Admin → Messages).

## Domain, CDN and HTTPS

- **DNS:** at ArvanCloud (name servers `i.ns.arvancdn.ir` and `n.ns.arvancdn.ir`). Three A records, `@`, `www` and `games`, point at 62.3.42.238. `@` and `www` have the CDN (cloud) on: visitors connect to ArvanCloud, and ArvanCloud connects to this server. `games` is DNS only (cloud off) since ArvanCloud's HTTPS couldn't be turned on, so it reaches this server directly, with its own certificate.
- **What visitors see:** ArvanCloud's certificate. In the ArvanCloud panel, three settings should be on: HTTPS with its free certificate, redirect HTTP to HTTPS, and HTTPS as each record's protocol for reaching this server.
- **This server's certificates:** from Let's Encrypt (certbot, webroot `/var/www/letsencrypt`, an account without an email address), one for `chareharch.ir` with `www` and one for `games.chareharch.ir`. `certbot.timer` renews them, and nginx reloads afterwards (`/etc/letsencrypt/renewal-hooks/deploy/reload-nginx`). To test renewal: `certbot renew --dry-run --no-random-sleep-on-renew`.
- **Visitor addresses:** nginx takes the visitor's address (`X-Real-IP`) and protocol (`X-Forwarded-Proto`) from the CDN's headers, and only on requests from ArvanCloud's addresses. Those are listed in `/etc/nginx/conf.d/cdn.conf`, which `/usr/local/sbin/update-cdn-ips` (from `update-cdn-ips.sh`) rewrites every Monday. This way the logs and the games' rate limits see real visitors, not ArvanCloud.
- **Requests straight to the server** (not through the CDN) are redirected from HTTP to HTTPS. Through the CDN, port 80 serves whatever the CDN asks for, so ArvanCloud decides about HTTPS. If the CDN is ever turned off for these records, nothing has to change here: the server's own certificates take over.

## Everyday commands (on the server)

```bash
systemctl status games nginx php8.5-fpm mysql      # are they running?
journalctl -u games -f                             # games server log
ls /var/www/chareharch/storage/logs/               # Chareharch logs (one file a day, 14 days)
tail -f /var/log/nginx/error.log                   # web server errors
```

## Backups

Every night at 03:30 (server time, Tehran) `/usr/local/sbin/backup-sites` saves both databases, the uploaded files and both settings files to `/var/backups/sites`, keeping 14 days. Copy them off the server now and then (from your computer):

```bash
scp -P 3031 "root@62.3.42.238:/var/backups/sites/*" .
```

Restore a database: `gunzip -c games-2026-11-29.sql.gz | mysql games` (or `chareharch`).

## How it was set up

- **Security:** SSH on port 3031 with keys only (`/etc/ssh/sshd_config.d/05-keys-only.conf`), firewall (ufw) open for 3031, 80 and 443 only, Ubuntu's automatic security updates on, 2 GB swap.
- **Software:** MySQL 8.4, nginx, PHP 8.5 and certbot from Ubuntu; Node.js 24 from NodeSource (`/etc/apt/sources.list.d/nodesource.list`).
- **The sites:** `setup-games.sh` and `setup-chareharch.sh` in this folder, run once as root on the server. Then nginx, once the names pointed here, with `setup-nginx.sh`, which also gets the certificates (running it again is safe):

  ```bash
  scp -P 3031 deploy/vps/update-cdn-ips.sh root@62.3.42.238:/usr/local/sbin/update-cdn-ips
  ssh -p 3031 root@62.3.42.238 'chmod 755 /usr/local/sbin/update-cdn-ips && bash -s' < deploy/vps/setup-nginx.sh
  ```

  nginx's files: `/etc/nginx/sites-available/sites.conf`, `/etc/nginx/snippets/` and `/etc/nginx/conf.d/`.
- **Blocked from Iran:** Packagist, so Chareharch's PHP libraries are installed on the computer that deploys; Docker Hub isn't needed. npm, Node.js, GitHub, ArvanCloud and Let's Encrypt work.

## Still to do

- HTTPS for chareharch.ir: either turn on HTTPS in the ArvanCloud panel (the three settings above), or turn the CDN off for `@` and `www` like `games`. Until then it works over plain HTTP only, including the admin's sign-in.
- After that, send Chareharch's cookies over HTTPS only: `SESSION_SECURE_COOKIE=true` in its `.env`, then `optimize`. Not before, because browsers drop such cookies over plain HTTP and every form would fail.
- Email for Chareharch (see Settings and passwords).
