/**
 * Nexus Arcade — Main Hub Controller (`assets/js/app.js`)
 *
 * Offline-first, zero-dependency static ES module powering:
 * - Hash routing (`#/`, `#/games`, `#/play/<slug>`) for GitHub Pages & Vercel compatibility
 * - Same-document View Transitions with programmatic accessibility focus routing
 * - Category filtering, Group-by-Category view mode, instant search, and sorting
 * - Game Arena iframe lifecycle & `HubBridge` postMessage telemetry (live score, personal best, pause, restart, mute)
 * - Persistent localStorage stats (high scores, favorites, play counts, recently played, theme override)
 * - Native `<dialog closedby="any">` light-dismiss fallback & Service Worker offline status
 */

const CATEGORY_META = {
  '2D': {
    label: '2D Arcade',
    subtitle: 'High-velocity reflex classics, brick breakers, and pixel-tight movement.'
  },
  '3D': {
    label: '3D Worlds',
    subtitle: 'Real-time Three.js WebGL arenas, spatial depth runners, and isometric physics.'
  },
  Adventure: {
    label: 'Adventure',
    subtitle: 'Multi-room dungeon delves, real-time sword & dash combat, relics, and boss guardians.'
  },
  Puzzle: {
    label: 'Puzzle Classics',
    subtitle: 'Iconic tile synthesis, falling-block matrix mastery, and chain-reaction logic.'
  }
};

const state = {
  games: [],
  categories: [],
  filterCategory: 'All',
  viewMode: 'grid', // 'grid' | 'grouped'
  searchQuery: '',
  sortBy: 'featured',
  activeGameId: null,
  isPaused: false,
  isMuted: readStorage('nexus:muted', '0') === '1',
  favorites: new Set(readJsonStorage('nexus:favorites', [])),
  recentIds: readJsonStorage('nexus:recent', []),
  swReady: false
};

/* ==========================================================================
   Safe Storage Helpers
   ========================================================================== */

