# The live server: chareharch.ir and charehco.ir

One Ubuntu 26.04 VPS (IranServer, in Iran) runs both sites directly, without Docker, behind nginx, which tells them apart by name. The domains' DNS is at ArvanCloud, with its CDN off, so visitors reach this server directly over HTTPS.

| Site | Address | On the server |
|---|---|---|
| Chareharch (Laravel 13) | https://chareharch.ir (www redirects) | `/var/www/chareharch`, PHP 8.5-FPM |
| The games' home page | https://charehco.ir, in English at `/en/` (www redirects) | `/var/www/charehco`, plain files from `~/charehgames` |
| Tarkib (ترکیب), the match-3 | https://charehco.ir/tarkib/ | `/srv/games`, Node.js 24, service `games` |
| Jaddeh (جاده), the racer | https://charehco.ir/jaddeh/ | same server as Tarkib |
| Games admin panel | https://charehco.ir/admin/ (or `/aadmin`) | same; the only admin is ppoussane@gmail.com |

The games were at https://games.chareharch.ir until 2026-12-08 (Tarkib at `/`, Jaddeh at `/race/`; the games' server still sends `/race/…` on to `/jaddeh/…`). Until charehco.ir has its certificate, games.chareharch.ir serves the same site as charehco.ir. From then on it sends visitors to charehco.ir, except for the games' API and uploaded pictures, which still answer there for copies of the games that still call it.

Both sites use MySQL 8.4 on the same machine (databases `chareharch` and `games`, local connections only).

## Connecting

```bash
ssh -p 3031 root@62.3.42.238
```

SSH takes keys only (this computer's and the Windows laptop's). The provider's web console still accepts the root password.

## Putting a new version up

```bash
bash deploy/vps/update-games.sh          # Tarkib, Jaddeh, the admin panel and the server, from this repository
(cd ~/charehgames && npm run deploy)     # the games' home page, from the last commit in ~/charehgames
bash deploy/vps/update-chareharch.sh     # the last commit in ~/Charehco (commit first)
```

The games and Chareharch take a backup first, keep the server's settings and uploaded files, and run new database migrations. The home page is only files, kept in git.

## Settings and passwords

| | Settings file | After changing it |
|---|---|---|
| Games | `/srv/games/.env` | `systemctl restart games` |
| Chareharch | `/var/www/chareharch/.env` | `cd /var/www/chareharch && sudo -u www-data php artisan optimize` |

The admin accounts (ppoussane@gmail.com) have passwords told in chat, never written in this repository: the games' one since 2026-12-08, Chareharch's a temporary one since 2026-11-29. Change them when you like: the games' on the Admins page, Chareharch's under Settings → Security. `ADMIN_PASSWORD` in the `.env` files is only read when an admin account is first created, so it is not the password anymore.

**Private for now (since 2026-11-29):** Chareharch and the games open for the admin only. The games' home page is public.
- Games: `ADMIN_ONLY=1`. The home page says the games are coming soon instead of showing its Play buttons. Anyone else who opens a game gets the admin panel's sign-in, and the games' files and API answer 401. Signing in there opens the games in that browser (or installed app) for 12 hours, and the home page then shows its Play buttons. To open them to everyone: `ADMIN_ONLY=0`, then restart the games.
- Chareharch: `SITE_PRIVATE=true`. Everyone else gets the sign-in page (no sign-ups), and anyone else who signs in is signed out. To open it: `SITE_PRIVATE=false`, then run `optimize`.

Chareharch's email goes to its log (`MAIL_MAILER=log`) until an SMTP account is set in its `.env` (`MAIL_MAILER=smtp`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`). Until then, sign-up verification emails and contact-form notifications are not delivered (contact messages still appear in Admin → Messages).

## Domains, CDN and HTTPS

