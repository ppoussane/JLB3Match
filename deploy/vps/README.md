# The live server: chareharch.ir and charehco.ir

One Ubuntu 26.04 VPS (IranServer, in Iran) runs both sites directly, without Docker, behind nginx, which tells them apart by name. The domains' DNS is at ArvanCloud, with its CDN off, so visitors reach this server directly over HTTPS.

| Site | Address | On the server |
|---|---|---|
| Chareharch (Laravel 13) | https://chareharch.ir (www redirects) | `/var/www/chareharch`, PHP 8.5-FPM |
| The games' home page | https://charehco.ir, in English at `/en/` (www redirects) | `/var/www/charehco`, plain files from `~/charehgames` |
| Tarkib (ترکیب), the match-3 | https://charehco.ir/tarkib/ | `/srv/games`, Node.js 24, service `games` |
| Jaddeh (جاده), the racer | https://charehco.ir/jaddeh/ | same server as Tarkib |
| Games admin panel | https://charehco.ir/admin/ (or `/aadmin`) | same; the only admin is ppoussane@gmail.com |

The games were at https://games.chareharch.ir until 2026-12-08 (Tarkib at `/`, Jaddeh at `/race/`; the games' server still sends `/race/…` on to `/jaddeh/…`). Since 2026-12-10 that name is gone: nginx closes connections for it like for any name it doesn't know, and its certificate is deleted.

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

**Private for now (since 2026-11-29):** Chareharch opens for the admin only. The games and their home page are public since 2026-12-10; the admin panel still needs an admin's sign-in.
- Games: `ADMIN_ONLY=0`, open to everyone. With `ADMIN_ONLY=1` (then restart the games), the home page would say the games are coming soon instead of showing its Play buttons and install steps, and anyone else who opens a game would get the admin panel's sign-in, with the games' files and API answering 401. Signing in there opens the games in that browser (or installed app) for 12 hours.
- Chareharch: `SITE_PRIVATE=true`. Everyone else gets the sign-in page (no sign-ups), and anyone else who signs in is signed out. To open it: `SITE_PRIVATE=false`, then run `optimize`.

**Forgotten passwords (games):** players sign in with a username and a password. "Forgot your password?" in a game sends their username and a mobile number to the admins: the requests wait at the top of the admin panel's Players page (the Players link counts them). "Set new password" makes one and shows a ready message to send to that number by hand, since the server can't text yet. After signing in with it, the game asks the player to pick their own. Any player's password can be set the same way from their row.

Chareharch's email goes to its log (`MAIL_MAILER=log`) until an SMTP account is set in its `.env` (`MAIL_MAILER=smtp`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`). Until then, sign-up verification emails and contact-form notifications are not delivered (contact messages still appear in Admin → Messages).

## Domains, CDN and HTTPS

- **DNS:** at ArvanCloud, with the CDN (cloud) off, so visitors connect straight to this server: for chareharch.ir (name servers `i.ns.arvancdn.ir` and `n.ns.arvancdn.ir`) two A records, `@` and `www`, and for charehco.ir two, `@` and `www`, all pointing at 62.3.42.238. (chareharch.ir's `games` record, the games' old address, can be deleted: nothing answers for it since 2026-12-10.) ArvanCloud's HTTPS couldn't be turned on, and without it the CDN only offered plain HTTP.
- **What visitors see:** this server's certificates (below). To put the CDN in front again, first turn on HTTPS in the ArvanCloud panel (its free certificate, redirect HTTP to HTTPS, and HTTPS as each record's protocol for reaching this server), then turn the cloud on. Nothing has to change here.
- **This server's certificates:** from Let's Encrypt (certbot, webroot `/var/www/letsencrypt`, an account without an email address): one for `chareharch.ir` with `www`, and one for `charehco.ir` with `www` (games.chareharch.ir's was deleted on 2026-12-10). `certbot.timer` renews them, and nginx reloads afterwards (`/etc/letsencrypt/renewal-hooks/deploy/reload-nginx`). To test renewal: `certbot renew --dry-run --no-random-sleep-on-renew`.
- **charehco.ir's certificate** was issued on 2026-12-09, once ArvanCloud's cloud was off for both its names (`setup-nginx` then removed `/etc/cron.d/charehco-https`, the cron file that waited for that). It runs until 2027-03-09; `certbot.timer` renews it.
- **Visitor addresses:** nginx takes the visitor's address (`X-Real-IP`) and protocol (`X-Forwarded-Proto`) from the CDN's headers, and only on requests from ArvanCloud's addresses. Those are listed in `/etc/nginx/conf.d/cdn.conf`, which `/usr/local/sbin/update-cdn-ips` (from `update-cdn-ips.sh`) rewrites every Monday. This way the logs and the games' rate limits see real visitors, not ArvanCloud.
- **Plain HTTP** is redirected to HTTPS, and `www` to the name without it. If the CDN is turned on again, port 80 serves whatever it asks for, so ArvanCloud decides about HTTPS.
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

  nginx's files: `/etc/nginx/sites-available/sites.conf`, `/etc/nginx/snippets/` and `/etc/nginx/conf.d/`. The games' site is `snippets/games-site.conf`: the home page's files, with the games' addresses (`/tarkib/`, `/jaddeh/`, `/admin/`, `/api/` and the rest) passed to the games' server. Names nginx doesn't know (games.chareharch.ir too, since 2026-12-10) get their connection closed.
- **Blocked from Iran:** Packagist, so Chareharch's PHP libraries are installed on the computer that deploys; Docker Hub isn't needed. npm, Node.js, GitHub, ArvanCloud and Let's Encrypt work.

## Still to do

- Email for Chareharch (see Settings and passwords).