function readStorage(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function getHighScore(gameId) {
  return Math.max(0, Math.floor(Number(readStorage(`nexus:highscore:${gameId}`, '0')) || 0));
}

function setHighScore(gameId, score) {
  const clean = Math.max(0, Math.floor(Number(score) || 0));
  const current = getHighScore(gameId);
  if (clean > current) {
    writeStorage(`nexus:highscore:${gameId}`, clean);
    return true;
  }
  return false;
}

function getPlayCount(gameId) {
  return Math.max(0, Math.floor(Number(readStorage(`nexus:plays:${gameId}`, '0')) || 0));
}

function incrementPlayCount(gameId) {
  const next = getPlayCount(gameId) + 1;
  writeStorage(`nexus:plays:${gameId}`, next);
  return next;
}

function recordRecentGame(gameId) {
  state.recentIds = [gameId, ...state.recentIds.filter((id) => id !== gameId)].slice(0, 6);
  writeStorage('nexus:recent', JSON.stringify(state.recentIds));
}

function toggleFavorite(gameId) {
  if (state.favorites.has(gameId)) {
    state.favorites.delete(gameId);
  } else {
    state.favorites.add(gameId);
  }
  writeStorage('nexus:favorites', JSON.stringify(Array.from(state.favorites)));
  refreshStatsAndCounts();
  renderFeatured();
  renderRecent();
  renderCatalog();
  syncPlayerFavoriteButton();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatScore(num) {
  return Number(num || 0).toLocaleString('en-US');
}

/* ==========================================================================
   DOM References
   ========================================================================== */

const dom = {
  homeView: document.getElementById('home-view'),
  playerView: document.getElementById('player-view'),
  heroHeading: document.getElementById('hero-heading'),
  catalogSection: document.getElementById('catalog-section'),
  catalogHeading: document.getElementById('catalog-heading'),
  catalogStatus: document.getElementById('catalog-status'),
  catalogMount: document.getElementById('catalog-mount'),
  featuredGrid: document.getElementById('featured-bento-grid'),
  recentSection: document.getElementById('recent-section'),
  recentStrip: document.getElementById('recent-games-strip'),
  clearRecentBtn: document.getElementById('clear-recent-btn'),
  metricTotalGames: document.getElementById('metric-total-games'),
  metricRecordsCount: document.getElementById('metric-records-count'),
  headerRecordsText: document.getElementById('header-records-text'),
  headerStatsPill: document.getElementById('header-stats-pill'),
  offlinePill: document.getElementById('offline-status-pill'),
  offlineText: document.getElementById('offline-status-text'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  heroPlayFeaturedBtn: document.getElementById('hero-play-featured-btn'),
  heroRandomBtn: document.getElementById('hero-random-game-btn'),
  modeGridBtn: document.getElementById('mode-grid-btn'),
  modeGroupedBtn: document.getElementById('mode-grouped-btn'),
  searchInput: document.getElementById('game-search'),
  clearSearchBtn: document.getElementById('clear-search-btn'),
  sortSelect: document.getElementById('game-sort'),
  manageDialog: document.getElementById('manage-games-dialog'),
  openManageBtn: document.getElementById('open-manage-games-btn'),
  footerManageBtn: document.getElementById('footer-manage-games-btn'),

  // Player View
  playerBackBtn: document.getElementById('player-back-btn'),
  playerTitle: document.getElementById('player-game-title'),
  playerCategoryBadge: document.getElementById('player-category-badge'),
  playerLiveScore: document.getElementById('player-live-score'),
  playerBestScore: document.getElementById('player-best-score'),
  playerNewRecord: document.getElementById('player-new-record'),
  playerPauseBtn: document.getElementById('player-pause-btn'),
  playerPauseLabel: document.getElementById('player-pause-label'),
  playerRestartBtn: document.getElementById('player-restart-btn'),
  playerMuteBtn: document.getElementById('player-mute-btn'),
  playerMuteLabel: document.getElementById('player-mute-label'),
  playerFavBtn: document.getElementById('player-fav-btn'),
  playerStandaloneLink: document.getElementById('player-standalone-link'),
  playerFullscreenBtn: document.getElementById('player-fullscreen-btn'),
  stageContainer: document.getElementById('player-stage-container'),
  stageLoader: document.getElementById('stage-loader'),
  gameFrame: document.getElementById('game-frame'),
  playerDifficulty: document.getElementById('player-difficulty'),
  playerVersion: document.getElementById('player-version'),
  playerDescription: document.getElementById('player-description'),
  playerTagsList: document.getElementById('player-tags-list'),
  playerControlsList: document.getElementById('player-controls-list'),
  relatedGrid: document.getElementById('related-games-grid')
};

/* ==========================================================================
   Card HTML Builders (Following Modern Web Guidance `card`)
   ========================================================================== */

function createGameCardHtml(game) {
  const isFav = state.favorites.has(game.id);
  const bestScore = getHighScore(game.id);
  const controlsPreview = (game.controls || []).slice(0, 2);

  return `
    <article class="game-card" style="--card-accent: ${escapeHtml(game.accentColor || '#22d3ee')}">
      <img
        src="${escapeHtml(game.thumbnail)}"
        alt="${escapeHtml(game.title)} cover art"
        width="640"
        height="360"
        loading="lazy"
      >
      <header class="game-card-header">
        <div class="game-card-topline">
          <div class="game-card-badges">
            <span class="badge badge-category" data-cat="${escapeHtml(game.category)}">${escapeHtml(game.category)}</span>
            <span class="badge badge-difficulty">${escapeHtml(game.difficulty || 'Medium')}</span>
            ${game.featured ? '<span class="badge badge-featured">Featured</span>' : ''}
          </div>
          <button
            type="button"
            class="fav-btn"
            data-fav-id="${escapeHtml(game.id)}"
            aria-pressed="${isFav ? 'true' : 'false'}"
            aria-label="${isFav ? 'Remove' : 'Add'} ${escapeHtml(game.title)} ${isFav ? 'from' : 'to'} favorites"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 16.8s-6.2-3.9-6.2-8.4a3.6 3.6 0 0 1 6.2-2.4 3.6 3.6 0 0 1 6.2 2.4c0 4.5-6.2 8.4-6.2 8.4Z"/>
            </svg>
          </button>
        </div>
        <h3>
          <a class="card-link" href="#/play/${encodeURIComponent(game.id)}">${escapeHtml(game.title)}</a>
        </h3>
      </header>
      <div class="game-card-body">
        <p class="game-tagline">${escapeHtml(game.tagline)}</p>
        <ul class="control-pills" aria-label="Controls">
          ${controlsPreview.map((ctrl) => `<li class="control-pill">${escapeHtml(ctrl)}</li>`).join('')}
        </ul>
      </div>
      <footer class="game-card-footer">
        <span class="best-score-pill ${bestScore > 0 ? 'has-record' : ''}">
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6 3h8v4a4 4 0 0 1-8 0V3Z"/>
            <path d="M10 11v4M7 17h6"/>
          </svg>
          <span>${bestScore > 0 ? `Best: ${formatScore(bestScore)}` : 'No record yet'}</span>
        </span>
        <span class="card-play-cue">
          <span>Play Now</span>
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 10h10M11 6l4 4-4 4"/>
          </svg>
        </span>
      </footer>
    </article>
  `;
}

/* ==========================================================================
   Rendering Functions
   ========================================================================== */

function refreshStatsAndCounts() {
  const total = state.games.length;
  const recordsSet = state.games.filter((g) => getHighScore(g.id) > 0).length;

  dom.metricTotalGames.textContent = String(total);
  dom.metricRecordsCount.textContent = String(recordsSet);
  dom.headerRecordsText.textContent = `${recordsSet} Record${recordsSet === 1 ? '' : 's'}`;

  const counts = {
    All: total,
    '2D': 0,
    '3D': 0,
    Adventure: 0,
    Puzzle: 0,
    Favorites: 0
  };

  for (const g of state.games) {
    if (counts[g.category] !== undefined) counts[g.category]++;
    if (state.favorites.has(g.id)) counts.Favorites++;
  }

  for (const [cat, count] of Object.entries(counts)) {
    const chipCount = document.querySelector(`[data-chip-count="${cat}"]`);
    if (chipCount) chipCount.textContent = String(count);

    const cardCount = document.querySelector(`[data-cat-count="${cat}"]`);
    if (cardCount) cardCount.textContent = `${count} Game${count === 1 ? '' : 's'}`;
  }
}

function renderFeatured() {
  const featured = state.games.filter((g) => g.featured);
  const list = featured.length > 0 ? featured : state.games.slice(0, 4);
  dom.featuredGrid.innerHTML = list.map(createGameCardHtml).join('');
}

function renderRecent() {
  const recentGames = state.recentIds
    .map((id) => state.games.find((g) => g.id === id))
    .filter(Boolean);

  if (recentGames.length === 0) {
    dom.recentSection.hidden = true;
    dom.recentStrip.innerHTML = '';
    return;
  }

  dom.recentSection.hidden = false;
  dom.recentStrip.innerHTML = recentGames
    .map((game) => {
      const best = getHighScore(game.id);
      return `
        <article class="recent-card">
          <img src="${escapeHtml(game.thumbnail)}" alt="" width="184" height="104" loading="lazy">
          <div class="recent-card-info">
            <h3><a class="card-link" href="#/play/${encodeURIComponent(game.id)}">${escapeHtml(game.title)}</a></h3>
            <div class="recent-card-meta">
              <span>${escapeHtml(game.category)}</span>
              <span aria-hidden="true">·</span>
              <span>${best > 0 ? `Best ${formatScore(best)}` : 'Resume'}</span>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function getFilteredAndSortedGames() {
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = state.games.filter((game) => {
    if (state.filterCategory === 'Favorites') {
      if (!state.favorites.has(game.id)) return false;
    } else if (state.filterCategory !== 'All') {
      if (game.category !== state.filterCategory) return false;
    }

    if (!q) return true;
    const haystack = [
      game.title,
      game.tagline,
      game.description,
      game.category,
      ...(game.tags || [])
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (state.sortBy === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (state.sortBy === 'most-played') {
      return getPlayCount(b.id) - getPlayCount(a.id) || a.order - b.order;
    }
    if (state.sortBy === 'highest-score') {
      return getHighScore(b.id) - getHighScore(a.id) || a.order - b.order;
    }
    // Default: featured first, then manifest order
    return Number(b.featured) - Number(a.featured) || a.order - b.order;
  });

  return sorted;
}

function renderCatalog() {
  // Sync toolbar active states
  document.querySelectorAll('.filter-chip[data-filter-cat]').forEach((btn) => {
    const active = btn.dataset.filterCat === state.filterCategory;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  document.querySelectorAll('.nav-cat-btn[data-jump-category]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.jumpCategory === state.filterCategory && state.activeGameId === null);
  });

  dom.modeGridBtn.setAttribute('aria-pressed', state.viewMode === 'grid' ? 'true' : 'false');
  dom.modeGroupedBtn.setAttribute('aria-pressed', state.viewMode === 'grouped' ? 'true' : 'false');
  dom.clearSearchBtn.hidden = state.searchQuery.length === 0;

  const matching = getFilteredAndSortedGames();
  const catSuffix = state.filterCategory === 'All' ? '' : ` in ${state.filterCategory}`;
  dom.catalogStatus.textContent = `Showing ${matching.length} of ${state.games.length} game${state.games.length === 1 ? '' : 's'}${catSuffix}`;

  if (matching.length === 0) {
    dom.catalogMount.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7"/>
          <path d="m20 20-3.5-3.5M8.5 11h5"/>
        </svg>
        <h3>No matching games found</h3>
        <p>Try clearing your search filter or switching back to all arcade categories.</p>
        <button type="button" class="btn btn-ghost" id="reset-filters-btn">Reset All Filters</button>
      </div>
    `;
    document.getElementById('reset-filters-btn')?.addEventListener('click', () => {
      state.filterCategory = 'All';
      state.searchQuery = '';
      dom.searchInput.value = '';
      renderCatalog();
    });
    return;
  }

  if (state.viewMode === 'grouped') {
    const categoryOrder = ['2D', '3D', 'Adventure', 'Puzzle'];
    const sectionsHtml = categoryOrder
      .map((cat) => {
        const groupGames = matching.filter((g) => g.category === cat);
        if (groupGames.length === 0) return '';
        const meta = CATEGORY_META[cat] || { label: cat, subtitle: '' };
        return `
          <div class="category-group-block" data-group-category="${escapeHtml(cat)}">
            <div class="category-group-header">
              <div>
                <div class="category-group-title-wrap">
                  <span class="badge badge-category" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</span>
                  <h3>${escapeHtml(meta.label)}</h3>
                </div>
                <p class="category-group-sub">${escapeHtml(meta.subtitle)}</p>
              </div>
              <span class="catalog-status">${groupGames.length} Game${groupGames.length === 1 ? '' : 's'}</span>
            </div>
            <div class="games-grid">
              ${groupGames.map(createGameCardHtml).join('')}
            </div>
          </div>
        `;
      })
      .filter(Boolean)
      .join('');

    dom.catalogMount.innerHTML = sectionsHtml;
  } else {
    dom.catalogMount.innerHTML = `
      <div class="games-grid">
        ${matching.map(createGameCardHtml).join('')}
      </div>
    `;
  }
}

/* ==========================================================================
   Game Player Arena & HubBridge Messaging
   ========================================================================== */

function postToGame(type, payload = {}) {
  const win = dom.gameFrame?.contentWindow;
  if (!win) return;
  try {
    win.postMessage({ source: 'nexus-hub', type, ...payload }, '*');
  } catch {
    // Ignore frame post errors before ready
  }
}

function focusGameFrame() {
  try {
    dom.gameFrame?.focus();
    dom.gameFrame?.contentWindow?.focus();
  } catch {
    // Ignore
  }
}

function syncMuteUI() {
  const muted = state.isMuted;
  dom.playerMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  dom.playerMuteBtn.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
  dom.playerMuteLabel.textContent = muted ? 'Muted' : 'Audio';
  const iconUnmuted = dom.playerMuteBtn.querySelector('.icon-unmuted');
  const iconMuted = dom.playerMuteBtn.querySelector('.icon-muted');
  if (iconUnmuted) iconUnmuted.hidden = muted;
  if (iconMuted) iconMuted.hidden = !muted;
}

function syncPauseUI() {
  const paused = state.isPaused;
  dom.playerPauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
  dom.playerPauseBtn.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game');
  dom.playerPauseLabel.textContent = paused ? 'Resume' : 'Pause';
  const iconPause = dom.playerPauseBtn.querySelector('.icon-pause');
  const iconPlay = dom.playerPauseBtn.querySelector('.icon-play');
  if (iconPause) iconPause.hidden = paused;
  if (iconPlay) iconPlay.hidden = !paused;
}

function syncPlayerFavoriteButton() {
  if (!state.activeGameId) return;
  const isFav = state.favorites.has(state.activeGameId);
  const game = state.games.find((g) => g.id === state.activeGameId);
  dom.playerFavBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
  dom.playerFavBtn.setAttribute(
    'aria-label',
    `${isFav ? 'Remove' : 'Add'} ${game ? game.title : 'game'} ${isFav ? 'from' : 'to'} favorites`
  );
}

function openGamePlayer(game) {
  const isSameGame = state.activeGameId === game.id && !dom.playerView.hidden;
  state.activeGameId = game.id;
  state.isPaused = false;
  syncPauseUI();
  syncMuteUI();

  incrementPlayCount(game.id);
  recordRecentGame(game.id);
  refreshStatsAndCounts();
  renderRecent();
  renderCatalog();

  dom.playerTitle.textContent = game.title;
  dom.playerCategoryBadge.textContent = game.category;
  dom.playerCategoryBadge.dataset.cat = game.category;
  dom.playerLiveScore.textContent = '0';
  dom.playerBestScore.textContent = formatScore(getHighScore(game.id));
  dom.playerNewRecord.hidden = true;
  dom.playerStandaloneLink.href = game.entry;
  dom.stageContainer.style.setProperty('--stage-accent', game.accentColor || '#22d3ee');

  dom.playerDifficulty.textContent = game.difficulty || 'Medium';
  dom.playerVersion.textContent = `v${game.version || '1.0.0'}`;
  dom.playerDescription.textContent = game.description || game.tagline || '';
  dom.playerTagsList.innerHTML = (game.tags || [])
    .map((tag) => `<span class="tag-pill">#${escapeHtml(tag)}</span>`)
    .join('');
  dom.playerControlsList.innerHTML = (game.controls || ['Keyboard', 'Touch / Mouse'])
    .map((ctrl) => `<li>${escapeHtml(ctrl)}</li>`)
    .join('');

  syncPlayerFavoriteButton();

  // Related games: prioritize same category, then featured
  const related = [
    ...state.games.filter((g) => g.id !== game.id && g.category === game.category),
    ...state.games.filter((g) => g.id !== game.id && g.category !== game.category)
  ].slice(0, 4);
  dom.relatedGrid.innerHTML = related.map(createGameCardHtml).join('');

  if (!isSameGame) {
    dom.stageLoader.hidden = false;
    dom.gameFrame.title = `${game.title} Interactive Stage`;
    dom.gameFrame.src = game.entry;
  }

  transitionViews(() => {
    dom.homeView.hidden = true;
    dom.playerView.hidden = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, dom.playerTitle);
}

function closeGamePlayer(focusTarget = dom.catalogHeading) {
  if (dom.gameFrame.src && !dom.gameFrame.src.endsWith('about:blank')) {
    dom.gameFrame.src = 'about:blank';
  }
  state.activeGameId = null;
  state.isPaused = false;

  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }

  transitionViews(() => {
    dom.playerView.hidden = true;
    dom.homeView.hidden = false;
  }, focusTarget);
}

function transitionViews(domMutationFn, focusElement) {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || prefersReduced) {
    domMutationFn();
    focusElement?.focus({ preventScroll: true });
    return;
  }

  const vt = document.startViewTransition(() => {
    domMutationFn();
  });
  vt.finished.finally(() => {
    focusElement?.focus({ preventScroll: true });
  });
}

/* ==========================================================================
   Hash Router (`#/`, `#/games`, `#/play/<id>`)
   ========================================================================== */

function updateHeaderNavHighlight(routeName) {
  document.querySelectorAll('.nav-link[data-nav]').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.nav === routeName);
  });
}

