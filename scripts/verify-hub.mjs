#!/usr/bin/env node
/**
 * Nexus Arcade — Comprehensive Offline Static & Game Integrity Test Suite (`scripts/verify-hub.mjs`)
 *
 * Verifies:
 * 1. All built-in games across 2D, 3D, Adventure, and Puzzle validate cleanly
 * 2. Zero external runtime CDN dependencies (fonts, scripts, stylesheets, images) for 100% offline play
 * 3. Valid JavaScript syntax across all standalone .js files and inline <script> blocks in all HTML files
 * 4. HubBridge SDK integration across every game
 * 5. Dynamic Add / Update / Remove game CLI lifecycle (`game:add` -> `game:validate` -> `game:remove`)
 * 6. HTTP 200 reachability for every precached asset in `sw-assets.js` + `sw.js`
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  [PASS] ${message}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${message}`);
  }
}

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

function checkJsSyntax(code, label) {
  const tmpFile = path.join(os.tmpdir(), `nexus-syntax-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`);
  try {
    fs.writeFileSync(tmpFile, code, 'utf8');
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
    assert(true, `JS syntax valid: ${label}`);
  } catch (err) {
    assert(false, `JS syntax error in ${label}: ${err.stderr?.toString() || err.message}`);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

async function main() {
  console.log('\n=== 1. Sync & Validate Game Registry ===');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/manage-games.mjs'), 'sync'], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/manage-games.mjs'), 'validate'], { stdio: 'inherit' });

  const registryPath = path.join(ROOT, 'games/registry.json');
  assert(fs.existsSync(registryPath), 'games/registry.json exists');
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));

  const expectedIds = [
    'neon-snake',
    '2048-pulse',
    'brick-breaker',
    'cyber-runner-3d',
    'flappy-cyber',
    'tetri-pulse',
    'stack-tower-3d',
    'dungeon-echoes',
    'slope-rush-3d',
    'star-blaster-3d',
    'maze-escape-3d',
    'cyber-invaders',
    'neon-pong',
    'astro-drift',
    'pulse-chomp',
    'sky-bounce'
  ];

  assert(registry.games.length >= 16, `At least 16 games registered (found ${registry.games.length})`);
  for (const id of expectedIds) {
    assert(registry.games.some((g) => g.id === id), `Famous game '${id}' is registered`);
  }

  for (const cat of ['2D', '3D', 'Adventure', 'Puzzle']) {
    const count = registry.games.filter((g) => g.category === cat).length;
    assert(count >= 1, `Category '${cat}' has ${count} game(s)`);
  }

  console.log('\n=== 2. Offline Static Audit (Zero External Runtime CDNs) ===');
  const checkFiles = [
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'sw.js'),
    ...walkFiles(path.join(ROOT, 'assets')).filter((f) => !f.endsWith('three.module.min.js')),
    ...walkFiles(path.join(ROOT, 'games'))
  ].filter((f) => fs.existsSync(f));

  const externalAssetPatterns = [
    /<script[^>]+src=["']https?:\/\//i,
    /<link[^>]+href=["']https?:\/\//i,
    /@import\s+url\(["']?https?:\/\//i,
    /<img[^>]+src=["']https?:\/\//i,
    /\bfrom\s+["']https?:\/\//i
  ];

  for (const file of checkFiles) {
    const rel = path.relative(ROOT, file);
    const ext = path.extname(file).toLowerCase();
    if (!['.html', '.js', '.mjs', '.css', '.svg'].includes(ext)) continue;
    const content = fs.readFileSync(file, 'utf8');

    const hasExternal = externalAssetPatterns.some((re) => re.test(content));
    assert(!hasExternal, `Offline self-contained (no external CDN URLs): ${rel}`);

    if (ext === '.js' || ext === '.mjs') {
      checkJsSyntax(content, rel);
    } else if (ext === '.html') {
      const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let match;
      let idx = 0;
      while ((match = scriptRegex.exec(content)) !== null) {
        const attrs = match[1] || '';
        const body = match[2] || '';
        if (/\bsrc\s*=/i.test(attrs) || !body.trim()) continue;
        idx++;
        checkJsSyntax(body, `${rel} [inline script #${idx}]`);
      }
    }
  }

  console.log('\n=== 3. Game SDK & Asset Resolution Audit ===');
  for (const game of registry.games) {
    const entryFile = path.resolve(ROOT, game.entry.replace(/^\.\//, ''));
    const html = fs.readFileSync(entryFile, 'utf8');
    const gameDir = path.dirname(entryFile);
    const allGameJs = [
      html,
      ...walkFiles(gameDir)
        .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
        .map((f) => fs.readFileSync(f, 'utf8'))
    ].join('\n');

    assert(/HubBridge/.test(allGameJs), `Game '${game.id}' integrates HubBridge SDK`);
    assert(/reportScore|reportGameOver/.test(allGameJs), `Game '${game.id}' reports live score to Hub`);
    if (game.category === '3D') {
      assert(/three\.module\.min\.js/.test(allGameJs), `3D Game '${game.id}' uses locally vendored Three.js`);
    }
  }

  console.log('\n=== 4. Easy Add / Remove Game CLI Lifecycle Test ===');
  const tempSlug = 'temp-verify-arcade';
  execFileSync(
    process.execPath,
    [path.join(ROOT, 'scripts/manage-games.mjs'), 'add', tempSlug, '--title', 'Temp Verify Arcade', '--category', '2D'],
    { stdio: 'pipe' }
  );
  const regAfterAdd = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  assert(
    regAfterAdd.games.some((g) => g.id === tempSlug),
    `CLI 'game:add' scaffolded and registered '${tempSlug}' (${regAfterAdd.totalGames} total)`
  );

  execFileSync(process.execPath, [path.join(ROOT, 'scripts/manage-games.mjs'), 'remove', tempSlug], {
    stdio: 'pipe'
  });
  const regAfterRemove = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  assert(
    !regAfterRemove.games.some((g) => g.id === tempSlug) && regAfterRemove.totalGames === registry.totalGames,
    `CLI 'game:remove' cleanly removed '${tempSlug}' and restored registry (${regAfterRemove.totalGames} total)`
  );

  console.log('\n=== 5. Offline Service Worker Precache HTTP Reachability ===');
  assert(fs.existsSync(path.join(ROOT, 'sw.js')), 'Root Service Worker sw.js exists');
  assert(fs.existsSync(path.join(ROOT, 'manifest.webmanifest')), 'PWA manifest.webmanifest exists');
  assert(fs.existsSync(path.join(ROOT, '.nojekyll')), 'GitHub Pages .nojekyll exists');
  assert(fs.existsSync(path.join(ROOT, 'vercel.json')), 'Vercel vercel.json exists');

  const swAssetsRaw = fs.readFileSync(path.join(ROOT, 'sw-assets.js'), 'utf8');
  const sandbox = {};
  new Function('self', swAssetsRaw)(sandbox);
  const precacheList = sandbox.__NEXUS_PRECACHE_ASSETS__ || [];
  assert(precacheList.length >= 25, `Service Worker precache manifest lists ${precacheList.length} assets`);

  // Start ephemeral static server and verify every precached URL returns HTTP 200
  const MIME = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml'
  };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const full = path.join(ROOT, p);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  let httpOkCount = 0;
  for (const relUrl of [...precacheList, './sw.js']) {
    const clean = relUrl.replace(/^\.\//, '/');
    const res = await fetch(`http://127.0.0.1:${port}${clean}`);
    if (res.status === 200) {
      httpOkCount++;
    } else {
      assert(false, `HTTP ${res.status} for precached asset ${relUrl}`);
    }
  }
  srv.close();
  assert(
    httpOkCount === precacheList.length + 1,
    `All ${httpOkCount}/${precacheList.length + 1} precached offline assets + sw.js returned HTTP 200`
  );

  console.log(`\n========================================`);
  console.log(`Verification Summary: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
