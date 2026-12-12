#!/usr/bin/env node
/**
 * Nexus Arcade — Game Registry & Offline Cache Manager (`scripts/manage-games.mjs`)
 *
 * Commands:
 *   node scripts/manage-games.mjs sync
 *   node scripts/manage-games.mjs validate
 *   node scripts/manage-games.mjs list
 *   node scripts/manage-games.mjs add <slug> [--title "Game Title"] [--category 2D|3D|Adventure|Puzzle]
 *   node scripts/manage-games.mjs remove <slug>
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const GAMES_DIR = path.join(ROOT, 'games');
const REGISTRY_PATH = path.join(GAMES_DIR, 'registry.json');
const SW_ASSETS_PATH = path.join(ROOT, 'sw-assets.js');

const VALID_CATEGORIES = ['2D', '3D', 'Adventure', 'Puzzle'];
const REQUIRED_FIELDS = ['id', 'title', 'tagline', 'description', 'category', 'entry', 'thumbnail'];

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function walkFilesRelative(dir, baseDir = ROOT) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesRelative(full, baseDir));
    } else if (entry.isFile()) {
      const rel = './' + path.relative(baseDir, full).split(path.sep).join('/');
      results.push(rel);
    }
  }
  return results.sort();
}

function discoverGames() {
  if (!fs.existsSync(GAMES_DIR)) return [];
  const entries = fs.readdirSync(GAMES_DIR, { withFileTypes: true });
  const games = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'sdk' || entry.name.startsWith('.')) continue;
    const manifestFile = path.join(GAMES_DIR, entry.name, 'game.json');
    if (!fs.existsSync(manifestFile)) continue;

    const raw = fs.readFileSync(manifestFile, 'utf8');
    let meta;
    try {
      meta = JSON.parse(raw);
    } catch (err) {
      throw new Error(`Invalid JSON in ${manifestFile}: ${err.message}`);
    }

    if (meta.id !== entry.name) {
      throw new Error(`Game folder '${entry.name}' does not match game.json id '${meta.id}'`);
    }

    for (const field of REQUIRED_FIELDS) {
      if (!meta[field]) {
        throw new Error(`Missing required field '${field}' in games/${entry.name}/game.json`);
      }
    }

    if (!VALID_CATEGORIES.includes(meta.category)) {
      throw new Error(
        `Invalid category '${meta.category}' in games/${entry.name}/game.json. Allowed: ${VALID_CATEGORIES.join(', ')}`
      );
    }

    const entryPath = path.resolve(ROOT, meta.entry.replace(/^\.\//, ''));
    const thumbPath = path.resolve(ROOT, meta.thumbnail.replace(/^\.\//, ''));

    if (!fs.existsSync(entryPath)) {
      throw new Error(`Entry file '${meta.entry}' not found for game '${meta.id}'`);
    }
    if (!fs.existsSync(thumbPath)) {
      throw new Error(`Thumbnail file '${meta.thumbnail}' not found for game '${meta.id}'`);
    }

    games.push({
      order: typeof meta.order === 'number' ? meta.order : 999,
      id: meta.id,
      title: meta.title,
      tagline: meta.tagline,
      description: meta.description,
      category: meta.category,
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      difficulty: meta.difficulty || 'Medium',
      featured: Boolean(meta.featured),
      accentColor: meta.accentColor || '#00f0ff',
      controls: Array.isArray(meta.controls) ? meta.controls : ['Keyboard', 'Touch / Mouse'],
      entry: meta.entry.startsWith('./') ? meta.entry : `./${meta.entry.replace(/^\//, '')}`,
      thumbnail: meta.thumbnail.startsWith('./') ? meta.thumbnail : `./${meta.thumbnail.replace(/^\//, '')}`,
      version: meta.version || '1.0.0'
    });
  }

  games.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  return games;
}

function collectPrecacheAssets() {
  const coreCandidates = [
    './',
    './index.html',
    './manifest.webmanifest',
    './games/registry.json'
  ];

  const assetsFiles = walkFilesRelative(path.join(ROOT, 'assets'));
  const gamesFiles = walkFilesRelative(GAMES_DIR);

  const all = new Set();
  for (const item of coreCandidates) {
    if (item === './' || fs.existsSync(path.resolve(ROOT, item.slice(2)))) {
      all.add(item);
    }
  }
  for (const f of [...assetsFiles, ...gamesFiles]) {
    all.add(f);
  }

  return Array.from(all).sort();
}

function computeContentHash(assetPaths) {
  const hash = crypto.createHash('sha256');
  for (const rel of assetPaths) {
    hash.update(rel);
    if (rel === './') continue;
    const abs = path.resolve(ROOT, rel.slice(2));
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      hash.update(fs.readFileSync(abs));
    }
  }
  return hash.digest('hex').slice(0, 12);
}

function syncRegistry() {
  const games = discoverGames();
  const categories = VALID_CATEGORIES.map((cat) => ({
    id: cat,
    label:
      cat === '2D'
        ? '2D Arcade'
        : cat === '3D'
          ? '3D Worlds'
          : cat === 'Adventure'
            ? 'Adventure'
            : 'Puzzle Classics',
    count: games.filter((g) => g.category === cat).length
  }));

  const registry = {
    hubName: 'Nexus Arcade',
    version: '1.0.0',
    totalGames: games.length,
    categories,
    games
  };

  fs.mkdirSync(GAMES_DIR, { recursive: true });
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(registry, null, 2) + '\n', 'utf8');

  const assets = collectPrecacheAssets();
  const hash = computeContentHash(assets);
  const swAssetsContent = `// Auto-generated by scripts/manage-games.mjs — DO NOT EDIT MANUALLY
self.__NEXUS_CACHE_VERSION__ = 'nexus-arcade-v1-${hash}';
self.__NEXUS_PRECACHE_ASSETS__ = ${JSON.stringify(assets, null, 2)};
`;
  fs.writeFileSync(SW_ASSETS_PATH, swAssetsContent, 'utf8');

  console.log(`Synced ${games.length} game(s) -> games/registry.json`);
  console.log(`Generated offline precache manifest (${assets.length} assets, hash ${hash}) -> sw-assets.js`);
}

function validateAll() {
  const games = discoverGames();
  if (!fs.existsSync(REGISTRY_PATH)) {
    throw new Error('games/registry.json does not exist. Run `npm run game:sync` first.');
  }
  if (!fs.existsSync(SW_ASSETS_PATH)) {
    throw new Error('sw-assets.js does not exist. Run `npm run game:sync` first.');
  }

  const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  const regIds = (registry.games || []).map((g) => g.id).join(',');
  const discIds = games.map((g) => g.id).join(',');
  if (regIds !== discIds) {
    throw new Error(`games/registry.json is out of sync with games/*/game.json (${regIds} vs ${discIds}). Run npm run game:sync.`);
  }

  console.log(`Validation passed: ${games.length} games verified across [${VALID_CATEGORIES.join(', ')}].`);
}

function listGames() {
  const games = discoverGames();
  if (games.length === 0) {
    console.log('No games found in games/*');
    return;
  }
  console.log('ID'.padEnd(20) + 'Category'.padEnd(12) + 'Featured'.padEnd(10) + 'Title');
  console.log('-'.repeat(68));
  for (const g of games) {
    console.log(
      g.id.padEnd(20) + g.category.padEnd(12) + (g.featured ? 'Yes' : 'No').padEnd(10) + g.title
    );
  }
}

function titleFromSlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

function scaffoldNewGame(slug, flags) {
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error('Usage: npm run game:add -- <kebab-slug> [--title "My Game"] [--category 2D|3D|Adventure|Puzzle]');
  }
  const gameDir = path.join(GAMES_DIR, slug);
  if (fs.existsSync(gameDir)) {
    throw new Error(`Game folder already exists: games/${slug}`);
  }

  const category = flags.category || '2D';
  if (!VALID_CATEGORIES.includes(category)) {
    throw new Error(`Invalid category '${category}'. Choose one of: ${VALID_CATEGORIES.join(', ')}`);
  }
  const title = flags.title || titleFromSlug(slug);
  const accent = flags.color || '#22d3ee';

  fs.mkdirSync(gameDir, { recursive: true });

  const meta = {
    id: slug,
    title,
    tagline: flags.tagline || `Fast-paced ${category} mini-game`,
    description:
      flags.description ||
      `${title} is a custom offline-ready ${category} game running natively in Nexus Arcade.`,
    category,
    tags: [category.toLowerCase(), 'arcade', 'offline'],
    difficulty: 'Medium',
    featured: false,
    accentColor: accent,
    controls: ['Arrow Keys / WASD', 'Click / Tap'],
    entry: `./games/${slug}/index.html`,
    thumbnail: `./games/${slug}/thumb.svg`,
    version: '1.0.0'
  };

  const thumbSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#090d16"/>
      <stop offset="100%" stop-color="#131c31"/>
    </linearGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <circle cx="320" cy="165" r="76" fill="none" stroke="${accent}" stroke-width="5" opacity="0.85"/>
  <polygon points="300,132 358,165 300,198" fill="${accent}"/>
  <text x="320" y="292" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="28" font-weight="700" text-anchor="middle">${title}</text>
  <text x="320" y="324" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="15" text-anchor="middle">${category.toUpperCase()} MINI-GAME</text>
</svg>
`;

  const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #090d16;
      color: #f8fafc;
      font-family: system-ui, -apple-system, sans-serif;
      display: grid;
      place-items: center;
      min-height: 100vh;
      overflow: hidden;
      user-select: none;
    }
    canvas {
      background: #0f172a;
      border: 2px solid rgba(34, 211, 238, 0.35);
      border-radius: 14px;
      max-width: 96vw;
      max-height: 92vh;
      touch-action: none;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <canvas id="stage" width="720" height="480" aria-label="${title} game canvas"></canvas>
  <script type="module">
    import { HubBridge } from '../sdk/hub-bridge.js';

    const canvas = document.getElementById('stage');
    const ctx = canvas.getContext('2d');
    let score = 0;
    let orb = { x: 360, y: 240, r: 28, vx: 3.2, vy: 2.6 };

    const hub = new HubBridge({
      gameId: '${slug}',
      onRestart: () => {
        score = 0;
        orb = { x: 360, y: 240, r: 28, vx: 3.2, vy: 2.6 };
        hub.reportScore(0);
      }
    });

    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
      if (Math.hypot(px - orb.x, py - orb.y) <= orb.r + 18) {
        score += 10;
        orb.vx *= -1.06;
        orb.vy *= 1.06;
        hub.sfx.pickup();
        hub.reportScore(score);
      } else {
        hub.sfx.click();
      }
    });

    function loop() {
      if (!hub.paused) {
        orb.x += orb.vx;
        orb.y += orb.vy;
        if (orb.x < orb.r || orb.x > canvas.width - orb.r) orb.vx *= -1;
        if (orb.y < orb.r || orb.y > canvas.height - orb.r) orb.vy *= -1;
      }

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '${accent}';
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText('${title} — Click the Orb! Score: ' + score, 24, 40);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  </script>
</body>
</html>
`;

  fs.writeFileSync(path.join(gameDir, 'game.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(gameDir, 'thumb.svg'), thumbSvg, 'utf8');
  fs.writeFileSync(path.join(gameDir, 'index.html'), indexHtml, 'utf8');

  console.log(`Created new game template in games/${slug}/`);
  syncRegistry();
}

function removeGame(slug) {
  if (!slug) {
    throw new Error('Usage: npm run game:remove -- <slug>');
  }
  const gameDir = path.join(GAMES_DIR, slug);
  if (!fs.existsSync(gameDir) || slug === 'sdk') {
    throw new Error(`Game '${slug}' does not exist in games/`);
  }
  fs.rmSync(gameDir, { recursive: true, force: true });
  console.log(`Removed games/${slug}/`);
  syncRegistry();
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const cmd = positional[0] || 'sync';

try {
  if (cmd === 'sync') syncRegistry();
  else if (cmd === 'validate') validateAll();
  else if (cmd === 'list') listGames();
  else if (cmd === 'add') scaffoldNewGame(positional[1], flags);
  else if (cmd === 'remove') removeGame(positional[1]);
  else {
    console.error(`Unknown command '${cmd}'. Expected: sync | validate | list | add | remove`);
    process.exit(1);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