function handleRoute() {
  const rawHash = window.location.hash || '#/';
  const [pathPart, queryPart] = rawHash.slice(1).split('?');
  const params = new URLSearchParams(queryPart || '');

  if (pathPart.startsWith('/play/')) {
    const slug = decodeURIComponent(pathPart.slice('/play/'.length)).trim();
    const targetGame = state.games.find((g) => g.id === slug);
    if (targetGame) {
      updateHeaderNavHighlight('');
      openGamePlayer(targetGame);
      return;
    }
  }

  // Leaving player view if open
  const wasInPlayer = !dom.playerView.hidden;

  if (params.has('cat')) {
    const cat = params.get('cat');
    if (['All', '2D', '3D', 'Adventure', 'Puzzle', 'Favorites'].includes(cat)) {
      state.filterCategory = cat;
    }
  }
  if (params.has('view')) {
    const v = params.get('view');
    if (v === 'grid' || v === 'grouped') state.viewMode = v;
  }

  renderCatalog();

  if (pathPart === '/games') {
    updateHeaderNavHighlight('games');
    if (wasInPlayer) {
      closeGamePlayer(dom.catalogHeading);
    }
    requestAnimationFrame(() => {
      dom.catalogSection.scrollIntoView({ behavior: wasInPlayer ? 'instant' : 'smooth', block: 'start' });
    });
  } else {
    updateHeaderNavHighlight('home');
    if (wasInPlayer) {
      closeGamePlayer(dom.heroHeading);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
}

/* ==========================================================================
   Theme Toggle (Modern Web Guidance `dark-mode-toggle`)
   ========================================================================== */

function getRenderedScheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const current = meta?.content || 'light dark';
  if (current === 'dark' || current === 'light') return current;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function toggleColorScheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (!meta) return;

  const rendered = getRenderedScheme();
  const target = rendered === 'dark' ? 'light' : 'dark';
  const systemScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  if (target === systemScheme) {
    removeStorage('color-scheme');
    meta.content = 'light dark';
  } else {
    writeStorage('color-scheme', target);
    meta.content = target;
  }
}

/* ==========================================================================
   Native `<dialog>` Light-Dismiss Fallback (Safari / Older Browsers)
   ========================================================================== */

function initDialogSupport(dialog) {
  if (!dialog) return;

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = e.target === dialog && isOutside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && e.target === dialog && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }
}

