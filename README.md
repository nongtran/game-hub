# Nexus Arcade — Offline Static Mini-Games Hub

A 100% static, offline-capable web arcade hub featuring **2D**, **3D (Three.js WebGL)**, **Adventure RPG**, and **Puzzle** mini-games. Requires **zero backend / server-side code** and deploys straight to **GitHub Pages** or **Vercel**.

---

## Key Features

- **100% Offline Ready (PWA)**: Precaches the hub UI, locally vendored Three.js 3D engine (`assets/vendor/three.module.min.js`), Web Audio synthesized SFX, and every game cartridge via `sw.js` — zero external CDN calls.
- **Deploy Anywhere Static**: Relative `./` asset paths + hash routing (`#/`, `#/games`, `#/play/<slug>`), `.nojekyll`, `.github/workflows/deploy-pages.yml`, and `vercel.json` work out of the box at root (`/`) or under a GitHub Pages repository subpath (`/<repo>/`).
- **Landing + Main Games Hub**:
  - Hero showcase with live metrics, featured spotlight bento grid, and category cards.
  - Main catalog with **Category Filter Chips** (`All`, `2D`, `3D`, `Adventure`, `Puzzle`, `Favorites`), **Group by Category** toggle, instant search, sorting, favorites, and recently played history.
  - Theater Game Player stage with real-time score & personal best sync (`HubBridge` postMessage SDK), pause/resume, restart, audio mute, and fullscreen mode.
- **Plug-and-Play Game Management**: Add, update, or remove games with a single CLI command or folder drop.

---

## Built-in Games Lineup

| Game | Slug | Category | Highlights |
| :--- | :--- | :--- | :--- |
| **Neon Snake** | `neon-snake` | `2D` | Classic & Portal-Wrap modes, buffered turns, golden combo orbs, swipe + keyboard |
| **2048 Pulse** | `2048-pulse` | `Puzzle` | Authentic 4×4 tile synthesis, smooth animations, 5-step Undo, endless 2048+ mode |
| **Brick Breaker DX** | `brick-breaker` | `2D` | Multi-stage Arkanoid levels, armored bricks, Multi-Ball / Laser / Wide Paddle capsules |
| **Cyber Runner 3D** | `cyber-runner-3d` | `3D` | Three.js WebGL 3-lane synthwave runner with jump, slide, crystals, and holo-shields |
| **Flappy Cyber** | `flappy-cyber` | `2D` | Precision thruster physics, parallax cyber skyline, moving high-score gates & medals |
| **TetriPulse** | `tetri-pulse` | `Puzzle` | 7-bag tetromino matrix, ghost piece, hold slot, next-3 queue, wall-kicks & combos |
| **Stack Tower 3D** | `stack-tower-3d` | `3D` | Three.js isometric slab stacking with exact overhang shearing, falling physics & streaks |
| **Dungeon of Echoes** | `dungeon-echoes` | `Adventure` | Multi-room procedural dungeon crawler with torchlight, sword & dash combat, relics & bosses |
| **Slope Rush 3D** | `slope-rush-3d` | `3D` | High-speed 3D neon downhill sphere racer with sky gaps, boost pads, shards & red monoliths |
| **Star Blaster 3D** | `star-blaster-3d` | `3D` | 3D space interceptor rail shooter with twin plasma cannons, overdrive cores & asteroid waves |
| **Labyrinth 3D** | `maze-escape-3d` | `3D` | First-person 3D procedural torchlit maze explorer with radar minimap, crystals & warp portals |
| **Cyber Invaders** | `cyber-invaders` | `2D` | Neon Space Invaders waves with destructible bunkers, Mystery UFO power-ups, EMP & Mothership bosses |
| **Neon Pong** | `neon-pong` | `2D` | High-speed 2D cyber paddle duel with spin physics, arena power orbs, 3 AI tiers, 2P Local & Endless Rally |
| **Astro Drift** | `astro-drift` | `2D` | 360° zero-gravity vector Asteroids with Phase Dash, splitting rocks, combo chains & Hunter Saucers |
| **Pulse Chomp** | `pulse-chomp` | `2D` | Neon maze chaser with buffered turns, warp tunnels, Power Cores & 4 distinct AI cyber-ghosts |
| **Sky Bounce** | `sky-bounce` | `2D` | Endless vertical cyber jumper with spring pads, jetpacks, holo-shields, moving ledges & patrol drones |

---

## Quick Start (Local Development)

```bash
# Start zero-dependency local static HTTP server on http://127.0.0.1:4173
npm run dev

# Run full offline static audit & game lifecycle verification suite
npm test
```

---

## Easy Add / Update / Remove Games

Every game lives in its own self-contained folder under `games/<slug>/`:

```text
games/<slug>/
├── game.json     # Metadata, category (2D | 3D | Adventure | Puzzle), controls
├── index.html    # Standalone playable HTML5 game importing ../sdk/hub-bridge.js
└── thumb.svg     # 640×360 vector cover artwork
```

### 1. Add a New Game (1 Command)

```bash
npm run game:add -- space-blaster --title "Space Blaster" --category 2D
```

This scaffolds a playable starter game in `games/space-blaster/` and automatically updates `games/registry.json` and the offline Service Worker cache manifest (`sw-assets.js`).

### 2. Update a Game or Drop In a Custom Folder

Edit files inside `games/<slug>/` (or drop a new folder with `game.json`, `index.html`, and `thumb.svg`), then sync:

```bash
npm run game:sync
npm run game:validate
```

### 3. Remove a Game

```bash
npm run game:remove -- space-blaster
```

### Optional `HubBridge` SDK Integration

Import `../sdk/hub-bridge.js` inside any game to sync live scores, high scores, pause/restart/mute controls, and zero-asset Web Audio SFX with the Hub (while remaining playable standalone):

```js
import { HubBridge } from '../sdk/hub-bridge.js';

const hub = new HubBridge({
  gameId: 'my-game',
  onRestart: () => resetGame(),
  onPauseChange: (paused) => { isPaused = paused; }
});

// Report live score & game over:
hub.reportScore(currentScore);
hub.sfx.pickup();
hub.reportGameOver(finalScore);
```

---

## Publishing to GitHub Pages & Vercel

- **GitHub Pages**: Push to `main`. The included `.github/workflows/deploy-pages.yml` syncs & validates the registry and deploys static pages automatically (`.nojekyll` and relative `./` paths included).
- **Vercel**: Import the repository into Vercel with **Framework Preset: Other** (no build command needed; root directory `.`). `vercel.json` configures proper Service Worker cache headers automatically.
