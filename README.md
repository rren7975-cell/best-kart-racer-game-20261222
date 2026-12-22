# NEON DRIFT GP — Kart Chaos

[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/rren7975-cell/best-kart-racer-game-20261222/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/rren7975-cell/best-kart-racer-game-20261222/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

A neon kart racer that runs entirely in your browser — no download, no
account, no network. **8 karts, 3 themed tracks, drift-to-boost,
item warfare, and a 3-race Grand Prix cup** with championship points.

![Menu](screenshots/01-menu.jpg)

## The tracks

| Track | Character |
|---|---|
| 🌇 **Sunset Skyway** | Neon causeway over a dusk ocean — long sweepers, honest speed, palms and billboards |
| 🛕 **Temple of Boost** | Jungle ruins — hairpins between pillars, torches, statues, boost pads in the stone |
| 🌋 **Magma Meltdown** | Caldera rim at midnight — lava glow, crystals, blind crests, no mercy |

Each is a closed pseudo-3D circuit of ~1,500 segments with hills,
banked-feel curves, rumble strips, fog, parallax ridges and a
scanline-cut retro sun. Races are **3 laps, about 1:40** against
seven named rivals (VEX, MOMO, PIXL, ROOK, SABLE, JUNO, BISCUIT)
with distinct liveries, skill levels, racing lines and gentle
rubber-banding that keeps the pack honest but beatable.

![Sunset Skyway](screenshots/02-skyway-race.jpg)

## How to play

Open `game/index.html` in any modern browser (works from `file://`).

- **←→ / A D** steer · **↑ / W** gas · **↓ / S** brake
- **SHIFT** drift — hold through a corner to charge blue → yellow →
  pink sparks, release for a **Mini / Super / Ultra Mini-Turbo**
- **SPACE** use item · **P** pause · **M** mute · touch pads on mobile
- **ENTER** on the menu starts the Grand Prix; click a track card
  (or 1/2/3) for a single race

### Items — position-aware odds, real counterplay

Drive through a glowing **? box**: leaders roll defence (🛢️ oil,
🛡️ bubble shield, 🔥 turbo), the midfield gets 🚀 homing missiles,
and tail-enders get comeback tools (⭐ Super Star: invincible,
flatten anyone you touch). Missiles visibly chase their target,
oil waits on the tarmac, shields pop with a banner when they save
you. Cyan **boost pads** reward the brave line.

![Temple of Boost](screenshots/03-temple-race.jpg)

## Racecraft & polish

- Live HUD: position, lap, race clock, best/last lap, speedometer,
  item slot with roulette spin, drift charge bar, full 8-kart
  standings ticker and a **live minimap** with every kart as a dot
- Overtake callouts, final-lap bell, countdown lights, spin-outs,
  kart-to-kart contact, off-road slowdown, speed lines and
  screen shake under boost
- Podium ceremony with confetti, full results table, cup points
  (15-12-10-8-6-4-2-1) across all three tracks, and a persistent
  best lap per track in `localStorage`
- Fully synthesized WebAudio: engine hum that tracks speed, drift
  hiss, item jingles, missile whoosh, shield pop, lap bell and a
  podium fanfare — zero audio files

![Podium](screenshots/04-podium.jpg)

## Under the hood

Pure race logic (track building, kart physics, drift tiers, item
odds, AI pacing, standings) lives in `game/src/logic.js` with no
DOM, and `tests/logic.test.mjs` drives **648 assertions** including
full simulated 3-lap races on all three tracks:
`node tests/logic.test.mjs`.

MIT licensed. Built for the make.fun kart-racer bounty.