/* ==========================================================================
   Ambient Hero Cyber-Grid Canvas (Respects `prefers-reduced-motion`)
   ========================================================================== */

function initHeroCanvas() {
  const canvas = document.getElementById('hero-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 0;
  let nodes = [];

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, Math.floor(rect.width));
    height = Math.max(260, Math.floor(rect.height));
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.min(34, Math.max(16, Math.floor(width / 42)));
    nodes = Array.from({ length: count }, (_, i) => ({
      x: ((i * 97) % width),
      y: ((i * 53) % height),
      vx: ((i % 2 === 0 ? 1 : -1) * (0.22 + (i % 5) * 0.06)),
      vy: ((i % 3 === 0 ? 1 : -1) * (0.16 + (i % 4) * 0.05)),
      r: 1.6 + (i % 3) * 0.8
    }));
    drawFrame();
  }

  function drawFrame() {
    ctx.clearRect(0, 0, width, height);
    const isDark = getRenderedScheme() === 'dark';
    const gridStroke = isDark ? 'rgba(34, 211, 238, 0.08)' : 'rgba(2, 132, 199, 0.09)';
    const dotColor = isDark ? 'rgba(34, 211, 238, 0.6)' : 'rgba(3, 105, 161, 0.45)';
    const linkColor = isDark ? 'rgba(167, 139, 250, 0.16)' : 'rgba(91, 33, 182, 0.12)';

    // Subtle perspective grid lines
    const step = 48;
    ctx.strokeStyle = gridStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Connect nearby floating nodes
    ctx.strokeStyle = linkColor;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < 135) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    ctx.fillStyle = dotColor;
    for (const n of nodes) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function tick() {
    if (!reducedMotionQuery.matches && !document.hidden && dom.playerView.hidden) {
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0) n.x = width;
        if (n.x > width) n.x = 0;
        if (n.y < 0) n.y = height;
        if (n.y > height) n.y = 0;
      }
      drawFrame();
    }
    requestAnimationFrame(tick);
  }

  window.addEventListener('resize', resize);
  resize();
  if (!reducedMotionQuery.matches) {
    requestAnimationFrame(tick);
  }
}

