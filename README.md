# Games

A series of casual games on one platform: one account for every game, saved progress, and leaderboards. So far **Tarkib** (ترکیب, a football match-3) and **Jaddeh** (جاده, "road": a hill-climb style racer), served together by one server at [charehco.ir](https://charehco.ir). Their code names, still used inside the code, are Matchday and Road Atlas.

The stack is TypeScript everywhere: [Phaser 4](https://phaser.io) for the games, a Node.js game server on MySQL 8.4 with an admin panel in React, and Capacitor later to ship Android/iOS apps.

| Folder | What it is |
|---|---|
| `games/match3` | **Tarkib** (code name Matchday), the football match-3 (Phaser), at `/tarkib/` |
| `games/race` | **Jaddeh** (code name Road Atlas), the hill-climb racer (Phaser and React), at `/jaddeh/`. Details in [games/race/README.md](games/race/README.md) |
| `server` | The game server: accounts for every game, Tarkib's content, verified scores and season tables, Jaddeh's cloud saves and leaderboards, the admin API (Express + MySQL) |
| `admin` | The admin panel at `/admin/` (or `/aadmin`): Tarkib's levels, seasons, teams, players and stadiums, Jaddeh's levels, vehicles, players, coins and bug reports, and the accounts (React) |

The site's home page (charehco.ir/, in English at /en/) has its own repository, `charehgames` (`~/charehgames` on this computer): plain HTML that nginx serves, passing the games' addresses on to this server.

## Repositories

This repository is [JLB3Match](https://github.com/ppoussane/JLB3Match): Tarkib, the server, the admin panel and the deploy scripts. Jaddeh has its own, [Atlas](https://github.com/ppoussane/Atlas), included here at `games/race` as a git submodule. Clone both at once:

```bash
git clone --recurse-submodules git@github.com:ppoussane/JLB3Match.git
```

A change to Jaddeh is committed and pushed inside `games/race` (to Atlas) first, then here, where `git add games/race` records which Atlas version this repository uses. `git pull --recurse-submodules` brings both up to date.

## Running it

```bash
npm install
npm run dev
```

Tarkib opens at http://localhost:5180. Without a server it plays offline with the built-in seasons and saves progress on the device. Vite also prints a Network URL you can open on your phone.

Jaddeh: `npm run dev:race`, then open http://localhost:5199. Without a server it plays as a guest and saves on the device.

With the server (needs MySQL 8.4 and a `.env`: copy `.env.example`, see [DEPLOY.md](DEPLOY.md)):

```bash
npm run dev:server   # the server on :3000; the games' dev servers pass /api to it
npm run dev:admin    # the admin panel on http://localhost:5181/admin/
```

No MySQL on this computer? `npm run dev:memory` runs the same server with accounts, admin sign-in and Jaddeh's data kept in memory, Jaddeh's admin pages included (gone when it stops; Tarkib's levels and its admin pages need MySQL).

Or the production build, all on one port (Tarkib at `/tarkib/`, Jaddeh at `/jaddeh/`, admin at `/admin/`, API at `/api`; `/` opens Tarkib, and Jaddeh's old address `/race/` leads to `/jaddeh/`):

```bash
npm run build
npm start
```

Other commands: `npm test` runs every test (engine, server, admin, Jaddeh's save rules), and `npm run typecheck` checks every workspace. To put it on a host and install it on Android phones, follow [DEPLOY.md](DEPLOY.md): Docker Compose runs the app and MySQL with one command, with HTTPS through Caddy, and Chrome on Android then installs the game as an app.

## One account for every game

- **Sign up in either game.** Tarkib asks for a club at sign-up. Jaddeh doesn't: its accounts pick a club the first time they play Tarkib.
- **Sign in with an email and a password, or with Google.** Accounts are made with an email address, a username and a password (`POST /api/auth/register`), and signed in to with the email (or, for accounts made before emails, the username) and the password (`POST /api/auth/login`). Nothing checks the address yet, and a forgotten password can't be reset yet: both wait for an email provider. Google (`POST /api/auth/google`: the games open Google's popup, and the server exchanges its code with Google) needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; without them the games don't show it. It doesn't join an account made with a password, whose address nobody has checked. Codes texted to an Iranian mobile number (`POST /api/auth/code`, then `/api/auth/verify`) are off, and hidden in the games, until `SMS_SIGN_IN=1`; they go out through the SMS vendor set in `.env` (see `.env.example`; the vendor is chosen later), and until then the server writes them to its log.
- **Signed in once, signed in everywhere.** Both games are on the same site, so they share the sign-in: signing in or out in one does the same in the other (the key `games.session` in the browser's storage). A player who signed in to Tarkib before this existed is signed in to Jaddeh automatically.
- **Jaddeh progress follows the account.** Coins, cars, upgrades and unlocked levels are saved on the device and sent to the server a moment later (or when the connection is back). The coins are the server's: it counts every run once and charges every purchase, whatever number a device sends. If two devices both changed something, every car, level and upgrade bought on either is kept. A guest's progress joins the account on signing in, and the device then starts a new guest game when signing out.
- **Jaddeh leaderboards** count runs driven while signed in. The server times each run from its start lights, and refuses a distance the car couldn't have driven in that time.
- **Jaddeh players' levels and coins.** Players make levels, sell them for coins (the maker gets half) once an admin has approved them, and rate them; buying coins goes through Cafe Bazaar or Myket in the Android app. Both happen on the server, like every other change to a player's coins (see "How coins work" in [games/race/README.md](games/race/README.md)).

## Tarkib: what's in it

- **Clubs and squads.** Pick one of the clubs. Each tile shows just the head of one of its players (cartoon, or their picture once uploaded) on the tile type's own strong colour and frame shape. There are no shirts on the tiles, so nothing competes with the colours: red, blue, green, yellow, purple and orange, each in its own shape. Before every level you pick which squad players are on the pitch.
- **Uploaded player pictures.** The tile's colour shows behind the player. Best is a PNG (or WebP) with a transparent background: the game finds the head in it, even in a half-length picture, and puts it on the colour with an outline. A plain background (a screen snip from a web page, a studio wall, the grey squares of a fake "transparent" PNG) is taken out by itself. A photo with a busy background is shown smaller, with the colour round it.
- **Seasons.** Levels come in seasons, each with its own competition: every win adds your best total on that level to your season points, with a table of players and a table of clubs (all their fans' points added up). A season can have start and end dates; only runs inside them count. Four come built in: Home Season (12 levels), Away Days (10), the Cup Run (10, round other clubs' grounds to a final at the National Stadium) and the Title Race (10, on tall boards with bigger pieces). Each season's pitch is its own shade of green.
- **Stadiums.** The first season is played at your club's home ground. Later seasons go round stadiums the admin picks, in the order they set. Stadiums are drawn in their own colours, sky and size, or use an uploaded photo.
- **Boards in two sizes and any shape**: 9 x 9 (plus, multiply sign, diamond, heart, cup, shirt, goalmouth, three lanes, an H-shaped bridge, a goal net with holes, a corner, four windows, a football boot and more) or 8 columns by 11 rows (tall pitch, players' tunnel, club badge, ladder, terrace, goalposts, water bottle, trophy and more). A board fills the screen's width, so fewer columns mean bigger pieces: about 17% bigger at 8. Pieces fall straight through gaps in the shape and slide diagonally around obstacles.
- **Movement.** Pieces pour down under gravity, squash as they land and rock when something goes off next to them. They lean after your finger, matches flash and burst, a striker shoots footballs along its line, a bomb shoves the pieces round it away, and the golden ball picks off its targets with lightning. Collected pieces fly to their goal and count it down, and a win sets off a Mexican wave.
- **Obstacles:**
  - Ice under a piece (1 or 2 layers): clear the piece on top to crack it.
  - Frozen players (1 or 2 layers): they can't move, and matching or blasting them cracks the ice.
  - Stones (1 or 2 hits): match next to them or blast them.
  - The team bus: for the team that only defends. It is parked across 3 cells, and every match next to it or blast knocks a defender off. When the last one is gone, it drives away.
- **Goals:** collect players, reach a score, bring footballs down to the goal line, clear ice, free frozen players, break stones, drive off buses.
- **Special pieces:** 4 in a line makes a striker that points the way you swiped (up or down for a column striker, sideways for a row one; four lined up by falling pieces point along their line). An L or T shape makes a bomb, and 5 in a line makes a golden ball. Swapping two specials together fires a combo.
- **Scoring:** match points, 1,000 points for each of the level's own moves you don't use, then speed rewards. A clock counts up while it's your turn (animations don't count):
  - Beating the level's average time adds 10% to those points.
  - Beating the top 10% time adds another 15%.
  - Beating the record adds another 25%.

  A slower win loses nothing, and the game doesn't mention it. While you play, the clock's colour shows the best reward still within reach. Stars are based on the total. The times start as estimates from simulated players; once a level has 20 verified wins, the server uses real players' times.
- **Fair scores.** When you're signed in, the server picks the board (the seed) and replays your moves when you finish, so the score in the tables is the one it counted itself.
- **Accounts.** Sign up with a username and a password to compete; a mobile number is optional, for getting a new password from the admins if you forget yours. Guests can play everything offline.
- **Boosters:** Red Card (remove a piece, or hit a stone or the bus), Substitution (swap any two neighbours), Extra Moves (+5 moves). Using a booster doesn't cost a move. Every win earns coins, and a first win also gives a booster.
- **Fits the phone's shape:** the game is always 1080 units wide and grows taller to match the screen, from 9:16 up to about 9:21. The top bar and booster buttons stay clear of the camera notch and home indicator, and move apart to make room for a tall board.

## The admin panel

Sign in at `/admin/` with the first admin from `.env` (add more admins and change passwords there). The switch at the top goes between Tarkib's pages and Jaddeh's; the accounts and the admins are the same for both games.

Tarkib:

- **Seasons and levels:** create, order and publish seasons, set where each is played (home stadium or a list of stadiums in order), its pitch colour and its competition dates. Add, duplicate, order and publish levels. Only published levels in published seasons reach the game.
- **Random levels:** one at a time ("New level"), or a whole season's at once ("Random levels": how many, the difficulty rising through the season or the same for all, the board size). Each is drawn from the shapes, obstacles and goals, then played by simulated players to set its moves for its difficulty. A level gets a name from a fixed list for its main goal (`RANDOM_NAMES` in `games/match3/src/content/generate.ts`, each with its Persian in `i18n/fa.ts`), one no other level of its season has while there are names left.
- **Level editor:** pick a board size, paint the board (cells on and off, or start from a preset shape), place ice, frozen players, stones and buses, and set goals, moves, stars and times. It checks the level as you go, plays it 90 times with simulated players to suggest stars and times, and opens it in the game for a play test before you publish.
- **Teams and players:** kits, crests, home stadiums and squads, with face settings or uploaded pictures, previewed as the game draws them.
- **Stadiums:** name, city, capacity, colours, sky and an optional photo, with a live preview.
- **Dashboard and tables:** plays and win rates per level, and each season's tables.

Jaddeh (`/admin/race`). A play is a run a signed-in player finished; a guest's runs are counted once they sign up:

- **Overview:** players, plays, time played, levels made, coins bought, levels to check and open bug reports, the last 30 days' plays, and the most played levels and vehicles.
- **Levels:** the game's own and the players', with how often each was played, by how many players, and how many opened it; most or least played first, over all time or the last days. A level's page adds who plays it, with which vehicles, how the runs ended and who opened it. A player's level can be renamed (its maker can't change the name afterwards), unpublished (off the game's lists, and its maker can't list it again; players who opened it keep it) or removed for everyone, and published again.
- **Levels to check:** players' new levels, which nobody else sees until you approve them, and the ones players reported as inappropriate (their name, their maker's name, or something else). Approve a new level or refuse it, and the game tells its maker; rename, unpublish or remove a reported one, or keep it as it is. The menu shows how many wait.
- **Vehicles:** every car and motorcycle by how much it's driven, how many players own it, and how many drive it now.
- **Players:** plays, levels made, challenges and coins bought, searched, filtered and sorted. A player's page has the levels they made and opened, what they play and drive, their challenges, their garage, where their coins came from and went, latest plays and bug reports. "Ban from making levels" stops them from making more (the ones they made stay as they are).
- **Coins:** what players bought through Cafe Bazaar and Myket, with totals per store, and all the other coins that came and went (runs, things bought in the game, gifts).
- **Bug reports:** what players reported from the game, with the level and the vehicle (or "General topic") and the phone or browser. Your answer reaches the player as a notification in the game (and as an alert on their phone, if they turned those on).

Both games:

- **Accounts:** find players by username, email or phone, ban or unban them, set a new password for one who forgot theirs, and give coins.

## Code map

`games/match3/src`:

| Folder | What it holds |
|---|---|
| `core/` | Rules engine with no graphics: board shapes, matches, specials, obstacles, gravity, cascades, seeded random numbers, move history, and `replay.ts`, which the server uses to check scores. Has tests. |
| `content/` | Shared with the server and admin panel: content and API types (`types.ts`), board sizes, presets and level checks (`board.ts`), the built-in teams, stadiums and seasons (`defaults.ts`, `default-levels.ts`), and simulated players (`simulate.ts`) |
| `art/` | All placeholder art, drawn in code: tiles and portraits, obstacles, the board, stadiums and crests (these have no Phaser code, so the admin panel uses them too), and uploaded pictures: `cutout.ts` reads them, `backdrop.ts` takes out a plain background and `head.ts` finds the head. `textures.ts` turns it all into Phaser textures, the board's at exactly the level's cell size |
| `game/` | `BoardView` (animates each engine step), `motion.ts` (gravity and the springs), `timing.ts` (when each part of a blast happens), `Hud`, `Effects` (particles, shots, explosions, banners) |
| `scenes/` | Boot, Title, Team, Account, Map (seasons), Squad, Game, Pause, Leaderboard |
| `state/` | Content from the server (or the built-in copy offline), the API client, and saved progress |
| `ui/` | Buttons, panels, the sign-in form, and `layout.ts`, which sizes the game to the screen's shape and each level's board to the room there is |
| `audio/` | Placeholder sound effects synthesised with Web Audio |

`games/race/src`: see [games/race/README.md](games/race/README.md). Its `net/` folder holds the account code: `types.ts` (the API contract, shared with the server), `progress.ts` (cleaning and merging saves, shared with the server, with tests), `wallet.ts` (how coins are counted and charged, shared with the server, with tests), `session.ts` (the shared sign-in), `sync.ts` (cloud saves), `runs.ts` (leaderboard runs) and `api.ts`.

`server/src`: `routes/public.ts` (accounts and Tarkib's API), `routes/codes.ts` and `messaging.ts` (sign-in codes by SMS), `routes/google.ts` and `google.ts` (signing in with Google), `routes/race.ts` and `race.ts` (Jaddeh's API: saves, runs, leaderboards), `race-coins.ts` and `wallet.ts` (Jaddeh's coins: what a save's runs count for and its purchases cost, and the changes the server makes itself), `routes/race-levels.ts` and `userlevels.ts` (players' levels), `level-checks.ts` (approving them, and players' reports about them), `routes/race-store.ts` and `stores.ts` (coins bought through Cafe Bazaar and Myket), `routes/race-reports.ts` and `reports.ts` (bug reports and their answers), `routes/admin*.ts` (the admin API; its contract is `admin-api.ts`), `race-stats.ts` (the figures on Jaddeh's admin pages), `runs.ts` (score checks), `leaderboard.ts`, `livetimes.ts` (real players' times), `content.ts`, `seed.ts` (fills an empty database with the built-in content, and adds built-in seasons that came later, such as the Cup Run and the Title Race, to an older one once), and `migrations/` for the database. `server/test/memory-server.ts` is the in-memory server behind `npm run dev:memory`. `admin/src`: one file per page in `pages/` (Jaddeh's in `pages/race/`), the board painter in `pages/BoardPainter.tsx`.

In the game's dev server, `window.__game` exposes the running level for testing in the browser console.

## Not built yet

- Coins and boosters live on the device, so the server accepts boosters in a run's history as they are. They move to the server with the shop. (Jaddeh's coins are there already.)
- Jaddeh: continuing a run later from where it was left, the admin panel's car editor, the Android app's billing plugin (see "Coins for money" in its README) and the SMS vendor.
- Real art and audio. The players and clubs are fictional, because real ones need licences.
- App packaging with Capacitor
