# Road Atlas (working title)

A 2D physics driving game in the hill-climb genre, part of the Games platform in
[JLB3Match](https://github.com/ppoussane/JLB3Match): its server hosts Road Atlas at `/race/`, next to Matchday at `/`,
and both share player accounts. So far: six levels in six themes, four cars with upgrades, an automatic gearbox with a
retro dashboard, start lights, coins, fuel, repair toolboxes, crash damage, stunt bonuses, accounts with cloud saves,
and leaderboards. It installs on phones as an app.

## The repository

This repository is [Atlas](https://github.com/ppoussane/Atlas). JLB3Match includes it at `games/race` as a git submodule
and builds it with the server, so work on it from there:

```bash
git clone --recurse-submodules git@github.com:ppoussane/JLB3Match.git
```

Commit and push a change here (inside `games/race`), then commit `games/race` in JLB3Match so it uses the new version.

## Run it

From the root of JLB3Match:

```bash
npm install
npm run dev:race
```

Open http://localhost:5199. It plays as a guest without a server. For accounts and leaderboards, also start the
games server: `npm run dev:server` (needs MySQL, see JLB3Match's `DEPLOY.md`) or `npm run dev:memory` (no database;
everything is gone when it stops). The dev server passes `/api` on to it (port 3000; set `API_PROXY` for another
address).

To try it on a phone on the same Wi-Fi, run `npm run dev:race -- --host` and open the "Network" address it prints.

Other scripts (in this folder, or from the root with `-w games/race`): `npm run build` (type-check + production
build into `dist/`, for serving at `/race/`), `npm test` (the save rules), `npm run preview`.

## Controls

| | Keyboard | Touch |
|---|---|---|
| Gas | → or D (also ↑ / W) | right pedal |
| Brake / reverse | ← or A (also ↓ / S) | left pedal |
| Tilt in the air | gas = lean back, brake = lean forward | same pedals |
| Pause | Esc or P | pause button |

## What's in it

- **Four cars**, each a class (physics) plus a body (look):

  | Car | Class | Price | Character |
  |---|---|---|---|
  | Blue Jay | Sedan | 1,500 | fastest, very stable, low and fragile, front-wheel drive |
  | Red Fox | Crossover | starter | balanced all-rounder |
  | Moose | SUV | 5,000 | strong 4x4, high, tougher body |
  | Mammoth | Big SUV | 12,000 | huge power, fuel tank and armor, but heavy and slower |

- **Garage**: browse cars, buy them with coins, pick the one you drive, and buy upgrades. Each car has its own
  upgrades: Engine, Tires, Suspension, Fuel tank and Body armor, 8 levels each, getting pricier per level.
- **Levels** (unlocked with coins, 3 stars each for goal distances):

  | Level | Theme | Unlock | What's different |
  |---|---|---|---|
  | Alpine Valley, Switzerland | mountain valley | free | rolling hills |
  | Tokyo, Japan | city at night | 800 | grippy asphalt, gentle roads |
  | Rio de Janeiro, Brazil | seaside | 2,000 | soft sand (less grip) |
  | Dubai, UAE | desert city | 3,500 | long, tall dunes |
  | Amazon Rainforest, Brazil | jungle | 5,000 | slippery mud, very bumpy |
  | Sky Islands | above the clouds | 8,000 | low gravity, big floaty jumps |

- **Automatic 5-speed gearbox**: engine rpm comes from wheel speed and gear; it shifts up and down based on rpm,
  throttle, climbing and being in the air, with a short power cut while the clutch is open. Each shift has a
  clunk sound, and the engine's tone and a gearbox whine change with the gear.
- **Retro dashboard**: analog tachometer (with each car's redline), speedometer with an odometer readout, and an
  H-pattern shifter showing the current gear (N, R, 1-5).
- **Start lights**: three lights turn red one by one, then all three go green and the car can go. You can rev
  the engine while you wait.
- **Repair toolboxes** (blue) on the track restore the car to full health, like fuel cans refill the tank.
  You get a warning when the body drops below 30%.
- Real suspension (sprung wheel joints), air control, engine sound that follows RPM with a different voice per car.
- Endless track generated from a seed: same seed, same hills for every player. Hills grow over the first 1.2 km.
- Coins (lines and arcs, bigger 25-coin gems), fuel cans that get further apart, distance signs, your best-distance flag.
- Damage: roof hits hurt most; the run ends when the car is wrecked, flipped over, or out of fuel.
- Bonuses for flips and big air.
- **Accounts** (top left of the title screen): sign up with a username and password, or sign in. The account is the
  platform's, so it works in Matchday too, and signing in or out in one game does the same in the other.
- **Saved progress**: coins, cars, upgrades, unlocked levels and best distances are saved in the browser. When signed
  in, they also go to the server a moment later (or when the connection is back) and come back on any device. Two
  devices never lose each other's purchases; each one's coins earned and spent are added up. On signing in, a guest's
  progress joins the account; on signing out, the device starts a new guest game.
- **Leaderboards** per level (the trophy on the title screen): the furthest distance of each signed-in player. The
  server times each run from the start lights and refuses distances the car couldn't drive in that time. A new best
  shows its place on the game-over screen.
- React menus and HUD over the Phaser canvas: title, garage, pause, game over, toasts, touch pedals, "rotate your phone" hint.
- All art and sound are generated in code (Canvas 2D and Web Audio), so there are no asset files yet.

## Where things live

```
src/
  config.ts              title, scale (pixels per meter), camera framing
  bus.ts                 events between the React UI and the game
  storage.ts             saves on the device: the guest's, each signed-in account's copy, and the sound setting
  progress.ts            garage and level actions: buy/select car, buy upgrade, unlock/select level
  net/                   accounts: types.ts (the API, shared with the server), progress.ts (cleaning and merging
                         saves, shared with the server), session.ts (sign-in shared with Matchday), sync.ts (cloud
                         saves), runs.ts (leaderboard runs), api.ts
  telemetry.ts           live rpm, speed and gear for the dashboard
  App.tsx, ui/           menus, HUD, pedals, garage, level select, dashboard, start lights, account, leaderboard
  game/
    createGame.ts        Phaser setup (WebGL, falls back to Canvas)
    scenes/RaceScene.ts  game loop: physics, camera, pickups, damage, bonuses
    world/track.ts       terrain from a seed + coin, fuel and repair layout
    world/chunks.ts      streams 16 m chunks: ground physics, drawn hill, props, pickups
    car/carData.ts       the four cars: CLASS (physics numbers) and BODY (geometry and look)
    car/upgrades.ts      upgrade list, prices, effects, garage stat bars
    car/Car.ts           chassis + wheels + suspension + motor
    car/gearbox.ts       automatic gearbox: rpm, torque curve, shift logic
    car/carDraw.ts       draws a car body and wheels from its data (game and garage)
    car/carArt.ts        turns a car into game textures
    levels.ts            the level list (place, theme, track, price, star goals)
    art/theme.ts         theme packs (sky, background layers, ground, props, gravity, grip)
    art/backdrop.ts      sky, sun/moon, clouds, skylines, mountains, sea, islands (+ level thumbnails)
    art/props.ts         scenery: lamps, buildings, palms, umbrellas, jungle trees, floating islands...
    art/textures.ts      coins, fuel can, toolbox, trees, signs, start lights, particles
    audio/sound.ts       synthesised engine and sound effects
```

### Tuning

- **How each car drives and what it costs:** the `cls` block of each car in `src/game/car/carData.ts`
  (price, torque, top speed, grip, suspension, air control, fuel, health).
- **Upgrade prices and effects:** `upgradeCost` and `applyUpgrades` in `src/game/car/upgrades.ts`.
- **Gears:** `GEAR_RATIOS`, shift points and clutch time in `src/game/car/gearbox.ts`; each car's `idleRpm` and
  `redline` in `carData.ts`.
- **Fuel can and toolbox spacing:** the end of `layout()` in `src/game/world/track.ts`.
- **Levels:** `LEVELS` in `src/game/levels.ts` (track seed, hill height, bumpiness, hill length, price, goals).
- **The look and feel of a place:** the themes in `src/game/art/theme.ts` (colours, layers, props, gravity, grip).

### Adding a level

Add an entry to `LEVELS` in `src/game/levels.ts` with a name, place, one of the themes and track numbers.
To make a new kind of place, add a theme in `theme.ts` (and any new props in `props.ts`).

### Adding a car

Add an entry to `CARS` in `src/game/car/carData.ts`: a class (physics and price) and a body (wheel positions,
collision outline and drawing data). It shows up in the garage automatically. The admin panel will later create
these entries from an uploaded picture instead.

## Roadmap

1. ~~Driving prototype~~
2. ~~Garage: car classes, buying cars, upgrades; themes (city, seaside, desert, jungle, sky) and level select~~
3. ~~Accounts, cloud saves and leaderboards, on the games server shared with Matchday~~. Still to do: continuing a run
   later from where it was left, and moving coins to the server (so they can't be edited on the device).
4. Admin panel: car body editor (upload picture, place wheels, set outline) and level editor.
5. Content (countries and cities), polish, Android/iOS builds with Capacitor.