/* ==========================================================================
   Offline PWA & Service Worker Registration
   ========================================================================== */

function updateOfflineIndicator() {
  if (!navigator.onLine) {
    dom.offlinePill.dataset.status = 'offline';
    dom.offlineText.textContent = 'Offline Mode';
  } else if (state.swReady) {
    dom.offlinePill.dataset.status = 'ready';
    dom.offlineText.textContent = 'Offline Ready';
  } else {
    dom.offlinePill.dataset.status = 'checking';
    dom.offlineText.textContent = 'Static Hub';
  }
}

function initServiceWorker() {
  window.addEventListener('online', updateOfflineIndicator);
  window.addEventListener('offline', updateOfflineIndicator);
  updateOfflineIndicator();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        if (reg.active || navigator.serviceWorker.controller) {
          state.swReady = true;
          updateOfflineIndicator();
        }
        navigator.serviceWorker.ready.then(() => {
          state.swReady = true;
          updateOfflineIndicator();
        });
      } catch {
        // Graceful fallback in environments without SW (e.g. file:// protocol)
        updateOfflineIndicator();
      }
    });
  }
}

/* ==========================================================================
   Event Listeners & Bootstrap
   ========================================================================== */

function bindEvents() {
  window.addEventListener('hashchange', handleRoute);

  // Sync theme changes across tabs
  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = e.newValue || 'light dark';
    }
  });

  dom.themeToggleBtn.addEventListener('click', toggleColorScheme);

  // Manage Games Dialog
  initDialogSupport(dom.manageDialog);
  const openManageDialog = () => dom.manageDialog?.showModal();
  dom.openManageBtn?.addEventListener('click', openManageDialog);
  dom.footerManageBtn?.addEventListener('click', openManageDialog);

  // Copy CLI button inside dialog
  dom.manageDialog?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.copy-cmd-btn[data-copy]');
    if (!btn) return;
    const cmd = btn.dataset.copy;
    try {
      await navigator.clipboard.writeText(cmd);
      const prev = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = prev;
      }, 1400);
    } catch {
      btn.textContent = 'Press Ctrl+C';
    }
  });

  // Delegated Favorite Heart clicks on any game card
  document.addEventListener('click', (e) => {
    const favBtn = e.target.closest('.fav-btn[data-fav-id]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleFavorite(favBtn.dataset.favId);
    }
  });

  // Quick category buttons in navbar & Browse by Category showcase cards
  document.querySelectorAll('[data-jump-category], [data-select-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.jumpCategory || btn.dataset.selectCategory;
      state.filterCategory = cat;
      state.viewMode = 'grid';
      if (!dom.playerView.hidden) {
        window.location.hash = `#/games?cat=${encodeURIComponent(cat)}`;
      } else {
        if (window.location.hash !== '#/games') {
          history.replaceState(null, '', '#/games');
        }
        updateHeaderNavHighlight('games');
        renderCatalog();
        dom.catalogSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // Header records pill -> jump to catalog sorted by highest score
  dom.headerStatsPill.addEventListener('click', () => {
    state.filterCategory = 'All';
    state.sortBy = 'highest-score';
    dom.sortSelect.value = 'highest-score';
    if (!dom.playerView.hidden) {
      window.location.hash = '#/games';
    } else {
      renderCatalog();
      dom.catalogSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // Hero CTAs
  dom.heroPlayFeaturedBtn.addEventListener('click', () => {
    const featured = state.games.find((g) => g.featured) || state.games[0];
    if (featured) window.location.hash = `#/play/${encodeURIComponent(featured.id)}`;
  });

  dom.heroRandomBtn.addEventListener('click', () => {
    if (state.games.length === 0) return;
    const pick = state.games[Math.floor(Math.random() * state.games.length)];
    window.location.hash = `#/play/${encodeURIComponent(pick.id)}`;
  });

  // Clear recently played
  dom.clearRecentBtn.addEventListener('click', () => {
    state.recentIds = [];
    removeStorage('nexus:recent');
    renderRecent();
  });

  // Filter chips
  document.querySelectorAll('.filter-chip[data-filter-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.filterCategory = chip.dataset.filterCat;
      renderCatalog();
    });
  });

  // View mode switcher (Filter Grid vs Group by Category)
  dom.modeGridBtn.addEventListener('click', () => {
    state.viewMode = 'grid';
    renderCatalog();
  });

  dom.modeGroupedBtn.addEventListener('click', () => {
    state.viewMode = 'grouped';
    renderCatalog();
  });

  // Search & Sort
  dom.searchInput.addEventListener('input', () => {
    state.searchQuery = dom.searchInput.value;
    renderCatalog();
  });

  dom.clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    dom.searchInput.value = '';
    dom.searchInput.focus();
    renderCatalog();
  });

  dom.sortSelect.addEventListener('change', () => {
    state.sortBy = dom.sortSelect.value;
    renderCatalog();
  });

  // Player Chrome Controls
  dom.playerBackBtn.addEventListener('click', () => {
    window.location.hash = '#/games';
  });

  dom.gameFrame.addEventListener('load', () => {
    dom.stageLoader.hidden = true;
    if (state.activeGameId) {
      postToGame('hub:mute', { muted: state.isMuted });
      focusGameFrame();
    }
  });

  dom.playerPauseBtn.addEventListener('click', () => {
    state.isPaused = !state.isPaused;
    syncPauseUI();
    postToGame('hub:pause', { paused: state.isPaused });
    if (!state.isPaused) focusGameFrame();
  });

  dom.playerRestartBtn.addEventListener('click', () => {
    state.isPaused = false;
    syncPauseUI();
    dom.playerLiveScore.textContent = '0';
    dom.playerNewRecord.hidden = true;
    postToGame('hub:restart');
    focusGameFrame();
  });

  dom.playerMuteBtn.addEventListener('click', () => {
    state.isMuted = !state.isMuted;
    writeStorage('nexus:muted', state.isMuted ? '1' : '0');
    syncMuteUI();
    postToGame('hub:mute', { muted: state.isMuted });
    focusGameFrame();
  });

  dom.playerFavBtn.addEventListener('click', () => {
    if (state.activeGameId) toggleFavorite(state.activeGameId);
  });

  dom.playerFullscreenBtn.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await dom.stageContainer.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
      focusGameFrame();
    } catch {
      // Ignore fullscreen permissions errors
    }
  });

  document.addEventListener('fullscreenchange', () => {
    const isFs = Boolean(document.fullscreenElement);
    const enterIcon = dom.playerFullscreenBtn.querySelector('.icon-fs-enter');
    const exitIcon = dom.playerFullscreenBtn.querySelector('.icon-fs-exit');
    if (enterIcon) enterIcon.hidden = isFs;
    if (exitIcon) exitIcon.hidden = !isFs;
    dom.playerFullscreenBtn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
  });

  // Listen for HubBridge messages from active mini-game iframe
  window.addEventListener('message', (event) => {
    const data = event?.data;
    if (!data || data.source !== 'nexus-game') return;
    if (!state.activeGameId || data.gameId !== state.activeGameId) return;

    switch (data.type) {
      case 'game:ready': {
        dom.stageLoader.hidden = true;
        if (typeof data.highScore === 'number') {
          setHighScore(data.gameId, data.highScore);
          dom.playerBestScore.textContent = formatScore(getHighScore(data.gameId));
        }
        postToGame('hub:mute', { muted: state.isMuted });
        break;
      }
      case 'game:score':
      case 'game:over': {
        const live = Math.max(0, Math.floor(Number(data.score) || 0));
        dom.playerLiveScore.textContent = formatScore(live);
        const improved = setHighScore(data.gameId, Math.max(live, Number(data.highScore) || 0));
        const best = getHighScore(data.gameId);
        dom.playerBestScore.textContent = formatScore(best);
        if (improved || data.isNewRecord) {
          dom.playerNewRecord.hidden = false;
          refreshStatsAndCounts();
        }
        break;
      }
      case 'game:mute': {
        state.isMuted = Boolean(data.muted);
        writeStorage('nexus:muted', state.isMuted ? '1' : '0');
        syncMuteUI();
        break;
      }
    }
  });
}

async function initApp() {
  bindEvents();
  initHeroCanvas();
  initServiceWorker();

  try {
    const res = await fetch('./games/registry.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const registry = await res.json();
    state.games = Array.isArray(registry.games) ? registry.games : [];
    state.categories = Array.isArray(registry.categories) ? registry.categories : [];

    refreshStatsAndCounts();
    renderFeatured();
    renderRecent();
    renderCatalog();
    handleRoute();
  } catch (err) {
    dom.catalogStatus.textContent = 'Offline registry error';
    dom.catalogMount.innerHTML = `
      <div class="empty-state">
        <h3>Unable to load Game Registry</h3>
        <p>Serve this directory over any static HTTP server (<code>npm run dev</code>) or deploy to GitHub Pages / Vercel. (${escapeHtml(err.message)})</p>
      </div>
    `;
  }
}

initApp();