- **DNS:** at ArvanCloud, with the CDN (cloud) off, so visitors connect straight to this server: for chareharch.ir (name servers `i.ns.arvancdn.ir` and `n.ns.arvancdn.ir`) three A records, `@`, `www` and `games`, and for charehco.ir two, `@` and `www`, all pointing at 62.3.42.238. ArvanCloud's HTTPS couldn't be turned on, and without it the CDN only offered plain HTTP.
- **What visitors see:** this server's certificates (below). To put the CDN in front again, first turn on HTTPS in the ArvanCloud panel (its free certificate, redirect HTTP to HTTPS, and HTTPS as each record's protocol for reaching this server), then turn the cloud on. Nothing has to change here.
- **This server's certificates:** from Let's Encrypt (certbot, webroot `/var/www/letsencrypt`, an account without an email address): one for `chareharch.ir` with `www`, one for `games.chareharch.ir`, and one for `charehco.ir` with `www`. `certbot.timer` renews them, and nginx reloads afterwards (`/etc/letsencrypt/renewal-hooks/deploy/reload-nginx`). To test renewal: `certbot renew --dry-run --no-random-sleep-on-renew`.
- **charehco.ir's certificate** comes once both its names point here: until then, `/etc/cron.d/charehco-https` runs `setup-nginx` every half hour, which gets it as soon as they do, turns on HTTPS and the move from games.chareharch.ir, and removes that file. Meanwhile charehco.ir answers on plain HTTP.
- **Visitor addresses:** nginx takes the visitor's address (`X-Real-IP`) and protocol (`X-Forwarded-Proto`) from the CDN's headers, and only on requests from ArvanCloud's addresses. Those are listed in `/etc/nginx/conf.d/cdn.conf`, which `/usr/local/sbin/update-cdn-ips` (from `update-cdn-ips.sh`) rewrites every Monday. This way the logs and the games' rate limits see real visitors, not ArvanCloud.
- **Plain HTTP** is redirected to HTTPS, `www` to the name without it, and games.chareharch.ir to charehco.ir. If the CDN is turned on again, port 80 serves whatever it asks for, so ArvanCloud decides about HTTPS.
- **Cookies:** on HTTPS pages Chareharch's cookies are HTTPS-only by themselves, so `SESSION_SECURE_COOKIE` stays unset. (Set to true, it would also break sign-in over plain HTTP through a CDN without HTTPS.)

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
- **The sites:** `setup-games.sh` and `setup-chareharch.sh` in this folder, run once as root on the server. Then nginx with `setup-nginx.sh`, which also makes the home page's folder and gets the certificates for the names that point here. It stays on the server as `/usr/local/sbin/setup-nginx`, and running it again is safe:

  ```bash
  scp -P 3031 deploy/vps/update-cdn-ips.sh root@62.3.42.238:/usr/local/sbin/update-cdn-ips
  scp -P 3031 deploy/vps/setup-nginx.sh root@62.3.42.238:/usr/local/sbin/setup-nginx
  ssh -p 3031 root@62.3.42.238 'chmod 755 /usr/local/sbin/update-cdn-ips /usr/local/sbin/setup-nginx && setup-nginx'
  ```

  nginx's files: `/etc/nginx/sites-available/sites.conf`, `/etc/nginx/snippets/` and `/etc/nginx/conf.d/`. The games' site is `snippets/games-site.conf`: the home page's files, with the games' addresses (`/tarkib/`, `/jaddeh/`, `/admin/`, `/api/` and the rest) passed to the games' server. `snippets/games-moved.conf` sends games.chareharch.ir on to charehco.ir.
- **Blocked from Iran:** Packagist, so Chareharch's PHP libraries are installed on the computer that deploys; Docker Hub isn't needed. npm, Node.js, GitHub, ArvanCloud and Let's Encrypt work.

## Still to do

- **charehco.ir's certificate.** Since 2026-12-09 charehco.ir's name servers are ArvanCloud's, and its A records for `@` and `www` point at 62.3.42.238, but with ArvanCloud's cloud on. Visitors reach ArvanCloud, which has no certificate for the name: plain HTTP works, HTTPS fails. This server can't get its own certificate while the names show ArvanCloud's addresses. Turn the cloud off on both records, as on chareharch.ir's. Within half an hour cron gets the certificate and turns on HTTPS and the move from games.chareharch.ir (see above).
- Email for Chareharch (see Settings and passwords).
