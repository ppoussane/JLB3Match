# Deploying the games

> The live server (charehco.ir, on the same VPS as chareharch.ir) runs everything without Docker: see [deploy/vps/README.md](deploy/vps/README.md) for how it is set up and how to put a new version up.

One server runs everything: Tarkib (the match-3) at `/tarkib/`, Jaddeh (the racer) at `/jaddeh/`, the admin panel at `/admin/` and the game server at `/api`, with MySQL 8.4 next to it (`/` opens Tarkib). Both games share the players' accounts. On its first start the server creates the tables, copies the built-in teams, stadiums, seasons and levels into the empty database, and creates the first admin from `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

## On a VPS with Docker

You need a Linux server with 2 GB of RAM (1 GB works if you add swap) and ports 80 and 443 open (also in your provider's firewall or security group). Installing the game on Android needs HTTPS, which needs a domain name: your own, or a free one (see step 4).

1. Install Docker on the server (see https://docs.docker.com/engine/install/ for other systems):

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # then log out and back in
   ```

2. Copy the project to the server. From your computer, in the project folder (`your-server` is the server's address, `user` your login there):

   ```bash
   tar czf ../matchday.tgz --exclude=node_modules --exclude=dist --exclude=.env --exclude=uploads --exclude=.git --exclude=.claude .
   scp ../matchday.tgz user@your-server:~
   ssh user@your-server
   mkdir -p ~/matchday && tar xzf ~/matchday.tgz -C ~/matchday && cd ~/matchday
   ```

   (Or clone it on the server with `git clone --recurse-submodules`: Jaddeh is a separate repository inside it, see the README.)

3. Create the settings file and set real passwords:

   ```bash
   cp .env.example .env
   openssl rand -base64 24   # run once per password
   nano .env                 # MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD, ADMIN_USERNAME, ADMIN_PASSWORD
   ```

4. Pick the address for HTTPS and add these lines to `.env`:

   ```bash
   DOMAIN=matchday.example.com   # your domain, with a DNS A record pointing at the server's IP
   TRUST_PROXY=1
   APP_PORT=127.0.0.1:3000       # only reachable through Caddy
   ```

   No domain? Use the server's IP address with dashes and `.sslip.io`: for the IP `203.0.113.10`, set `DOMAIN=203-0-113-10.sslip.io`. It works at once, with no sign-up. A free name from https://www.duckdns.org works too.

5. Start everything (the first build takes a few minutes). Caddy gets the HTTPS certificate by itself:

   ```bash
   docker compose --profile https up -d --build
   docker compose logs -f app   # wait for "listening on http://localhost:3000", then Ctrl+C
   ```

6. Open `https://<DOMAIN>/admin`, sign in with the admin from `.env`, and change the password under **Admins**. Tarkib is at `https://<DOMAIN>/tarkib/` and Jaddeh at `https://<DOMAIN>/jaddeh/`.

To try it without HTTPS first, skip step 4 and run `docker compose up -d --build`: the games are then at `http://<server-ip>:3000/tarkib/` and `http://<server-ip>:3000/jaddeh/`. Phones can play them in the browser, but can't install them.

### Other sites on the same server

Caddy (the `https` profile) takes ports 80 and 443, so another website on the same VPS goes through it too: give it its own block in `Caddyfile`, with its domain pointing at the server, and restart with `docker compose --profile https up -d`. For a site running on the server itself (outside Docker) on port 8080:

```
chareharch.example.com {
	encode zstd gzip
	reverse_proxy host.docker.internal:8080
}
```

`host.docker.internal` is the server as seen from the Caddy container (set up in `docker-compose.yml`). A site in another Docker Compose project can instead join this project's network and be reached by its service name.

## Install on Android

### As an app from Chrome (quickest)

1. On the phone, open `https://<DOMAIN>/tarkib/` (or `/jaddeh/`) in Chrome and wait for the title screen.
2. Tap the menu (⋮), then **Install app** (on some phones: **Add to Home screen**, then **Install**).
3. The game appears on the home screen and in the app list. It opens full screen, like any app, and starts even without a connection (signing in and the season tables need one).

New versions you deploy arrive the next time the app opens.

### As an APK file (optional)

PWABuilder turns the installed-app version into a real Android package, built in their cloud, so you don't need Android Studio:

1. Go to https://www.pwabuilder.com, enter `https://<DOMAIN>/` and start.
2. Choose **Package for stores**, then **Android**, and generate the package. Set a package ID such as `com.yourname.matchday` and let it create a new signing key.
3. Download the zip. Keep the signing key files in it safe: every update of the app must be signed with the same key.
4. Put the app's package ID and SHA-256 fingerprint (both are in the zip's `assetlinks.json`) into the server's `.env`, then restart with `docker compose --profile https up -d`. This lets the app open full screen without a browser address bar:

   ```bash
   ANDROID_PACKAGE=com.yourname.matchday
   ANDROID_SHA256=AB:CD:...:EF
   ```

   Check that `https://<DOMAIN>/.well-known/assetlinks.json` shows them.
5. Copy the `.apk` file from the zip to the phone (USB cable, Google Drive, email), open it, and allow installing apps from that source when Android asks.

## Backups

The database and the uploaded images live in Docker volumes (`matchday_db-data`, `matchday_uploads`).

```bash
# database
docker compose exec -T db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > matchday-$(date +%F).sql.gz
# uploaded images
docker run --rm -v matchday_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tgz -C /data .
```

Restore:

```bash
gunzip -c matchday-2026-01-31.sql.gz | docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
docker run --rm -v matchday_uploads:/data -v "$PWD":/backup alpine tar xzf /backup/uploads-2026-01-31.tgz -C /data
```

Nightly at 03:00, keeping two weeks (`crontab -e`, adjust the path):

```cron
0 3 * * * cd /home/me/matchday && docker compose exec -T db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > backups/matchday-$(date +\%F).sql.gz && find backups -name '*.sql.gz' -mtime +14 -delete
```

Copy backups off the server too.

## Updating

Copy the new files over (step 2 above, or `git pull --recurse-submodules`), then:

```bash
docker compose --profile https up -d --build   # without HTTPS: docker compose up -d --build
```

The server applies new database migrations (`server/migrations`) when it starts. Take a backup first.

The update that added Jaddeh brings migration `002_race.sql`: it makes the club optional for accounts (Jaddeh sign-ups pick one later in Tarkib) and adds Jaddeh's tables for saves, runs and best distances. Existing accounts and Tarkib data stay as they are.

The update that added players' levels, coin packs and sign-in codes brings migration `004_race_levels_coins_codes.sql`: an optional email and phone for accounts, the sign-in codes, players' levels with their ratings and buyers, and the coins bought in the app. Nothing existing changes. To send the codes and to sell coins, add to `.env` (see `.env.example`): `SMTP_*` for email, `SMS_PROVIDER` once an SMS vendor is chosen, and `BAZAAR_PACKAGE` with `BAZAAR_API_SECRET` and `MYKET_PACKAGE` with `MYKET_ACCESS_TOKEN` for the two stores. Until then, codes go to the server's log and the stores are off.

The update that added Google sign-in brings migration `005_google_sign_in.sql`: the Google account an account signs in with. Nothing existing changes. Email codes and password sign-ups are gone (the `SMTP_*` settings are no longer read). To offer "Continue with Google", add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `.env` (see `.env.example`) and restart the server.

The update that made sign-in a username and a password brings migration `008_username_sign_in.sql`: a mobile number on an account no longer has to be unique (only numbers proven by a texted code are, for signing in with codes), a mark on passwords an admin set, and the forgotten-password requests the admin panel answers. Nothing existing changes, and accounts made with an email address still sign in with it.

The update that gave Jaddeh its own pages in the admin panel brings migration `014_jaddeh_admin.sql`: marks for players an admin stopped from making levels and for levels an admin renamed or unpublished, and a table for the bugs players report, whose answers go out as notifications. Nothing existing changes.

The update that keeps Jaddeh's coins on the server brings migration `015_race_coins.sql`: guests' runs (with a hash of a random id their device keeps), a table of the runs players' saves brought, so each counts once, and more reasons in the log of coin changes. Every account keeps the coins and purchases it has. Games from before the update (the app until a new one is installed, pages left open) still work: what they earn counts from the runs they finish on the server, and within the allowances ("How coins work" in `games/race/README.md`).

## Without Docker

Needs Node.js 24 and MySQL 8.4.

1. Create the database and a user (in `mysql -uroot -p`):

   ```sql
   CREATE DATABASE matchday CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
   CREATE USER 'matchday'@'localhost' IDENTIFIED BY 'a-long-password';
   GRANT ALL PRIVILEGES ON matchday.* TO 'matchday'@'localhost';
   ```

2. Build and configure:

   ```bash
   npm ci
   npm run build                 # game, admin panel and server
   cp .env.example .env          # set DATABASE_URL (or DB_*), ADMIN_USERNAME, ADMIN_PASSWORD
   npm start                     # reads .env; serves on PORT (3000)
   ```

3. Keep it running with systemd (`/etc/systemd/system/matchday.service`, then `sudo systemctl enable --now matchday`):

   ```ini
   [Unit]
   Description=Games server (Tarkib and Jaddeh)
   After=network.target mysql.service

   [Service]
   WorkingDirectory=/home/me/matchday
   ExecStart=/usr/bin/node --env-file=.env --enable-source-maps server/dist/index.js
   Restart=always
   User=me
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```

   Put Caddy or nginx in front for HTTPS (a Caddyfile line `matchday.example.com { reverse_proxy localhost:3000 }` is enough, and covers Jaddeh at `/jaddeh/` too) and set `TRUST_PROXY=1`.

## Development

```bash
npm run dev          # Tarkib on http://localhost:5180 (proxies /api to :3000)
npm run dev:race     # Jaddeh on http://localhost:5199 (proxies /api to :3000)
npm run dev:server   # the server on :3000, rebuilt and restarted on changes (needs MySQL and .env)
npm run dev:memory   # or: the server with accounts and Jaddeh in memory, no MySQL needed
npm run dev:admin    # the admin panel on http://localhost:5181/admin/ (proxies /api to :3000)
npm test             # all tests
```
