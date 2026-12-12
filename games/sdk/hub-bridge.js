/**
 * Nexus Arcade — Game <-> Hub Bridge SDK (`games/sdk/hub-bridge.js`)
 *
 * Zero-dependency ES module imported by mini-games (`../../games/sdk/hub-bridge.js` or `../sdk/hub-bridge.js`).
 * Works both inside the Nexus Arcade iframe player AND standalone when a game's `index.html` is opened directly.
 */

export class HubBridge {
  /**
   * @param {Object} options
   * @param {string} options.gameId - Unique slug matching `game.json` id
   * @param {() => void} [options.onRestart] - Callback triggered when Hub user clicks Restart
   * @param {(paused: boolean) => void} [options.onPauseChange] - Callback triggered on Hub pause/resume
   * @param {(muted: boolean) => void} [options.onMuteChange] - Callback triggered on Hub mute toggle
   */
  constructor(options = {}) {
    this.gameId = options.gameId || 'unknown-game';
    this.onRestart = options.onRestart || null;
    this.onPauseChange = options.onPauseChange || null;
    this.onMuteChange = options.onMuteChange || null;
    this.muted = this._readStorage(`nexus:muted`, '0') === '1';
    this.paused = false;
    this.highScore = Number(this._readStorage(`nexus:highscore:${this.gameId}`, '0')) || 0;
    this.sfx = new RetroSFX(() => this.muted);

    this._handleMessage = this._handleMessage.bind(this);
    window.addEventListener('message', this._handleMessage);

    // Prevent arrow keys & spacebar from scrolling parent/iframe viewport during gameplay
    window.addEventListener(
      'keydown',
      (e) => {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    this._post('game:ready', {
      gameId: this.gameId,
      highScore: this.highScore,
      muted: this.muted
    });
  }

  _readStorage(key, fallback = '') {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  _writeStorage(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Ignore private browsing / quota errors
    }
  }

  _post(type, payload = {}) {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage({ source: 'nexus-game', type, gameId: this.gameId, ...payload }, '*');
      } catch {
        // Ignore cross-origin frame restrictions
      }
    }
  }

  _handleMessage(event) {
    const data = event?.data;
    if (!data || data.source !== 'nexus-hub') return;

    switch (data.type) {
      case 'hub:restart':
        if (typeof this.onRestart === 'function') {
          this.onRestart();
        } else {
          window.location.reload();
        }
        break;
      case 'hub:pause':
        this.paused = Boolean(data.paused);
        if (typeof this.onPauseChange === 'function') {
          this.onPauseChange(this.paused);
        }
        break;
      case 'hub:mute':
        this.setMuted(Boolean(data.muted), false);
        break;
      case 'hub:ping':
        this._post('game:pong', { highScore: this.highScore, muted: this.muted, paused: this.paused });
        break;
    }
  }

  setMuted(muted, notifyHub = true) {
    this.muted = Boolean(muted);
    this._writeStorage('nexus:muted', this.muted ? '1' : '0');
    if (typeof this.onMuteChange === 'function') {
      this.onMuteChange(this.muted);
    }
    if (notifyHub) {
      this._post('game:mute', { muted: this.muted });
    }
  }

  toggleMute() {
    this.setMuted(!this.muted, true);
    return this.muted;
  }

  /**
   * Report live score during gameplay; automatically updates & persists high score.
   * @param {number} score
   * @param {Object} [extra] - Optional metadata (level, floor, lines, etc.)
   */
  reportScore(score, extra = {}) {
    const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
    let isNewRecord = false;
    if (cleanScore > this.highScore) {
      this.highScore = cleanScore;
      isNewRecord = true;
      this._writeStorage(`nexus:highscore:${this.gameId}`, this.highScore);
    }
    this._post('game:score', {
      score: cleanScore,
      highScore: this.highScore,
      isNewRecord,
      ...extra
    });
    return { score: cleanScore, highScore: this.highScore, isNewRecord };
  }

  /**
   * Report game over event with final score.
   * @param {number} finalScore
   * @param {Object} [stats]
   */
  reportGameOver(finalScore, stats = {}) {
    const res = this.reportScore(finalScore, stats);
    this._post('game:over', {
      score: res.score,
      highScore: res.highScore,
      isNewRecord: res.isNewRecord,
      ...stats
    });
    return res;
  }
}

/**
 * Lightweight Web Audio API Synthesizer for offline retro/arcade SFX (zero audio asset files needed).
 */
export class RetroSFX {
  constructor(isMutedFn = () => false) {
    this.isMutedFn = isMutedFn;
    this.ctx = null;
  }

  _ensureContext() {
    if (this.isMutedFn()) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone({ freq = 440, endFreq = null, duration = 0.1, type = 'sine', volume = 0.14, delay = 0 } = {}) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  pickup() {
    this.tone({ freq: 520, endFreq: 880, duration: 0.09, type: 'triangle', volume: 0.14 });
  }

  jump() {
    this.tone({ freq: 240, endFreq: 560, duration: 0.13, type: 'sine', volume: 0.13 });
  }

  hit() {
    this.tone({ freq: 180, endFreq: 55, duration: 0.16, type: 'sawtooth', volume: 0.15 });
  }

  click() {
    this.tone({ freq: 660, endFreq: 520, duration: 0.045, type: 'triangle', volume: 0.09 });
  }

  powerup() {
    this.tone({ freq: 440, duration: 0.08, type: 'triangle', volume: 0.12, delay: 0 });
    this.tone({ freq: 554, duration: 0.08, type: 'triangle', volume: 0.12, delay: 0.06 });
    this.tone({ freq: 659, duration: 0.12, type: 'triangle', volume: 0.14, delay: 0.12 });
    this.tone({ freq: 880, duration: 0.18, type: 'triangle', volume: 0.15, delay: 0.18 });
  }

  gameover() {
    this.tone({ freq: 360, endFreq: 280, duration: 0.15, type: 'sawtooth', volume: 0.13, delay: 0 });
    this.tone({ freq: 270, endFreq: 200, duration: 0.16, type: 'sawtooth', volume: 0.13, delay: 0.14 });
    this.tone({ freq: 195, endFreq: 95, duration: 0.32, type: 'sawtooth', volume: 0.15, delay: 0.28 });
  }
}
