(() => {
  'use strict';

  if (window.__cadenceContentLoaded) return;
  window.__cadenceContentLoaded = true;

  const IS_YTM = location.hostname === 'music.youtube.com';
  const DEFAULT_SYNC_LEAD_MS = 0;
  const STAGES = [
    { id: 'apple-glass', label: 'Glass' },
    { id: 'neon-vinyl', label: 'Vinyl' },
    { id: 'editorial', label: 'Editorial' },
    { id: 'minimal-zen', label: 'Zen' },
    { id: 'kinetic-prism', label: 'Prism', kinetic: true },
    { id: 'ember-drift', label: 'Ember', kinetic: true },
    { id: 'monolith-echo', label: 'Monolith', kinetic: true },
    { id: 'liquid-tide', label: 'Tide', kinetic: true },
    { id: 'rapid-shutter', label: 'Rapid', kinetic: true },
  ];
  const KINETIC_STAGES = STAGES.filter((s) => s.kinetic).map((s) => s.id);
  const KINETIC_SHUFFLE_FIRST_DELAY_MS = 10000;
  const KINETIC_SHUFFLE_MIN_MS = 5000;
  const KINETIC_SHUFFLE_MAX_MS = 10000;

  function parseTimeStr(str) {
    if (!str) return 0;
    const trimmed = str.trim();
    if (trimmed.startsWith('-')) return 0;
    const parts = trimmed.split(':').map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
    if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
    if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    return 0;
  }

  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function upgradeCoverUrl(url) {
    if (!url) return '';
    if (IS_YTM) {
      return url.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj');
    }
    return url
      .replace('ab67616d00004851', 'ab67616d0000b273')
      .replace('ab67616d00001e02', 'ab67616d0000b273')
      .replace('ab67616d000011ec', 'ab67616d0000b273');
  }

  function pickHighestSrc(img) {
    if (!img) return '';
    const srcset = img.getAttribute('srcset') || '';
    if (srcset) {
      let bestUrl = '';
      let bestW = -1;
      for (const part of srcset.split(',')) {
        const tokens = part.trim().split(/\s+/);
        const url = tokens[0];
        const w = parseInt((tokens[1] || '0').replace(/\D/g, ''), 10) || 0;
        if (url && w >= bestW) {
          bestW = w;
          bestUrl = url;
        }
      }
      if (bestUrl) return upgradeCoverUrl(bestUrl);
    }
    return upgradeCoverUrl(img.currentSrc || img.src || '');
  }

  function parseDocumentTitleTrack() {
    const raw = (document.title || '').trim();
    if (!raw || /^(spotify|youtube music)/i.test(raw)) return null;
    const sep = raw.includes(' • ') ? ' • ' : raw.includes(' · ') ? ' · ' : null;
    if (!sep) return null;
    const idx = raw.lastIndexOf(sep);
    if (idx <= 0) return null;
    const title = raw.slice(0, idx).trim();
    const artist = raw.slice(idx + sep.length).trim();
    if (!title || /^(spotify|youtube music)/i.test(title)) return null;
    return { title, artist };
  }

  /* =========================================================
     LYRIC ENERGY ENGINE (Timing-Curve + Ambient Pulse)
     ========================================================= */
  class LyricEnergyEngine {
    constructor() {
      this.energy = 0;
      this.ambient = 0;
      this.lastPerf = performance.now();
    }

    reset() {
      this.energy = 0;
      this.ambient = 0;
      this.lastPerf = performance.now();
    }

    computeAmbientPulse(nowSec) {
      // Layered incommensurate sine waves for smooth, organic breathing
      const w1 = Math.sin(nowSec * 1.15);
      const w2 = Math.sin(nowSec * 0.53 + 1.4);
      const w3 = Math.sin(nowSec * 2.07 + 2.7);
      return 0.5 + 0.28 * w1 + 0.14 * w2 + 0.08 * w3;
    }

    computeWordTimingEnergy(line, lyricMs, ambient) {
      const words = line.words;
      if (!words || words.length === 0) return null;
      if (lyricMs < line.startMs || lyricMs > line.endMs + 180) return null;

      let active = null;
      for (let i = words.length - 1; i >= 0; i--) {
        if (words[i].startMs <= lyricMs) {
          active = words[i];
          break;
        }
      }
      if (!active) return null;

      const wordDur = Math.max(120, active.endMs - active.startMs);
      const elapsed = Math.max(0, lyricMs - active.startMs);
      if (elapsed > wordDur + 140) return null;

      const rel = Math.min(1, elapsed / wordDur);
      // Fast attack on word start
      const attackMs = Math.min(80, wordDur * 0.24);
      const a = Math.min(1, elapsed / Math.max(24, attackMs));
      const attack = 1 - (1 - a) * (1 - a);

      // Subtle sustain/swell across word duration + organic breathing on long holds
      const swell = 0.62 + 0.32 * Math.sin(rel * Math.PI);
      const sustainAmbient = wordDur > 1400 ? (ambient - 0.5) * 0.16 : 0;

      // Smooth decay as word ends
      const decay = rel > 0.72 ? Math.max(0.24, 1 - 0.76 * ((rel - 0.72) / 0.28)) : 1;
      const emphasis = /[!?A-Z]{2,}/.test(active.text) ? 0.1 : 0;

      return Math.min(1, Math.max(0.08, attack * swell * decay + sustainAmbient + emphasis));
    }

    computeLineTimingEnergy(line, nextLine, lyricMs, ambient, isRapid = false) {
      if (!line || line.startMs < 0) {
        return 0.06 + ambient * 0.22;
      }

      const wordEnergy = this.computeWordTimingEnergy(line, lyricMs, ambient);
      if (wordEnergy !== null) return wordEnergy;

      const rawEnd = nextLine && nextLine.startMs > line.startMs ? nextLine.startMs : line.endMs;
      const gapMs = Math.max(isRapid ? 160 : 400, rawEnd - line.startMs);
      const words = line.text.trim().split(/\s+/).filter(Boolean);
      const wordCount = Math.max(1, words.length);

      // Estimate active sung window so long instrumental interludes decay into ambient pulse
      const charCount = line.text.replace(/\s+/g, '').length;
      const estVocalMs = isRapid
        ? Math.min(5600, Math.max(750, wordCount * 270 + charCount * 24 + 320))
        : Math.min(Math.max(1100, wordCount * 430), 6200);
      const activeSpan = isRapid
        ? gapMs <= Math.max(estVocalMs * 1.35, estVocalMs + 450)
          ? gapMs
          : Math.min(gapMs, estVocalMs)
        : Math.min(gapMs, Math.max(estVocalMs, Math.min(gapMs, 4800)));

      if (lyricMs < line.startMs) {
        return 0.05 + ambient * 0.20;
      }
      if (lyricMs > line.startMs + activeSpan + 240) {
        return 0.06 + ambient * 0.24;
      }

      const elapsed = Math.max(0, lyricMs - line.startMs);
      const rel = Math.min(1, elapsed / activeSpan);

      // Fast attack when line begins (tighter mechanical shutter on Rapid)
      const attackMs = isRapid ? 36 : 105;
      const a = Math.min(1, elapsed / attackMs);
      const attack = 1 - (1 - a) * (1 - a);

      // Subtle sustain / swell across line duration
      const arch = 0.56 + 0.30 * Math.sin(rel * Math.PI);
      const cadenceWeight = isRapid ? 0.28 : activeSpan > 3200 ? 0.14 : 0.24;
      const cadence = Math.sin(rel * wordCount * Math.PI) * cadenceWeight;

      // Layer ambient pulse during longer sustained lines so holds stay alive
      const sustainMix = elapsed > 1800 ? Math.min(1, (elapsed - 1800) / 1400) : 0;
      const ambientSustain = sustainMix * (ambient - 0.35) * 0.24;

      // Smooth decay as line ends
      const tail = rel > 0.76 ? Math.max(0.16, 1 - 0.84 * ((rel - 0.76) / 0.24)) : 1;
      const emphasis = /[!?A-Z]{2,}/.test(line.text) ? 0.12 : 0;

      return Math.min(1, Math.max(0.08, (arch + cadence + emphasis) * attack * tail + ambientSustain));
    }

    update({ line, nextLine, lyricMs, isPlaying, mode, stage, nowPerf }) {
      const dt = Math.min(0.05, Math.max(0.001, (nowPerf - this.lastPerf) / 1000));
      this.lastPerf = nowPerf;

      if (!isPlaying) {
        const pauseDecay = 1 - Math.exp(-dt * 8);
        this.energy += (0 - this.energy) * pauseDecay;
        this.ambient += (0 - this.ambient) * pauseDecay;
        return { energy: this.energy, ambient: this.ambient };
      }

      const isRapid = stage === 'rapid-shutter';
      const rawAmbient = this.computeAmbientPulse(nowPerf / 1000);
      const targetEnergy =
        mode === 'synced'
          ? this.computeLineTimingEnergy(line, nextLine, lyricMs, rawAmbient, isRapid)
          : 0.08 + rawAmbient * 0.26;

      // Match smoothing dynamics to theme vibe
      const isMonolith = stage === 'monolith-echo';
      const attackRate = isRapid ? 44 : isMonolith ? 28 : 15;
      const decayRate = isRapid ? 19 : isMonolith ? 11 : 5.5;
      const rate = targetEnergy > this.energy ? attackRate : decayRate;

      this.energy += (targetEnergy - this.energy) * (1 - Math.exp(-dt * rate));
      this.ambient += (rawAmbient - this.ambient) * (1 - Math.exp(-dt * 6));

      return { energy: this.energy, ambient: this.ambient };
    }
  }

  /* =========================================================
     PLAYER BRIDGE (YouTube Music + Spotify Web)
     ========================================================= */
  class PlayerBridge {
    constructor() {
      this.listeners = new Set();
      this.currentTrack = null;
      this.isPlaying = false;
      this.durationMs = 0;
      this.anchorMs = 0;
      this.anchorPerf = performance.now();
      this.lastRawMs = -1;
      this.lastChangePerf = performance.now();
      this.boundVideo = null;
      this.timerObserver = null;
      this.observedTimerEl = null;
      this.stageOpen = false;
      this.onLaunchClick = null;
      this.shuffle = false;
      this.repeatMode = 'off';
      this.repeatSwitching = false;
    }

    onChange(cb) {
      this.listeners.add(cb);
      return () => this.listeners.delete(cb);
    }

    emit(type, payload) {
      for (const cb of this.listeners) {
        try {
          cb(type, payload);
        } catch (err) {
          console.error('[Cadence] Bridge error:', err);
        }
      }
    }

    setStageOpen(open) {
      this.stageOpen = Boolean(open);
      const btn = document.getElementById('cadence-launch-btn');
      if (btn) btn.classList.toggle('cadence-active', this.stageOpen);
    }

    start(onLaunchClick) {
      this.onLaunchClick = onLaunchClick;
      this.inspectNow();
      this.injectLaunchButton();

      const observer = new MutationObserver(() => {
        this.inspectNow();
        this.injectLaunchButton();
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['aria-label', 'aria-valuenow', 'aria-checked', 'aria-pressed', 'repeat-mode', 'src', 'srcset', 'value'],
      });

      setInterval(() => {
        this.inspectNow();
        this.injectLaunchButton();
      }, 200);
    }

    bindSpotifyTimerObserver() {
      if (IS_YTM) return;
      const posEl = document.querySelector('[data-testid="playback-position"]');
      if (!posEl || posEl === this.observedTimerEl) return;
      this.observedTimerEl = posEl;
      if (this.timerObserver) this.timerObserver.disconnect();
      this.timerObserver = new MutationObserver(() => {
        this.inspectSpotifyClock();
      });
      this.timerObserver.observe(posEl, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    bindMediaElement() {
      const media =
        document.querySelector('#movie_player video, ytmusic-player video, video.html5-main-video') ||
        document.querySelector('video, audio');
      if (!media || (media === this.boundVideo && this.boundVideo.isConnected)) return;
      this.boundVideo = media;

      const syncFromMedia = () => {
        if (!Number.isNaN(media.currentTime)) {
          this.anchorMs = Math.round(media.currentTime * 1000);
          this.anchorPerf = performance.now();
        }
        if (!Number.isNaN(media.duration) && media.duration > 0) {
          this.durationMs = Math.round(media.duration * 1000);
        }
        const playing = !media.paused && !media.ended;
        if (playing !== this.isPlaying) {
          this.isPlaying = playing;
          this.emit('playstate', playing);
        }
      };

      ['play', 'pause', 'seeked', 'timeupdate', 'durationchange', 'loadedmetadata'].forEach((evt) => {
        media.addEventListener(evt, syncFromMedia);
      });
      syncFromMedia();
    }

    readYtmTrack() {
      const bar = document.querySelector('ytmusic-player-bar');
      if (!bar) return null;
      const titleEl = bar.querySelector('.title.ytmusic-player-bar');
      const title = titleEl ? titleEl.textContent.trim() : '';
      if (!title) return null;

      const byline = bar.querySelector('.byline.ytmusic-player-bar');
      let artist = '';
      let album = '';
      if (byline) {
        const links = Array.from(byline.querySelectorAll('a'));
        if (links.length > 0) {
          artist = links[0].textContent.trim();
          if (links[1]) album = links[1].textContent.trim();
        } else {
          artist = byline.textContent.split('•')[0].trim();
        }
      }

      const img = bar.querySelector('img.image.ytmusic-player-bar') || bar.querySelector('img');
      const coverUrl = pickHighestSrc(img);
      const video = document.querySelector('video');
      const durationMs = video && video.duration ? Math.round(video.duration * 1000) : 0;

      return {
        title,
        artist,
        album,
        coverUrl,
        durationMs,
        signature: `${title}::${artist}::${coverUrl}`,
      };
    }

    readSpotifyTrack() {
      const scope =
        document.querySelector('[data-testid="now-playing-widget"]') ||
        document.querySelector('[data-testid="NowPlayingBar"]') ||
        document.querySelector('[data-testid="now-playing-bar"]') ||
        document.querySelector('footer');

      let title = '';
      let artist = '';

      if (scope) {
        const titleEl =
          scope.querySelector('[data-testid="context-item-info-title"] a') ||
          scope.querySelector('[data-testid="context-item-info-title"]') ||
          scope.querySelector('a[data-testid="context-item-link"]') ||
          scope.querySelector('a[href*="/track/"]') ||
          Array.from(scope.querySelectorAll('a[href*="/album/"]')).find((el) => el.textContent.trim());
        if (titleEl) title = titleEl.textContent.trim();

        const artistLinks = scope.querySelectorAll(
          '[data-testid="context-item-info-artist"], [data-testid="context-item-info-subtitles"] a, a[href*="/artist/"]'
        );
        if (artistLinks.length > 0) {
          artist = Array.from(new Set(Array.from(artistLinks).map((e) => e.textContent.trim()).filter(Boolean))).join(', ');
        }
      }

      const docTrack = parseDocumentTitleTrack();
      if (!title && docTrack) {
        title = docTrack.title;
        if (!artist) artist = docTrack.artist;
      } else if (title && !artist && docTrack) {
        artist = docTrack.artist;
      }

      if (!title) return null;

      // Prefer highest-resolution cover (Right sidebar Now Playing or Track page > Footer)
      let coverUrl = '';
      const npv = document.querySelector('[aria-label="Now playing view"]') || document.querySelector('aside');
      const npvImg = npv && npv.querySelector('img[src*="i.scdn.co/image/"]');
      if (npvImg) coverUrl = pickHighestSrc(npvImg);

      if (!coverUrl && scope) {
        const scopeImg =
          scope.querySelector('[data-testid="cover-art-image"]') ||
          scope.querySelector('img[src*="i.scdn.co/image/"]') ||
          scope.querySelector('img');
        if (scopeImg && !String(scopeImg.src).startsWith('data:image/svg')) {
          coverUrl = pickHighestSrc(scopeImg);
        }
      }

      const durEl = document.querySelector('[data-testid="playback-duration"]');
      const durationMs = durEl ? parseTimeStr(durEl.textContent) : 0;

      // Capture Spotify track or album URL so oEmbed can always pull 640x640 artwork
      let spotifyUrl = '';
      let album = '';
      const albumLink = scope && scope.querySelector('a[href*="/album/"]');
      const trackLink =
        (scope && (scope.querySelector('a[href*="/track/"]') || albumLink)) ||
        null;
      if (trackLink && trackLink.href) {
        spotifyUrl = trackLink.href.split('?')[0];
      } else if (/\/(track|album)\//i.test(location.pathname)) {
        spotifyUrl = `https://open.spotify.com${location.pathname}`;
      }
      if (albumLink && albumLink.textContent) {
        const albText = albumLink.textContent.trim();
        if (albText && albText !== title) album = albText;
      }

      return {
        title,
        artist,
        album,
        coverUrl,
        spotifyUrl,
        durationMs,
        signature: `${title}::${artist}::${coverUrl}`,
      };
    }

    inspectNow() {
      if (IS_YTM) this.bindMediaElement();

      const track = IS_YTM ? this.readYtmTrack() : this.readSpotifyTrack();
      if (track && (!this.currentTrack || track.signature !== this.currentTrack.signature)) {
        const sameSong =
          this.currentTrack &&
          this.currentTrack.title === track.title &&
          this.currentTrack.artist === track.artist;
        this.currentTrack = track;
        if (!sameSong) {
          this.anchorMs = 0;
          this.anchorPerf = performance.now();
          this.lastRawMs = -1;
          this.emit('track', track);
        } else {
          this.emit('cover', track);
        }
      }

      if (!IS_YTM) {
        this.bindSpotifyTimerObserver();
        this.inspectSpotifyClock();
      }
      this.readPlaybackModes();
    }

    readPlaybackModes() {
      let shuffle = false;
      let repeatMode = 'off';

      if (IS_YTM) {
        const bar = document.querySelector('ytmusic-player-bar');
        const shufBtn = bar?.querySelector('.shuffle.ytmusic-player-bar, tp-yt-paper-icon-button.shuffle');
        if (shufBtn) {
          const shufLabel = `${shufBtn.getAttribute('aria-label') || ''} ${shufBtn.getAttribute('title') || ''}`;
          shuffle =
            shufBtn.getAttribute('aria-pressed') === 'true' ||
            shufBtn.hasAttribute('active') ||
            /turn off shuffle|disable shuffle|shuffle is on/i.test(shufLabel);
        }

        const attrMode = (bar?.getAttribute('repeat-mode') || '').toUpperCase();
        if (attrMode === 'ONE') {
          repeatMode = 'one';
        } else if (attrMode === 'ALL') {
          repeatMode = 'all';
        } else if (attrMode === 'NONE') {
          repeatMode = 'off';
        } else {
          const repBtn = bar?.querySelector('.repeat.ytmusic-player-bar, tp-yt-paper-icon-button.repeat');
          if (repBtn) {
            const repLabel = `${repBtn.getAttribute('aria-label') || ''} ${repBtn.getAttribute('title') || ''}`;
            if (/repeat one|repeat current/i.test(repLabel)) repeatMode = 'one';
            else if (/repeat all|turn off repeat/i.test(repLabel)) repeatMode = 'all';
          }
          if (repeatMode === 'off' && this.boundVideo?.loop) {
            repeatMode = 'one';
          }
        }
      } else {
        const shufBtn = document.querySelector('[data-testid="control-button-shuffle"]');
        if (shufBtn) {
          const checked = shufBtn.getAttribute('aria-checked');
          if (checked === 'true') shuffle = true;
          else if (checked === 'false') shuffle = false;
          else shuffle = /disable shuffle/i.test(shufBtn.getAttribute('aria-label') || '');
        }

        const repBtn = document.querySelector('[data-testid="control-button-repeat"]');
        if (repBtn) {
          const checked = repBtn.getAttribute('aria-checked');
          if (checked === 'mixed') repeatMode = 'one';
          else if (checked === 'true') repeatMode = 'all';
          else if (checked === 'false') repeatMode = 'off';
          else {
            const label = repBtn.getAttribute('aria-label') || '';
            if (/disable repeat/i.test(label)) repeatMode = 'all';
          }
        }
      }

      if (shuffle !== this.shuffle || repeatMode !== this.repeatMode) {
        this.shuffle = shuffle;
        this.repeatMode = repeatMode;
        this.emit('modes', { shuffle, repeatMode });
      }
      return { shuffle: this.shuffle, repeatMode: this.repeatMode };
    }

    inspectSpotifyClock() {
      const posEl = document.querySelector('[data-testid="playback-position"]');
      const durEl = document.querySelector('[data-testid="playback-duration"]');
      const playBtn = document.querySelector('[data-testid="control-button-playpause"]');
      const rangeInput = document.querySelector('[data-testid="playback-progressbar"] input[type="range"]');

      const parsedDur = durEl ? parseTimeStr(durEl.textContent) : 0;
      const durMs = parsedDur > 0 ? parsedDur : this.durationMs;
      if (parsedDur > 0) this.durationMs = parsedDur;

      const posMs = posEl ? parseTimeStr(posEl.textContent) : null;
      let rawMs = posMs !== null ? posMs : 0;
      if (rangeInput) {
        const val = parseFloat(rangeInput.value);
        const max = parseFloat(rangeInput.max);
        const stepAttr = rangeInput.getAttribute('step');
        const step = stepAttr && stepAttr !== 'any' ? parseFloat(stepAttr) : 0;
        if (!Number.isNaN(val) && !Number.isNaN(max) && max > 0 && durMs > 0) {
          let candidateMs = null;
          if (max > (durMs / 1000) * 10 && (!step || step <= 250)) {
            candidateMs = Math.round(val);
          } else if (Math.abs(max - durMs / 1000) <= 3 && (!step || step <= 0.25)) {
            candidateMs = Math.round(val * 1000);
          }
          // Ignore coarse/step-snapped range values that disagree with displayed playback-position
          if (candidateMs !== null && (posMs === null || Math.abs(candidateMs - posMs) <= 1050)) {
            rawMs = candidateMs;
          }
        }
      }

      const now = performance.now();
      const predicted = this.getCurrentMs();
      if (rawMs !== this.lastRawMs) {
        const delta = Math.abs(rawMs - predicted);
        this.lastRawMs = rawMs;
        this.lastChangePerf = now;
        if (delta > 350 || !this.isPlaying) {
          // Seek, track start, or buffer correction: snap immediately
          this.anchorMs = rawMs;
        } else {
          // Normal playback tick: blend gently toward authoritative player position
          this.anchorMs = Math.round(predicted * 0.2 + rawMs * 0.8);
        }
        this.anchorPerf = now;
      }

      let explicitPlaying = null;
      if (playBtn) {
        const label = (playBtn.getAttribute('aria-label') || '').toLowerCase();
        if (label === 'pause' || label.startsWith('pause ')) explicitPlaying = true;
        else if (label === 'play' || label.startsWith('play ')) explicitPlaying = false;
      }

      const nextPlaying = explicitPlaying !== null ? explicitPlaying : now - this.lastChangePerf < 1400;
      if (nextPlaying !== this.isPlaying) {
        this.anchorMs = nextPlaying ? rawMs : this.getCurrentMs();
        this.anchorPerf = now;
        this.isPlaying = nextPlaying;
        this.emit('playstate', nextPlaying);
      }
    }

    getCurrentMs() {
      if (IS_YTM && this.boundVideo) {
        return Math.max(0, Math.round(this.boundVideo.currentTime * 1000));
      }
      if (!this.isPlaying) return Math.max(0, this.anchorMs);
      // Cap inter-tick extrapolation so buffering/stalls cannot push lyrics ahead of the player
      const elapsed = Math.min(1250, Math.max(0, performance.now() - this.anchorPerf));
      const ms = this.anchorMs + elapsed;
      return this.durationMs > 0 ? Math.max(0, Math.min(this.durationMs, ms)) : Math.max(0, ms);
    }

    togglePlayPause() {
      if (IS_YTM && this.boundVideo) {
        if (this.boundVideo.paused) this.boundVideo.play().catch(() => {});
        else this.boundVideo.pause();
        return;
      }
      const btn = document.querySelector('[data-testid="control-button-playpause"]');
      if (btn) btn.click();
    }

    nextTrack() {
      const sel = IS_YTM ? '.next-button.ytmusic-player-bar' : '[data-testid="control-button-skip-forward"]';
      document.querySelector(sel)?.click();
    }

    prevTrack() {
      const sel = IS_YTM ? '.previous-button.ytmusic-player-bar' : '[data-testid="control-button-skip-back"]';
      document.querySelector(sel)?.click();
    }

    toggleShuffle() {
      const sel = IS_YTM
        ? 'ytmusic-player-bar .shuffle.ytmusic-player-bar, ytmusic-player-bar tp-yt-paper-icon-button.shuffle'
        : '[data-testid="control-button-shuffle"]';
      const btn = document.querySelector(sel);
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
        return { ok: false };
      }
      btn.click();
      setTimeout(() => this.readPlaybackModes(), 90);
      return { ok: true, shuffle: !this.shuffle };
    }

    async toggleRepeatOne() {
      if (this.repeatSwitching) return { ok: false, busy: true };
      const sel = IS_YTM
        ? 'ytmusic-player-bar .repeat.ytmusic-player-bar, ytmusic-player-bar tp-yt-paper-icon-button.repeat'
        : '[data-testid="control-button-repeat"]';
      const btn = document.querySelector(sel);

      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
        if (IS_YTM && this.boundVideo) {
          this.boundVideo.loop = !this.boundVideo.loop;
          this.readPlaybackModes();
          return { ok: true, repeatMode: this.repeatMode };
        }
        return { ok: false };
      }

      this.repeatSwitching = true;
      try {
        const curr = this.readPlaybackModes().repeatMode;
        const target = curr === 'one' ? 'off' : 'one';
        btn.click();
        await new Promise((r) => setTimeout(r, 95));
        let next = this.readPlaybackModes().repeatMode;

        if (target === 'one' && next !== 'one') {
          btn.click();
          await new Promise((r) => setTimeout(r, 95));
          next = this.readPlaybackModes().repeatMode;
        }
        return { ok: true, repeatMode: next };
      } finally {
        this.repeatSwitching = false;
      }
    }

    seekToMs(targetMs) {
      if (IS_YTM && this.boundVideo) {
        this.boundVideo.currentTime = Math.max(0, targetMs / 1000);
        return true;
      }
      if (!this.durationMs || this.durationMs <= 0) return false;
      const clamped = Math.max(0, Math.min(this.durationMs, targetMs));
      const ratio = clamped / this.durationMs;
      const bar =
        document.querySelector('[data-testid="playback-progressbar"] [data-testid="progress-bar"]') ||
        document.querySelector('[data-testid="playback-progressbar"]');
      if (!bar) return false;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return false;

      const init = {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: rect.left + rect.width * ratio,
        clientY: rect.top + rect.height / 2,
        button: 0,
        buttons: 1,
      };
      bar.dispatchEvent(new PointerEvent('pointerdown', init));
      bar.dispatchEvent(new MouseEvent('mousedown', init));
      bar.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
      bar.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0 }));
      bar.dispatchEvent(new MouseEvent('click', { ...init, buttons: 0 }));

      this.anchorMs = clamped;
      this.anchorPerf = performance.now();
      this.lastRawMs = clamped;
      return true;
    }

    injectLaunchButton() {
      if (document.getElementById('cadence-launch-btn')) return;

      let parent = null;
      let beforeEl = null;

      if (IS_YTM) {
        parent = document.querySelector('.right-controls-buttons.ytmusic-player-bar');
      } else {
        const lyricsBtn = document.querySelector('[data-testid="lyrics-button"]');
        const volBar = document.querySelector('[data-testid="volume-bar"]');
        parent = lyricsBtn ? lyricsBtn.parentElement : volBar ? volBar.parentElement : null;
        beforeEl = lyricsBtn;
      }
      if (!parent) return;

      if (!document.getElementById('cadence-launch-style')) {
        const st = document.createElement('style');
        st.id = 'cadence-launch-style';
        st.textContent = `
          #cadence-launch-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            height: 28px;
            padding: 0 11px;
            margin: 0 6px;
            border-radius: 999px;
            border: 1px solid rgba(255,255,255,0.16);
            background: rgba(255,255,255,0.08);
            color: #eef2ff;
            font-family: inherit;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: transform 0.15s ease, border-color 0.2s ease, background 0.2s ease;
            flex-shrink: 0;
          }
          #cadence-launch-btn:hover {
            transform: translateY(-1px);
            border-color: rgba(77,240,201,0.6);
            background: rgba(77,240,201,0.18);
          }
          #cadence-launch-btn.cadence-active {
            border-color: #4df0c9;
            background: rgba(77,240,201,0.26);
          }
          #cadence-launch-btn svg { width: 14px; height: 14px; }
        `;
        document.head.appendChild(st);
      }

      const btn = document.createElement('button');
      btn.id = 'cadence-launch-btn';
      btn.type = 'button';
      btn.title = 'Open Cadence Lyric Stage (Alt+L)';
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
          <path d="M4 14v-4M9 18V6M14 16V8M19 13v-2"/>
        </svg>
        <span>Cadence</span>
      `;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.onLaunchClick) this.onLaunchClick();
      });

      if (beforeEl && beforeEl.parentElement === parent) parent.insertBefore(btn, beforeEl);
      else parent.prepend(btn);
    }
  }

  /* =========================================================
     OVERLAY & DOCUMENT PICTURE-IN-PICTURE STAGE
     ========================================================= */
  class CadenceApp {
    constructor() {
      this.bridge = new PlayerBridge();
      this.energyEngine = new LyricEnergyEngine();
      this.host = null;
      this.shadow = null;
      this.els = {};

      this.isOpen = false;
      this.isIsland = false;
      this.settings = { stage: 'apple-glass', reducedMotion: false, autoOpen: false };

      this.track = null;
      this.trackKey = '';
      this.coverDataUrl = null;
      this.colors = window.CadenceColorExtractor.DEFAULT_COLORS;
      this.parsed = { mode: 'none', lines: [] };
      this.prefs = { offsetMs: 0, customLrc: '' };
      this.rawLyrics = { syncedLyrics: '', plainLyrics: '', source: '' };

      this.activeIdx = -2;
      this.lineNodes = [];
      this.scrollY = 0;
      this.isUserScrolling = false;
      this.userScrollTimer = null;
      this.rafId = null;
      this.syncTimer = null;
      this.toastTimer = null;

      this.kineticToggle = false;
      this.kineticExitTimer = null;
      this.activeKineticSlot = null;
      this.activeWordSpans = [];
      this.hotWordIdx = -1;
      this.rapidDismissedIdx = -2;

      this.emberToggle = false;
      this.emberExitTimer = null;
      this.emberLastVideoCheck = 0;
      this.emberVideoSrc = '';
      this.emberVideoNode = null;

      this.kineticShuffleActive = false;
      this.kineticShuffleTimer = null;
      this.kineticShuffleBag = [];
      this.stageMorphTimer = null;
      this.pendingStageId = null;

      this.pipWindow = null;
      this.pipNodes = [];
    }

    mount() {
      if (this.host) return;
      this.host = document.createElement('div');
      this.host.id = 'cadence-host';
      this.shadow = this.host.attachShadow({ mode: 'open' });

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL('styles.css');
      this.shadow.appendChild(link);

      const stagePills = STAGES.map((s, idx) => {
        const divider = idx === 4 ? '<span class="cadence-nav-divider" aria-hidden="true"></span>' : '';
        return `${divider}<button class="cadence-stage-pill" type="button" data-stage-btn="${s.id}" aria-pressed="false">${s.label}</button>`;
      }).join('');

      const wrap = document.createElement('div');
      wrap.innerHTML = `
        <div class="cadence-root" data-open="false" data-stage="apple-glass" data-island="false" data-playing="false" data-reduced-motion="false">
          <div class="cadence-mesh" aria-hidden="true">
            <div class="cadence-orb cadence-orb--1"></div>
            <div class="cadence-orb cadence-orb--2"></div>
            <div class="cadence-orb cadence-orb--3"></div>
            <div class="cadence-orb cadence-orb--4"></div>
          </div>
          <img class="cadence-glass-art" data-el="glass-art" alt="" aria-hidden="true" />
          <div class="cadence-el-group cadence-el-group--ember" data-el="ember-group" data-has-video="false" aria-hidden="true">
            <img class="ember-living-art" data-el="ember-art" alt="" />
            <video class="ember-living-video" data-el="ember-video" muted loop playsinline autoplay></video>
          </div>
          <div class="cadence-glass-veil" aria-hidden="true"></div>

          <div class="cadence-stage">
            <header class="cadence-topbar">
              <div class="cadence-brand">
                <span class="cadence-brand-pill">
                  <span class="cadence-dot"></span>
                  <span>Cadence</span>
                </span>
              </div>

              <nav class="cadence-stages-nav" aria-label="Visual Stages">
                ${stagePills}
                <span class="cadence-nav-divider" aria-hidden="true"></span>
                <button
                  class="cadence-stage-pill cadence-stage-shuffle-btn"
                  type="button"
                  data-action="toggle-kinetic-shuffle"
                  data-el="kinetic-shuffle-btn"
                  aria-pressed="false"
                  title="Shuffle Kinetic Stages (Prism, Ember, Monolith, Tide, Rapid)"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/>
                    <polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/>
                    <line x1="4" y1="4" x2="9" y2="9"/>
                  </svg>
                  <span>Shuffle</span>
                </button>
              </nav>

              <div class="cadence-actions">
                <button class="cadence-btn" type="button" data-action="toggle-island" title="Compact Island HUD (D)">Island</button>
                <button class="cadence-btn" type="button" data-action="toggle-pip" title="Pop-out Picture-in-Picture (P)">PiP</button>
                <button class="cadence-btn cadence-btn--icon" type="button" data-action="toggle-popover" title="Sync &amp; Lyrics Options">⚙</button>
                <button class="cadence-btn cadence-btn--icon" type="button" data-action="close" title="Close (Esc)">✕</button>
              </div>
            </header>

            <div class="cadence-popover" data-el="popover" data-open="false">
              <div class="cadence-pop-row">
                <span>Lyric Sync</span>
                <div style="display:flex;align-items:center;gap:6px">
                  <button class="cadence-mini-btn" type="button" data-action="nudge-back">-50ms</button>
                  <span data-el="offset-label" style="min-width:44px;text-align:center;font-variant-numeric:tabular-nums">0ms</span>
                  <button class="cadence-mini-btn" type="button" data-action="nudge-fwd">+50ms</button>
                </div>
              </div>
              <div class="cadence-pop-row">
                <span>Source</span>
                <span data-el="source-label" style="color:rgba(255,255,255,0.65)">Ready</span>
              </div>
              <div class="cadence-pop-actions">
                <button class="cadence-mini-btn" type="button" data-action="refresh-lyrics">↻ Re-fetch</button>
                <button class="cadence-mini-btn" type="button" data-action="open-lrc-modal">Paste .LRC</button>
              </div>
            </div>

            <main class="cadence-main">
              <aside class="cadence-track-col">
                <div class="cadence-cover-frame">
                  <div class="cadence-cover-placeholder" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                      <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
                    </svg>
                  </div>
                  <img class="cadence-cover-img" data-el="cover-img" alt="" />
                </div>

                <div class="cadence-vinyl" aria-hidden="true">
                  <img class="cadence-vinyl-label" data-el="vinyl-img" alt="" />
                  <span class="cadence-vinyl-spindle"></span>
                </div>

                <div class="cadence-track-meta">
                  <h1 class="cadence-title" data-el="title">Play a track</h1>
                  <p class="cadence-artist" data-el="artist">Spotify Web or YouTube Music</p>
                </div>
              </aside>

              <section class="cadence-lyrics-viewport" data-el="viewport">
                <div class="cadence-lyrics-track" data-el="lyrics-track">
                  <div data-el="lines-container"></div>
                </div>
              </section>
            </main>

            <!-- Full-Screen Coverless Kinetic Stage (Prism, Ember, Monolith, Tide) -->
            <section class="cadence-kinetic-stage" aria-live="polite">
              <div class="cadence-elementals" aria-hidden="true">
                <div class="cadence-el-group cadence-el-group--prism">
                  <div class="prism-beam prism-beam--1"></div>
                  <div class="prism-beam prism-beam--2"></div>
                  <div class="prism-diamond"></div>
                </div>
                <div class="cadence-el-group cadence-el-group--monolith">
                  <div class="mono-axis-x"></div>
                  <div class="mono-axis-y"></div>
                  <div class="mono-scan"></div>
                  <div class="mono-ring"></div>
                  <div class="mono-ring mono-ring--inner"></div>
                </div>
                <div class="cadence-el-group cadence-el-group--tide">
                  <div class="tide-aura"></div>
                  <div class="tide-ripple"></div>
                  <div class="tide-ripple tide-ripple--outer"></div>
                  <div class="tide-wave-wrap tide-wave-wrap--1">
                    <svg class="tide-wave tide-wave--1" viewBox="0 0 1440 320" preserveAspectRatio="none">
                      <path d="M0,192L80,176C160,160,320,128,480,144C640,160,800,224,960,229.3C1120,235,1280,181,1360,154.7L1440,128L1440,320L0,320Z"></path>
                    </svg>
                  </div>
                  <div class="tide-wave-wrap tide-wave-wrap--2">
                    <svg class="tide-wave tide-wave--2" viewBox="0 0 1440 320" preserveAspectRatio="none">
                      <path d="M0,224L96,202.7C192,181,384,139,576,149.3C768,160,960,224,1152,234.7C1344,245,1440,203,1440,203L1440,320L0,320Z"></path>
                    </svg>
                  </div>
                </div>
                <div class="cadence-el-group cadence-el-group--rapid">
                  <div class="rapid-frame"></div>
                </div>
              </div>

              <div class="cadence-k-canvas">
                <div class="cadence-k-slot" data-el="k-slot-a" data-pos="3"></div>
                <div class="cadence-k-slot" data-el="k-slot-b" data-pos="0"></div>
              </div>

              <div class="ember-camera-viewport" data-el="ember-viewport">
                <div class="ember-poster-layer" data-el="ember-world-a"></div>
                <div class="ember-poster-layer" data-el="ember-world-b"></div>
              </div>

              <div class="cadence-k-watermark" data-el="k-watermark"></div>
              <div class="cadence-k-preview" data-el="k-preview" title="Jump to next line"></div>
            </section>

            <footer class="cadence-bottombar">
              <div class="cadence-transport">
                <button class="cadence-btn cadence-btn--icon cadence-ctrl-btn" type="button" data-action="shuffle" data-el="shuffle-btn" title="Shuffle" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/>
                    <polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/>
                    <line x1="4" y1="4" x2="9" y2="9"/>
                  </svg>
                </button>
                <button class="cadence-btn cadence-btn--icon" type="button" data-action="prev" title="Previous">⏮</button>
                <button class="cadence-play-btn" type="button" data-action="playpause" data-el="play-btn" title="Play / Pause (Space)">▶</button>
                <button class="cadence-btn cadence-btn--icon" type="button" data-action="next" title="Next">⏭</button>
                <button class="cadence-btn cadence-btn--icon cadence-ctrl-btn" type="button" data-action="repeat-one" data-el="repeat-btn" data-repeat="off" title="Repeat This One" aria-pressed="false">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <polyline points="17 1 21 5 17 9"/>
                    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
                    <polyline points="7 23 3 19 7 15"/>
                    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                    <path d="M11 10h1v4"/>
                  </svg>
                </button>
              </div>
              <div class="cadence-scrubber-wrap">
                <span class="cadence-time" data-el="time-curr">0:00</span>
                <div class="cadence-scrubber" data-el="scrubber">
                  <div class="cadence-scrubber-track">
                    <div class="cadence-scrubber-fill" data-el="scrubber-fill"></div>
                  </div>
                </div>
                <span class="cadence-time" data-el="time-dur">0:00</span>
              </div>
            </footer>
          </div>

          <!-- Dynamic Island Compact HUD -->
          <div class="cadence-island" data-el="island">
            <img class="cadence-island-art" data-el="island-art" alt="" />
            <div class="cadence-island-text">
              <div class="cadence-island-line" data-el="island-curr">Waiting for synced lyrics…</div>
              <div class="cadence-island-sub" data-el="island-next"></div>
            </div>
            <div class="cadence-island-controls">
              <button class="cadence-btn cadence-btn--icon" type="button" data-action="playpause" data-el="island-play">▶</button>
              <button class="cadence-btn cadence-btn--icon" type="button" data-action="toggle-island" title="Expand">⤢</button>
              <button class="cadence-btn cadence-btn--icon" type="button" data-action="close" title="Close">✕</button>
            </div>
          </div>

          <!-- Custom .LRC Modal -->
          <div class="cadence-modal" data-el="lrc-modal" data-open="false">
            <div class="cadence-modal-card">
              <h3>Custom .LRC Lyrics</h3>
              <textarea class="cadence-textarea" data-el="lrc-textarea" placeholder="[00:12.40]Paste timestamped .lrc lyrics here...&#10;Leave empty to revert to LRCLIB."></textarea>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <input type="file" accept=".lrc,.txt" data-el="lrc-file" style="font-size:12px;color:#cbd5e1" />
                <div style="display:flex;gap:8px">
                  <button class="cadence-mini-btn" type="button" data-action="close-lrc-modal">Cancel</button>
                  <button class="cadence-mini-btn" type="button" data-action="save-custom-lrc" style="border-color:rgba(77,240,201,0.55);color:#4df0c9">Save</button>
                </div>
              </div>
            </div>
          </div>

          <div class="cadence-toast" data-el="toast" data-visible="false"></div>
        </div>
      `;
      this.shadow.appendChild(wrap.firstElementChild);
      document.documentElement.appendChild(this.host);

      this.cacheElements();
      this.bindEvents();
      this.applySettings(this.settings);
    }

    cacheElements() {
      const q = (s) => this.shadow.querySelector(s);
      this.els = {
        root: q('.cadence-root'),
        popover: q('[data-el="popover"]'),
        offsetLabel: q('[data-el="offset-label"]'),
        sourceLabel: q('[data-el="source-label"]'),
        coverImg: q('[data-el="cover-img"]'),
        vinylImg: q('[data-el="vinyl-img"]'),
        title: q('[data-el="title"]'),
        artist: q('[data-el="artist"]'),
        viewport: q('[data-el="viewport"]'),
        lyricsTrack: q('[data-el="lyrics-track"]'),
        linesContainer: q('[data-el="lines-container"]'),
        playBtn: q('[data-el="play-btn"]'),
        shuffleBtn: q('[data-el="shuffle-btn"]'),
        repeatBtn: q('[data-el="repeat-btn"]'),
        timeCurr: q('[data-el="time-curr"]'),
        timeDur: q('[data-el="time-dur"]'),
        scrubber: q('[data-el="scrubber"]'),
        scrubberFill: q('[data-el="scrubber-fill"]'),
        islandArt: q('[data-el="island-art"]'),
        islandCurr: q('[data-el="island-curr"]'),
        islandNext: q('[data-el="island-next"]'),
        islandPlay: q('[data-el="island-play"]'),
        lrcModal: q('[data-el="lrc-modal"]'),
        lrcTextarea: q('[data-el="lrc-textarea"]'),
        lrcFile: q('[data-el="lrc-file"]'),
        toast: q('[data-el="toast"]'),
        kSlotA: q('[data-el="k-slot-a"]'),
        kSlotB: q('[data-el="k-slot-b"]'),
        kWatermark: q('[data-el="k-watermark"]'),
        kPreview: q('[data-el="k-preview"]'),
        kineticShuffleBtn: q('[data-el="kinetic-shuffle-btn"]'),
        emberGroup: q('[data-el="ember-group"]'),
        emberArt: q('[data-el="ember-art"]'),
        emberVideo: q('[data-el="ember-video"]'),
        glassArt: q('[data-el="glass-art"]'),
        emberViewport: q('[data-el="ember-viewport"]'),
        emberWorldA: q('[data-el="ember-world-a"]'),
        emberWorldB: q('[data-el="ember-world-b"]'),
      };
    }

    bindEvents() {
      this.shadow.addEventListener('click', (e) => {
        const stageBtn = e.target.closest('[data-stage-btn]');
        if (stageBtn) {
          this.setStage(stageBtn.dataset.stageBtn);
          return;
        }

        const actionBtn = e.target.closest('[data-action]');
        if (actionBtn) {
          this.handleAction(actionBtn.dataset.action);
          return;
        }

        const lineEl = e.target.closest('.cadence-line[data-start-ms]');
        if (lineEl) {
          const wasScrolling = this.isUserScrolling;
          this.cancelUserScroll();
          const ms = parseInt(lineEl.dataset.startMs, 10);
          if (!Number.isNaN(ms) && ms >= 0) {
            this.bridge.seekToMs(Math.max(0, ms - (this.prefs.offsetMs || 0)));
          }
          if (wasScrolling) this.scrollToActive();
          return;
        }

        // Close popover if clicking outside it
        if (!e.target.closest('[data-el="popover"]') && this.els.popover.dataset.open === 'true') {
          this.els.popover.dataset.open = 'false';
        }
      });

      this.els.scrubber.addEventListener('click', (e) => {
        const rect = this.els.scrubber.getBoundingClientRect();
        if (rect.width <= 0 || !this.bridge.durationMs) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        this.bridge.seekToMs(Math.round(ratio * this.bridge.durationMs));
      });

      this.els.lrcFile.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) this.els.lrcTextarea.value = await file.text();
      });

      this.els.kPreview.addEventListener('click', () => {
        const nextIdx = this.activeIdx + 1;
        if (this.parsed.lines && this.parsed.lines[nextIdx] && this.parsed.lines[nextIdx].startMs >= 0) {
          this.bridge.seekToMs(Math.max(0, this.parsed.lines[nextIdx].startMs - (this.prefs.offsetMs || 0)));
        }
      });

      this.els.viewport.addEventListener(
        'wheel',
        (e) => {
          if (!this.isOpen || this.isIsland || this.lineNodes.length === 0) return;
          const vpH = this.els.viewport.clientHeight;
          const trackH = this.els.lyricsTrack.scrollHeight;
          const maxScroll = Math.max(0, trackH - vpH);
          if (vpH <= 0 || maxScroll <= 0) return;

          e.preventDefault();
          const delta =
            e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * vpH : e.deltaY;

          this.isUserScrolling = true;
          this.els.viewport.dataset.scrolling = 'true';
          this.scrollY = Math.max(0, Math.min(maxScroll, this.scrollY + delta));

          if (!this.settings.reducedMotion) {
            this.els.lyricsTrack.style.transition = 'transform 0.12s ease-out';
          }
          this.els.lyricsTrack.style.transform = `translateY(${-this.scrollY}px)`;

          clearTimeout(this.userScrollTimer);
          this.userScrollTimer = setTimeout(() => {
            this.cancelUserScroll({ snap: true });
          }, 2600);
        },
        { passive: false }
      );

      this.els.emberVideo.addEventListener('playing', () => {
        if (this.els.emberGroup) this.els.emberGroup.dataset.hasVideo = 'true';
      });
      this.els.emberVideo.addEventListener('loadeddata', () => {
        if (this.els.emberGroup && !this.els.emberVideo.paused) {
          this.els.emberGroup.dataset.hasVideo = 'true';
        }
      });
      this.els.emberVideo.addEventListener('error', () => {
        this.clearEmberVideo();
      });
    }

    handleAction(action) {
      switch (action) {
        case 'close':
          this.setOpen(false);
          break;
        case 'playpause':
          this.bridge.togglePlayPause();
          break;
        case 'next':
          this.bridge.nextTrack();
          break;
        case 'prev':
          this.bridge.prevTrack();
          break;
        case 'shuffle': {
          const res = this.bridge.toggleShuffle();
          if (!res.ok) this.showToast('Shuffle unavailable here');
          break;
        }
        case 'repeat-one':
          this.bridge.toggleRepeatOne().then((res) => {
            if (!res || res.busy) return;
            if (!res.ok) this.showToast('Repeat One unavailable here');
            else this.showToast(res.repeatMode === 'one' ? 'Repeat One: On' : 'Repeat: Off');
          });
          break;
        case 'jump-next': {
          const nextIdx = this.activeIdx + 1;
          if (this.parsed.lines && this.parsed.lines[nextIdx] && this.parsed.lines[nextIdx].startMs >= 0) {
            this.bridge.seekToMs(Math.max(0, this.parsed.lines[nextIdx].startMs - (this.prefs.offsetMs || 0)));
          }
          break;
        }
        case 'toggle-island':
          this.isIsland = !this.isIsland;
          this.els.root.dataset.island = String(this.isIsland);
          this.els.popover.dataset.open = 'false';
          if (this.isIsland) {
            this.pauseKineticShuffleTimer();
            this.cancelUserScroll();
            this.syncEmberMedia();
          } else {
            this.scrollToActive();
            this.syncEmberMedia();
            if (this.settings.stage === 'ember-drift') {
              this.renderKineticPhrase(this.activeIdx, true);
            }
            if (this.kineticShuffleActive && this.isOpen && !this.kineticShuffleTimer) {
              this.scheduleNextKineticShuffle();
            }
          }
          break;
        case 'toggle-kinetic-shuffle':
          this.toggleKineticShuffle();
          break;
        case 'toggle-pip':
          this.togglePiP();
          break;
        case 'toggle-popover':
          this.els.popover.dataset.open =
            this.els.popover.dataset.open === 'true' ? 'false' : 'true';
          break;
        case 'nudge-back':
          this.nudgeOffset(-50);
          break;
        case 'nudge-fwd':
          this.nudgeOffset(50);
          break;
        case 'refresh-lyrics':
          this.els.popover.dataset.open = 'false';
          if (this.track) this.handleTrack(this.track, true);
          break;
        case 'open-lrc-modal':
          this.els.popover.dataset.open = 'false';
          this.els.lrcTextarea.value = this.prefs.customLrc || '';
          this.els.lrcModal.dataset.open = 'true';
          break;
        case 'close-lrc-modal':
          this.els.lrcModal.dataset.open = 'false';
          break;
        case 'save-custom-lrc':
          this.saveCustomLrc(this.els.lrcTextarea.value);
          this.els.lrcModal.dataset.open = 'false';
          break;
      }
    }

    setOpen(open) {
      this.isOpen = Boolean(open);
      this.els.root.dataset.open = String(this.isOpen);
      this.bridge.setStageOpen(this.isOpen);
      if (this.isOpen) {
        this.bridge.inspectNow();
        this.startTimer();
        this.syncEmberMedia();
        setTimeout(() => {
          this.scrollToActive();
          if (this.settings.stage === 'ember-drift') {
            this.renderKineticPhrase(this.activeIdx, true);
          }
        }, 40);
        if (this.kineticShuffleActive && !this.isIsland && !this.kineticShuffleTimer) {
          this.scheduleNextKineticShuffle();
        }
      } else {
        this.pauseKineticShuffleTimer();
        this.cancelUserScroll();
        this.syncEmberMedia();
        if (!this.pipWindow) this.stopTimer();
      }
    }

    toggleOpen() {
      this.setOpen(!this.isOpen);
    }

    setStage(stageId, { fromShuffle = false } = {}) {
      if (!STAGES.some((s) => s.id === stageId)) return;
      if (!fromShuffle && this.kineticShuffleActive) {
        this.stopKineticShuffle();
      }

      const prevStage = this.settings.stage;
      if (prevStage !== stageId) {
        this.cancelUserScroll();
      }
      const isKineticMorph =
        prevStage !== stageId &&
        KINETIC_STAGES.includes(prevStage) &&
        KINETIC_STAGES.includes(stageId) &&
        this.isOpen &&
        !this.isIsland &&
        !this.settings.reducedMotion;

      clearTimeout(this.stageMorphTimer);
      this.stageMorphTimer = null;

      if (isKineticMorph) {
        this.pendingStageId = stageId;
        this.updateStagePillsUI(stageId);
        chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { stage: stageId } }).catch(() => {});
        this.syncEmberMedia();
        this.els.root.dataset.kMorph = 'out';
        this.stageMorphTimer = setTimeout(() => {
          this.stageMorphTimer = null;
          this.pendingStageId = null;
          this.applySettings({ ...this.settings, stage: stageId });
          this.renderKineticPhrase(this.activeIdx, true);
          delete this.els.root.dataset.kMorph;
        }, 240);
        return;
      }

      this.pendingStageId = null;
      delete this.els.root.dataset.kMorph;
      this.applySettings({ ...this.settings, stage: stageId });
      chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: { stage: stageId } }).catch(() => {});
      setTimeout(() => {
        this.scrollToActive();
        this.renderKineticPhrase(this.activeIdx, true);
      }, 40);
    }

    cycleStage(dir = 1) {
      const curr = this.pendingStageId || this.settings.stage;
      const idx = STAGES.findIndex((s) => s.id === curr);
      const next = STAGES[(idx + dir + STAGES.length) % STAGES.length];
      this.setStage(next.id);
    }

    buildShuffledKineticBag(excludeId = null) {
      const pool = excludeId
        ? KINETIC_STAGES.filter((id) => id !== excludeId)
        : [...KINETIC_STAGES];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool;
    }

    nextShuffledKineticStage() {
      const curr = this.pendingStageId || this.settings.stage;
      if (this.kineticShuffleBag.length === 0) {
        const nextBag = this.buildShuffledKineticBag(null);
        if (nextBag[0] === curr && nextBag.length > 1) {
          const swapIdx = 1 + Math.floor(Math.random() * (nextBag.length - 1));
          [nextBag[0], nextBag[swapIdx]] = [nextBag[swapIdx], nextBag[0]];
        }
        this.kineticShuffleBag = nextBag;
      }
      return this.kineticShuffleBag.shift();
    }

    pauseKineticShuffleTimer() {
      clearTimeout(this.kineticShuffleTimer);
      this.kineticShuffleTimer = null;
    }

    scheduleNextKineticShuffle(delayMs) {
      this.pauseKineticShuffleTimer();
      if (!this.kineticShuffleActive || !this.isOpen || this.isIsland) return;

      const waitMs =
        typeof delayMs === 'number'
          ? delayMs
          : KINETIC_SHUFFLE_MIN_MS +
            Math.floor(Math.random() * (KINETIC_SHUFFLE_MAX_MS - KINETIC_SHUFFLE_MIN_MS + 1));

      this.kineticShuffleTimer = setTimeout(() => {
        this.kineticShuffleTimer = null;
        if (!this.kineticShuffleActive || !this.isOpen || this.isIsland) return;
        const nextId = this.nextShuffledKineticStage();
        this.setStage(nextId, { fromShuffle: true });
        this.scheduleNextKineticShuffle();
      }, waitMs);
    }

    stopKineticShuffle({ notify = false } = {}) {
      this.kineticShuffleActive = false;
      this.pauseKineticShuffleTimer();
      this.kineticShuffleBag = [];
      if (this.els.kineticShuffleBtn) {
        this.els.kineticShuffleBtn.setAttribute('aria-pressed', 'false');
      }
      if (notify) this.showToast('Stage Shuffle: Off');
    }

    toggleKineticShuffle() {
      if (this.kineticShuffleActive) {
        this.stopKineticShuffle({ notify: true });
        return;
      }

      this.kineticShuffleActive = true;
      if (this.els.kineticShuffleBtn) {
        this.els.kineticShuffleBtn.setAttribute('aria-pressed', 'true');
      }

      const currStage = this.pendingStageId || this.settings.stage;
      if (KINETIC_STAGES.includes(currStage)) {
        this.kineticShuffleBag = this.buildShuffledKineticBag(currStage);
        this.scheduleNextKineticShuffle(KINETIC_SHUFFLE_FIRST_DELAY_MS);
        this.showToast('Stage Shuffle: On (starts in 10s)');
      } else {
        this.kineticShuffleBag = this.buildShuffledKineticBag(null);
        const firstStage = this.kineticShuffleBag.shift();
        this.setStage(firstStage, { fromShuffle: true });
        this.scheduleNextKineticShuffle(KINETIC_SHUFFLE_FIRST_DELAY_MS);
        const label = STAGES.find((s) => s.id === firstStage)?.label || 'Kinetic';
        this.showToast(`Stage Shuffle: ${label} (next in 10s)`);
      }
    }

    updateStagePillsUI(activeStageId) {
      // Never call scrollIntoView() here — prevents shifting the whole stage horizontally!
      this.shadow.querySelectorAll('[data-stage-btn]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.stageBtn === activeStageId));
      });
    }

    applySettings(next) {
      const prevReduced = Boolean(this.settings.reducedMotion);
      this.settings = { ...this.settings, ...next };
      if (!STAGES.some((s) => s.id === this.settings.stage)) {
        this.settings.stage = 'apple-glass';
      }
      this.els.root.dataset.stage = this.settings.stage;
      this.els.root.dataset.reducedMotion = String(Boolean(this.settings.reducedMotion));
      this.updateStagePillsUI(this.pendingStageId || this.settings.stage);
      this.syncEmberMedia();
      if (this.isOpen && this.settings.stage === 'ember-drift' && prevReduced !== Boolean(this.settings.reducedMotion)) {
        this.renderKineticPhrase(this.activeIdx, true);
      }
    }

    nudgeOffset(delta) {
      this.prefs.offsetMs = (this.prefs.offsetMs || 0) + delta;
      this.els.offsetLabel.textContent = `${this.prefs.offsetMs >= 0 ? '+' : ''}${this.prefs.offsetMs}ms`;
      if (this.trackKey) {
        chrome.runtime.sendMessage({
          type: 'SAVE_TRACK_PREFS',
          trackKey: this.trackKey,
          prefs: { offsetMs: this.prefs.offsetMs },
        }).catch(() => {});
      }
      this.showToast(`Sync: ${this.prefs.offsetMs >= 0 ? '+' : ''}${this.prefs.offsetMs}ms`);
    }

    saveCustomLrc(text) {
      const cleaned = (text || '').trim();
      this.prefs.customLrc = cleaned;
      if (this.trackKey) {
        chrome.runtime.sendMessage({
          type: 'SAVE_TRACK_PREFS',
          trackKey: this.trackKey,
          prefs: { customLrc: cleaned },
        }).catch(() => {});
      }
      this.renderParsedLyrics();
      this.showToast(cleaned ? 'Custom .LRC saved' : 'Reverted to LRCLIB');
    }

    setPlayState(playing) {
      this.els.root.dataset.playing = String(Boolean(playing));
      const icon = playing ? '❚❚' : '▶';
      this.els.playBtn.textContent = icon;
      this.els.islandPlay.textContent = icon;
      this.syncEmberMedia();
    }

    setPlaybackModes({ shuffle, repeatMode }) {
      if (this.els.shuffleBtn) {
        this.els.shuffleBtn.setAttribute('aria-pressed', String(Boolean(shuffle)));
        this.els.shuffleBtn.title = shuffle ? 'Shuffle: On' : 'Shuffle: Off';
      }
      if (this.els.repeatBtn) {
        const mode = repeatMode || 'off';
        this.els.repeatBtn.dataset.repeat = mode;
        this.els.repeatBtn.setAttribute('aria-pressed', String(mode === 'one'));
        this.els.repeatBtn.title =
          mode === 'one'
            ? 'Repeat One: On (click to turn off)'
            : mode === 'all'
            ? 'Repeat All (click for Repeat One)'
            : 'Repeat This One';
      }
    }

    async handleTrack(track, forceRefresh = false) {
      this.track = track;
      this.trackKey = window.CadenceLyricsEngine.makeTrackKey(track.artist, track.title);
      this.clearEmberVideo();
      this.els.title.textContent = track.title || 'Unknown Track';
      this.els.artist.textContent = track.artist || '';
      this.els.kWatermark.innerHTML = `<strong>${this.escapeHtml(track.title || '')}</strong><span>— ${this.escapeHtml(track.artist || '')}</span>`;
      this.els.timeDur.textContent = formatTime(track.durationMs || 0);
      this.els.sourceLabel.textContent = 'Searching…';

      this.els.linesContainer.innerHTML = `
        <div class="cadence-empty">
          <h3>Loading lyrics…</h3>
          <p>Checking IndexedDB cache &amp; LRCLIB.</p>
        </div>
      `;
      this.lineNodes = [];
      this.activeIdx = -2;

      await this.updateCoverAndMesh(track);

      try {
        const prefRes = await chrome.runtime.sendMessage({
          type: 'GET_TRACK_PREFS',
          trackKey: this.trackKey,
        });
        if (this.track && this.track.title !== track.title) return;
        this.prefs = (prefRes && prefRes.ok && prefRes.prefs) || { offsetMs: 0, customLrc: '' };
        this.els.offsetLabel.textContent = `${this.prefs.offsetMs >= 0 ? '+' : ''}${this.prefs.offsetMs}ms`;

        const lyr = await window.CadenceLyricsEngine.getLyrics(track, forceRefresh);
        if (this.track && this.track.title !== track.title) return;

        this.rawLyrics = lyr;
        this.renderParsedLyrics();
      } catch {
        this.els.sourceLabel.textContent = 'Offline';
      }
    }

    async updateCoverAndMesh(track) {
      let dataUrl = null;
      if (track.coverUrl || track.title) {
        try {
          const res = await chrome.runtime.sendMessage({
            type: 'FETCH_COVER_DATA_URL',
            url: track.coverUrl,
            track,
          });
          if (res && res.ok) dataUrl = res.dataUrl;
        } catch {
          dataUrl = null;
        }
      }
      if (this.track && this.track.title !== track.title) return;

      this.coverDataUrl = dataUrl;
      const artSrc = dataUrl || track.coverUrl || '';
      this.els.root.dataset.hasCover = artSrc ? 'true' : 'false';

      if (artSrc) {
        this.els.coverImg.src = artSrc;
        this.els.vinylImg.src = artSrc;
        this.els.islandArt.src = artSrc;
        if (this.els.glassArt) this.els.glassArt.src = artSrc;
        if (this.els.emberArt) this.els.emberArt.src = artSrc;
      } else {
        this.els.coverImg.removeAttribute('src');
        this.els.vinylImg.removeAttribute('src');
        this.els.islandArt.removeAttribute('src');
        if (this.els.glassArt) this.els.glassArt.removeAttribute('src');
        if (this.els.emberArt) this.els.emberArt.removeAttribute('src');
      }
      this.syncEmberMedia();

      this.colors = await window.CadenceColorExtractor.extractColors(artSrc);
      if (this.track && this.track.title !== track.title) return;

      const r = this.els.root;
      const hexToRgb = (hex) => {
        const m = String(hex || '').match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : this.colors.accentRgb;
      };
      r.style.setProperty('--mesh-1', this.colors.mesh1);
      r.style.setProperty('--mesh-2', this.colors.mesh2);
      r.style.setProperty('--mesh-2-rgb', hexToRgb(this.colors.mesh2));
      r.style.setProperty('--mesh-3', this.colors.mesh3);
      r.style.setProperty('--mesh-4', this.colors.mesh4);
      r.style.setProperty('--accent', this.colors.accent);
      r.style.setProperty('--accent-rgb', this.colors.accentRgb);
      r.style.setProperty('--bg-base', this.colors.bgBase);

      this.syncPiPHeader();
    }

    renderParsedLyrics() {
      const dur = this.track?.durationMs || this.bridge.durationMs || 0;
      if (this.prefs.customLrc) {
        this.parsed = window.CadenceLyricsEngine.parseLrc(this.prefs.customLrc, dur);
        this.els.sourceLabel.textContent = 'Custom .LRC';
      } else if (this.rawLyrics.syncedLyrics) {
        this.parsed = window.CadenceLyricsEngine.parseLrc(this.rawLyrics.syncedLyrics, dur);
        this.els.sourceLabel.textContent = this.rawLyrics.source || 'LRCLIB';
      } else if (this.rawLyrics.plainLyrics) {
        this.parsed = window.CadenceLyricsEngine.parsePlain(this.rawLyrics.plainLyrics);
        this.els.sourceLabel.textContent = 'Plain Text';
      } else {
        this.parsed = { mode: 'none', lines: [] };
        this.els.sourceLabel.textContent = 'Not Found';
      }

      this.els.linesContainer.innerHTML = '';
      this.lineNodes = [];
      this.activeIdx = -2;
      this.cancelUserScroll();
      this.scrollY = 0;
      this.els.lyricsTrack.style.transform = 'translateY(0px)';

      if (this.parsed.mode === 'none' || this.parsed.lines.length === 0) {
        this.els.linesContainer.innerHTML = `
          <div class="cadence-empty">
            <h3>No synced lyrics found</h3>
            <p>Instrumental or unlisted release. You can retry or paste your own <code>.lrc</code> file.</p>
            <div style="display:flex;gap:8px">
              <button class="cadence-mini-btn" type="button" data-action="refresh-lyrics">Retry</button>
              <button class="cadence-mini-btn" type="button" data-action="open-lrc-modal">Paste .LRC</button>
            </div>
          </div>
        `;
        this.els.islandCurr.textContent = this.track?.title || 'No lyrics';
        this.els.islandNext.textContent = this.track?.artist || '';
        this.renderKineticPhrase(-1, true);
        this.rebuildPiPLines();
        return;
      }

      const INDENT_LINE_POOL = [3, 4, 5, 6, 7, 8];
      const pickBlockLen = () => INDENT_LINE_POOL[Math.floor(Math.random() * INDENT_LINE_POOL.length)];
      const switchIndices = new Set();
      let cursor = pickBlockLen();
      while (cursor < this.parsed.lines.length) {
        let target = cursor;
        const targetClean = String(this.parsed.lines[target]?.text || '').replace(/^v2:\s*/i, '').trim();
        if (this.isWrappedInParens(targetClean) && target + 1 < this.parsed.lines.length) {
          target += 1;
        }
        switchIndices.add(target);
        cursor = target + pickBlockLen();
      }

      const frag = document.createDocumentFragment();
      let isRightAlign = false;
      let prevWasV2 = false;

      for (let i = 0; i < this.parsed.lines.length; i++) {
        const line = this.parsed.lines[i];
        let displayText = line.text || '';
        const isV2 = /^v2:\s*/i.test(displayText);
        if (isV2) {
          displayText = displayText.replace(/^v2:\s*/i, '').trim();
        }
        if ((isV2 && !prevWasV2) || switchIndices.has(i)) {
          isRightAlign = !isRightAlign;
        }

        const p = document.createElement('p');
        p.className = 'cadence-line';
        p.dir = 'auto';
        p.textContent = displayText;
        p.dataset.align = isRightAlign ? 'right' : 'left';
        if (this.isWrappedInParens(displayText)) {
          p.dataset.backing = 'true';
        }
        if (line.startMs >= 0) {
          p.dataset.startMs = String(line.startMs);
        }
        prevWasV2 = isV2;
        frag.appendChild(p);
        this.lineNodes.push(p);
      }
      this.els.linesContainer.appendChild(frag);
      this.rebuildPiPLines();
      if (this.parsed.mode === 'plain') {
        this.renderKineticPhrase(0, true);
      }
      this.tick();
    }

    cancelUserScroll({ snap = false } = {}) {
      clearTimeout(this.userScrollTimer);
      this.userScrollTimer = null;
      this.isUserScrolling = false;
      if (this.els.viewport) {
        delete this.els.viewport.dataset.scrolling;
      }
      if (this.els.lyricsTrack) {
        this.els.lyricsTrack.style.transition = '';
      }
      if (snap) {
        this.scrollToActive();
      }
    }

    scrollToActive() {
      if (this.isUserScrolling) return;
      if (this.activeIdx < 0 || !this.lineNodes[this.activeIdx]) {
        this.scrollY = 0;
        this.els.lyricsTrack.style.transform = 'translateY(0px)';
        return;
      }
      const vpH = this.els.viewport.clientHeight;
      if (vpH <= 0) return;
      const offset = Math.max(0, this.lineNodes[this.activeIdx].offsetTop - vpH * 0.36);
      this.scrollY = offset;
      this.els.lyricsTrack.style.transform = `translateY(${-offset}px)`;
    }

    startTimer() {
      if (this.rafId || this.syncTimer) return;
      const loop = () => {
        if (!this.isOpen && !this.pipWindow) {
          this.rafId = null;
          return;
        }
        this.tick();
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
      // Fallback interval keeps Document PiP synced if tab is minimized
      this.syncTimer = setInterval(() => {
        if (document.hidden) this.tick();
      }, 90);
    }

    stopTimer() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.syncTimer) {
        clearInterval(this.syncTimer);
        this.syncTimer = null;
      }
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    getRapidLineTiming(currLine, nextLine, durMs = 0) {
      const startMs = currLine.startMs;
      const rawEnd =
        nextLine && nextLine.startMs > startMs
          ? nextLine.startMs
          : currLine.endMs > startMs
          ? currLine.endMs
          : durMs > startMs
          ? durMs
          : startMs + 4000;
      const gapMs = Math.max(180, rawEnd - startMs);

      if (currLine.words && currLine.words.length > 0) {
        const words = currLine.words;
        const firstStart = words[0].startMs;
        const lastStart = words[words.length - 1].startMs;
        const avgWordMs =
          words.length > 1
            ? Math.max(180, Math.min(680, (lastStart - firstStart) / (words.length - 1)))
            : 550;
        const wordTailMs = Math.max(320, Math.min(750, avgWordMs * 1.15));
        const sungEndMs = Math.min(rawEnd, Math.max(startMs + 240, lastStart + wordTailMs));
        return {
          sungSpanMs: Math.max(180, sungEndMs - startMs),
          sungEndMs,
          rawEnd,
          hasInstrumentalTail: rawEnd - sungEndMs > 1200,
        };
      }

      const cleanText = (currLine.text || '').trim();
      const words = cleanText.split(/\s+/).filter(Boolean);
      const wordCount = Math.max(1, words.length);
      const charCount = cleanText.replace(/\s+/g, '').length;
      const estVocalMs = Math.min(5600, Math.max(750, wordCount * 270 + charCount * 24 + 320));
      const naturalFlowLimit = Math.max(estVocalMs * 1.35, estVocalMs + 450);
      const sungSpanMs = gapMs <= naturalFlowLimit ? gapMs : Math.min(gapMs, estVocalMs);
      const sungEndMs = startMs + sungSpanMs;

      return {
        sungSpanMs: Math.max(180, sungSpanMs),
        sungEndMs,
        rawEnd,
        hasInstrumentalTail: rawEnd - sungEndMs > 1200,
      };
    }

    dismissRapidIdlePhrase() {
      const activeSlot = this.activeKineticSlot;
      if (!activeSlot || !activeSlot.innerHTML || activeSlot.classList.contains('is-exiting')) return;
      activeSlot.style.setProperty('--rapid-exit', '160ms');
      activeSlot.classList.remove('is-entering');
      activeSlot.classList.add('is-exiting');
      clearTimeout(this.kineticExitTimer);
      this.kineticExitTimer = setTimeout(() => {
        activeSlot.classList.remove('is-exiting');
        activeSlot.innerHTML = '';
      }, 175);
      this.activeWordSpans = [];
      this.hotWordIdx = -1;
    }

    clearEmberVideo() {
      const vid = this.els.emberVideo;
      if (this.els.emberGroup) this.els.emberGroup.dataset.hasVideo = 'false';
      if (vid) {
        try {
          vid.pause();
        } catch {}
        if (vid.srcObject) vid.srcObject = null;
        if (vid.hasAttribute('src')) {
          vid.removeAttribute('src');
          vid.load();
        }
      }
      this.emberVideoSrc = '';
      this.emberVideoNode = null;
    }

    syncEmberMedia() {
      const isEmberActive =
        this.isOpen &&
        !this.isIsland &&
        (this.settings.stage === 'ember-drift' || this.pendingStageId === 'ember-drift');

      if (!isEmberActive) {
        this.clearEmberVideo();
        return;
      }

      const artSrc = this.coverDataUrl || this.track?.coverUrl || '';
      if (this.els.emberArt) {
        if (artSrc) {
          if (this.els.emberArt.getAttribute('src') !== artSrc) {
            this.els.emberArt.src = artSrc;
          }
        } else {
          this.els.emberArt.removeAttribute('src');
        }
      }

      if (IS_YTM || !this.els.emberVideo) {
        this.clearEmberVideo();
        return;
      }

      const srcVideo = document.querySelector('[aria-label="Now playing view"] video, aside video');
      if (!srcVideo) {
        if (this.emberVideoNode || this.emberVideoSrc) this.clearEmberVideo();
        return;
      }

      const vid = this.els.emberVideo;
      const directSrc = srcVideo.currentSrc || srcVideo.src || '';

      if (srcVideo.srcObject && (this.emberVideoNode !== srcVideo || vid.srcObject !== srcVideo.srcObject)) {
        vid.removeAttribute('src');
        vid.srcObject = srcVideo.srcObject;
        this.emberVideoNode = srcVideo;
        this.emberVideoSrc = 'srcObject';
        this.els.emberGroup.dataset.hasVideo = 'true';
      } else if (directSrc && !directSrc.startsWith('blob:')) {
        if (this.emberVideoSrc !== directSrc || this.emberVideoNode !== srcVideo) {
          vid.srcObject = null;
          vid.src = directSrc;
          this.emberVideoNode = srcVideo;
          this.emberVideoSrc = directSrc;
        }
      } else if (
        directSrc &&
        directSrc.startsWith('blob:') &&
        (this.emberVideoNode !== srcVideo || this.emberVideoSrc !== directSrc)
      ) {
        try {
          const streamFn = srcVideo.captureStream || srcVideo.mozCaptureStream;
          const stream = typeof streamFn === 'function' ? streamFn.call(srcVideo) : null;
          if (stream && stream.getVideoTracks().length > 0) {
            vid.removeAttribute('src');
            vid.srcObject = stream;
            this.emberVideoNode = srcVideo;
            this.emberVideoSrc = directSrc;
            this.els.emberGroup.dataset.hasVideo = 'true';
          } else {
            this.clearEmberVideo();
            return;
          }
        } catch {
          this.clearEmberVideo();
          return;
        }
      }

      if (this.bridge.isPlaying) {
        vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    }

    isWrappedInParens(str) {
      const t = String(str || '').trim();
      if (t.length < 2 || t[0] !== '(' || t[t.length - 1] !== ')') return false;
      let depth = 0;
      for (let i = 0; i < t.length; i++) {
        if (t[i] === '(') depth++;
        else if (t[i] === ')') {
          depth--;
          if (depth === 0 && i < t.length - 1) return false;
        }
      }
      return depth === 0;
    }

    triggerGlassWave(idx) {
      if (this.settings.stage !== 'apple-glass' || this.settings.reducedMotion || this.isUserScrolling) return;
      if (!this.lineNodes.length || idx < 0) return;

      const start = Math.max(0, idx - 2);
      const end = Math.min(this.lineNodes.length - 1, idx + 10);

      for (let i = 0; i < this.lineNodes.length; i++) {
        this.lineNodes[i].classList.remove('is-waving');
      }
      void this.els.linesContainer.offsetWidth;

      for (let i = start; i <= end; i++) {
        const el = this.lineNodes[i];
        const delayMs = Math.min(240, Math.max(0, i - idx) * 35);
        el.style.setProperty('--wave-delay', `${delayMs}ms`);
        el.classList.add('is-waving');
      }
    }

    pickEmberHeroWord(text) {
      const cleanLine = String(text || '').replace(/^v2:\s*/i, '').trim();
      const words = cleanLine.split(/\s+/).filter(Boolean);
      if (words.length === 0) return { before: '', hero: '', after: '' };

      const fillers = new Set([
        'the', 'and', 'that', 'with', 'your', 'from', 'this', 'they', 'them',
        'then', 'than', 'were', 'been', 'have', 'into', 'what', 'when', 'where',
        'which', 'their', 'there', 'about', 'would', 'could', 'should',
      ]);

      let heroIdx = -1;
      let bestLen = 0;
      for (let i = 0; i < words.length; i++) {
        const clean = words[i].replace(/[^\p{L}\p{N}]/gu, '');
        const len = clean.length;
        if (len >= 4 && !fillers.has(clean.toLowerCase())) {
          if (len > bestLen) {
            bestLen = len;
            heroIdx = i;
          }
        }
      }
      if (heroIdx === -1) heroIdx = words.length - 1;

      return {
        before: words.slice(0, heroIdx).join(' '),
        hero: words[heroIdx],
        after: words.slice(heroIdx + 1).join(' '),
      };
    }

    renderEmberPosterLine(idx, instant = false) {
      if (!this.els.emberWorldA || !this.els.emberWorldB) return;

      const layerIn = this.emberToggle ? this.els.emberWorldA : this.els.emberWorldB;
      const layerOut = this.emberToggle ? this.els.emberWorldB : this.els.emberWorldA;
      this.emberToggle = !this.emberToggle;

      clearTimeout(this.emberExitTimer);
      if (!instant && layerOut.innerHTML) {
        layerOut.classList.remove('is-entering');
        layerOut.classList.add('is-exiting');
        this.emberExitTimer = setTimeout(() => {
          layerOut.classList.remove('is-exiting');
          layerOut.innerHTML = '';
        }, 440);
      } else {
        layerOut.classList.remove('is-entering', 'is-exiting');
        layerOut.innerHTML = '';
      }

      const currLine = idx >= 0 && this.parsed.lines[idx] ? this.parsed.lines[idx] : null;
      const nextLine =
        this.parsed.mode === 'plain'
          ? this.parsed.lines.length > 1
            ? this.parsed.lines[1]
            : null
          : idx + 1 < this.parsed.lines.length
          ? this.parsed.lines[idx + 1]
          : null;

      let text = '';
      if (this.parsed.mode === 'plain' && this.parsed.lines.length > 0) {
        text = this.parsed.lines[0].text;
      } else if (currLine) {
        text = currLine.text;
      } else if (this.parsed.lines.length > 0) {
        text = this.track?.title || 'Instrumental';
      } else {
        text = this.track?.title || 'Listening…';
      }

      const previewText = nextLine ? String(nextLine.text || '').replace(/^v2:\s*/i, '').trim() : '';
      this.els.kPreview.textContent = previewText ? `Next → ${previewText}` : '';

      const { before, hero, after } = this.pickEmberHeroWord(text);
      layerIn.classList.remove('is-exiting', 'is-entering');
      layerIn.innerHTML = `
        <div class="ember-poster" dir="auto">
          ${before ? `<div class="ember-poster-sub ember-poster-pre">${this.escapeHtml(before)}</div>` : ''}
          <div class="ember-poster-hero">${this.escapeHtml(hero)}</div>
          ${after ? `<div class="ember-poster-sub ember-poster-post">${this.escapeHtml(after)}</div>` : ''}
        </div>
      `;
      void layerIn.offsetWidth;
      layerIn.classList.add('is-entering');
    }

    renderKineticPhrase(idx, instant = false) {
      const currStage = STAGES.find((s) => s.id === this.settings.stage);
      if (!currStage || !currStage.kinetic) return;
      if (currStage.id === 'ember-drift') {
        this.renderEmberPosterLine(idx, instant);
        return;
      }
      const isRapid = currStage.id === 'rapid-shutter';
      this.rapidDismissedIdx = -2;

      const slotIn = this.kineticToggle ? this.els.kSlotA : this.els.kSlotB;
      const slotOut = this.kineticToggle ? this.els.kSlotB : this.els.kSlotA;
      this.kineticToggle = !this.kineticToggle;
      this.activeKineticSlot = slotIn;

      const currLine = idx >= 0 && this.parsed.lines[idx] ? this.parsed.lines[idx] : null;
      const nextLine =
        this.parsed.mode === 'plain'
          ? this.parsed.lines.length > 1
            ? this.parsed.lines[1]
            : null
          : idx + 1 < this.parsed.lines.length
          ? this.parsed.lines[idx + 1]
          : null;

      const durMs = this.bridge.durationMs || this.track?.durationMs || 0;
      const rapidTiming =
        isRapid && this.parsed.mode === 'synced' && currLine
          ? this.getRapidLineTiming(currLine, nextLine, durMs)
          : null;
      const gapMs = rapidTiming
        ? rapidTiming.sungSpanMs
        : currLine && nextLine && nextLine.startMs > currLine.startMs
        ? Math.max(140, nextLine.startMs - currLine.startMs)
        : currLine
        ? Math.max(200, currLine.endMs - currLine.startMs)
        : 1800;
      const rapidExitMs = Math.max(35, Math.min(110, Math.round(gapMs * 0.14)));

      // Dismiss outgoing slot cleanly (compressed exit on Rapid so fast bars never collide)
      clearTimeout(this.kineticExitTimer);
      if (!instant && slotOut.innerHTML) {
        if (isRapid) {
          slotOut.style.setProperty('--rapid-exit', `${rapidExitMs}ms`);
        }
        slotOut.classList.remove('is-entering');
        slotOut.classList.add('is-exiting');
        this.kineticExitTimer = setTimeout(() => {
          slotOut.classList.remove('is-exiting');
          slotOut.innerHTML = '';
        }, isRapid ? rapidExitMs + 10 : 560);
      } else {
        slotOut.classList.remove('is-entering', 'is-exiting');
        slotOut.innerHTML = '';
      }

      let text = '';
      let pos = 3;
      if (this.parsed.mode === 'plain' && this.parsed.lines.length > 0) {
        text = this.parsed.lines[0].text;
      } else if (currLine) {
        text = currLine.text;
        pos = idx % 4;
      } else if (this.parsed.lines.length > 0) {
        text = this.track?.title || 'Instrumental';
        pos = 3;
      } else {
        text = this.track?.title || 'Listening…';
        pos = 3;
      }

      const words = text.split(/\s+/).filter(Boolean);
      const longestWord = [...words].sort((a, b) => b.length - a.length)[0] || '';
      const wordSpans = words
        .map(
          (w, wi) =>
            `<span class="k-word-clip" style="--wi:${wi}"><span class="k-word">${this.escapeHtml(w)}</span></span>`
        )
        .join('');

      const rapidWordDurMs = Math.max(40, Math.min(130, Math.round(gapMs * 0.16)));
      const rapidStaggerMs =
        isRapid && words.length > 1
          ? Math.max(2, Math.min(16, Math.floor((gapMs * 0.34) / words.length)))
          : 0;
      const isDense = words.length > 8 || text.length > 44;

      const showDualNext = currStage.id === 'monolith-echo' || currStage.id === 'liquid-tide';
      const nextMarkup =
        showDualNext && nextLine
          ? `<div class="cadence-k-next" dir="auto" data-action="jump-next" title="Jump to next line">
               <span class="cadence-k-next-tag">Next</span>
               <span class="cadence-k-next-text">${this.escapeHtml(nextLine.text)}</span>
             </div>`
          : '';

      // If entering Rapid mid-instrumental tail after vocals finished, keep canvas clear until next line
      if (rapidTiming && rapidTiming.hasInstrumentalTail) {
        const lyricMs = this.bridge.getCurrentMs() + DEFAULT_SYNC_LEAD_MS + (this.prefs.offsetMs || 0);
        if (lyricMs > rapidTiming.sungEndMs + 260) {
          this.rapidDismissedIdx = idx;
          slotIn.classList.remove('is-entering', 'is-exiting');
          slotIn.innerHTML = '';
          this.activeWordSpans = [];
          this.hotWordIdx = -1;
          this.els.kPreview.textContent = nextLine ? `Next → ${nextLine.text}` : '';
          return;
        }
      }

      slotIn.dataset.pos = String(pos);
      if (isRapid) {
        slotIn.style.setProperty('--rapid-enter', `${rapidWordDurMs}ms`);
        slotIn.style.setProperty('--rapid-stagger', `${rapidStaggerMs}ms`);
      }
      slotIn.classList.remove('is-exiting', 'is-entering');
      slotIn.innerHTML = `
        <div class="cadence-k-stack">
          <div class="cadence-k-phrase" dir="auto" data-dense="${isDense}">
            <span class="k-rapid-edge" aria-hidden="true"></span>
            <span class="cadence-k-echo" aria-hidden="true">${this.escapeHtml(longestWord)}</span>
            ${wordSpans}
            <div class="k-mono-rule" aria-hidden="true"></div>
            <div class="k-rapid-rule" aria-hidden="true"></div>
          </div>
          ${nextMarkup}
        </div>
      `;
      // Force reflow so summon animation replays cleanly on every line
      void slotIn.offsetWidth;
      slotIn.classList.add('is-entering');

      this.activeWordSpans = isRapid ? Array.from(slotIn.querySelectorAll('.k-word')) : [];
      this.hotWordIdx = -1;

      this.els.kPreview.textContent = nextLine ? `Next → ${nextLine.text}` : '';
    }

    tick() {
      if (!this.isOpen && !this.pipWindow) return;

      const rawMs = this.bridge.getCurrentMs();
      const durMs = this.bridge.durationMs || this.track?.durationMs || 0;

      this.els.timeCurr.textContent = formatTime(rawMs);
      if (durMs > 0) {
        this.els.timeDur.textContent = formatTime(durMs);
        const pct = Math.max(0, Math.min(100, (rawMs / durMs) * 100));
        this.els.scrubberFill.style.width = `${pct.toFixed(2)}%`;
      }

      const isSynced = this.parsed.mode === 'synced' && this.parsed.lines.length > 0;
      const lyricMs = isSynced ? rawMs + DEFAULT_SYNC_LEAD_MS + (this.prefs.offsetMs || 0) : 0;

      if (isSynced) {
        const idx = window.CadenceLyricsEngine.findActiveIndex(this.parsed.lines, lyricMs);

        if (idx !== this.activeIdx) {
          this.activeIdx = idx;
          for (let i = 0; i < this.lineNodes.length; i++) {
            const el = this.lineNodes[i];
            el.dataset.state = i === idx ? 'active' : i < idx ? 'past' : 'upcoming';
          }
          this.scrollToActive();
          this.triggerGlassWave(idx);
          this.renderKineticPhrase(idx);

          const curr = idx >= 0 ? this.parsed.lines[idx] : null;
          const next = idx + 1 < this.parsed.lines.length ? this.parsed.lines[idx + 1] : null;
          this.els.islandCurr.textContent = curr ? curr.text : this.parsed.lines[0]?.text || '…';
          this.els.islandNext.textContent = next ? next.text : '';

          this.syncPiPActive(idx);
        }
      }

      // Drive timing-curve + ambient energy pulse for Monolith, Tide, and Rapid (no raw audio capture)
      const stage = this.settings.stage;
      const hasReactiveEnergy = stage === 'monolith-echo' || stage === 'liquid-tide' || stage === 'rapid-shutter';
      if (hasReactiveEnergy && !this.settings.reducedMotion) {
        const currLine = isSynced && this.activeIdx >= 0 ? this.parsed.lines[this.activeIdx] : null;
        const nextLine =
          isSynced && this.activeIdx + 1 < this.parsed.lines.length ? this.parsed.lines[this.activeIdx + 1] : null;
        const { energy, ambient } = this.energyEngine.update({
          line: currLine,
          nextLine,
          lyricMs,
          isPlaying: this.bridge.isPlaying,
          mode: this.parsed.mode,
          stage,
          nowPerf: performance.now(),
        });
        this.els.root.style.setProperty('--energy', energy.toFixed(3));
        this.els.root.style.setProperty('--ambient-pulse', ambient.toFixed(3));

        const rapidTiming =
          stage === 'rapid-shutter' && isSynced && currLine
            ? this.getRapidLineTiming(currLine, nextLine, durMs)
            : null;

        let lineProg = 0;
        if (stage === 'rapid-shutter' && isSynced && currLine && rapidTiming) {
          lineProg = Math.max(0, Math.min(1, (lyricMs - currLine.startMs) / rapidTiming.sungSpanMs));
        } else if (isSynced && nextLine) {
          if (currLine) {
            const span = Math.max(180, nextLine.startMs - currLine.startMs);
            const rawProg = Math.max(0, Math.min(1, (lyricMs - currLine.startMs) / span));
            lineProg = stage === 'rapid-shutter' ? rawProg : Math.pow(rawProg, 1.35);
          } else {
            const rawProg = Math.max(0, Math.min(1, 1 - (nextLine.startMs - lyricMs) / 3000));
            lineProg = stage === 'rapid-shutter' ? rawProg : Math.pow(rawProg, 1.35);
          }
        }
        this.els.root.style.setProperty('--line-progress', lineProg.toFixed(3));

        // Precision active-word/syllable contrast punch for Rapid (strictly locked to sung window)
        if (stage === 'rapid-shutter' && isSynced && currLine && rapidTiming) {
          if (this.activeWordSpans.length > 0) {
            let wIdx = -1;
            if (lyricMs >= rapidTiming.sungEndMs) {
              wIdx = this.activeWordSpans.length;
            } else if (currLine.words && currLine.words.length === this.activeWordSpans.length) {
              for (let i = currLine.words.length - 1; i >= 0; i--) {
                if (currLine.words[i].startMs <= lyricMs) {
                  wIdx = i;
                  break;
                }
              }
            } else {
              const rel = Math.max(0, Math.min(0.999, (lyricMs - currLine.startMs) / rapidTiming.sungSpanMs));
              wIdx = Math.floor(rel * this.activeWordSpans.length);
            }
            if (wIdx !== this.hotWordIdx) {
              this.hotWordIdx = wIdx;
              for (let i = 0; i < this.activeWordSpans.length; i++) {
                this.activeWordSpans[i].dataset.wstate = i < wIdx ? 'past' : i === wIdx ? 'hot' : 'upcoming';
              }
            }
          }

          if (
            rapidTiming.hasInstrumentalTail &&
            lyricMs > rapidTiming.sungEndMs + 260 &&
            this.rapidDismissedIdx !== this.activeIdx
          ) {
            this.rapidDismissedIdx = this.activeIdx;
            this.dismissRapidIdlePhrase();
          } else if (
            this.rapidDismissedIdx === this.activeIdx &&
            lyricMs <= rapidTiming.sungEndMs
          ) {
            this.rapidDismissedIdx = -2;
            this.renderKineticPhrase(this.activeIdx, true);
          }
        }
      } else {
        this.energyEngine.reset();
        this.els.root.style.setProperty('--energy', '0');
        this.els.root.style.setProperty('--ambient-pulse', '0');
        this.els.root.style.setProperty('--line-progress', this.settings.reducedMotion ? '1' : '0');
      }

      if (stage === 'ember-drift') {
        if (!IS_YTM && this.isOpen && !this.isIsland) {
          const nowPerf = performance.now();
          if (nowPerf - this.emberLastVideoCheck > 1200) {
            this.emberLastVideoCheck = nowPerf;
            this.syncEmberMedia();
          }
        }
      }
    }

    /* =========================================================
       DOCUMENT PICTURE-IN-PICTURE
       ========================================================= */
    async togglePiP() {
      if (this.pipWindow) {
        this.pipWindow.close();
        return;
      }
      if (!('documentPictureInPicture' in window)) {
        this.showToast('Document PiP unavailable — use Island mode (D)');
        return;
      }

      try {
        const pip = await window.documentPictureInPicture.requestWindow({
          width: 420,
          height: 540,
        });
        this.pipWindow = pip;

        const cssLink = pip.document.createElement('link');
        cssLink.rel = 'stylesheet';
        cssLink.href = chrome.runtime.getURL('styles.css');
        pip.document.head.appendChild(cssLink);

        pip.document.body.className = 'cadence-pip-body';
        pip.document.body.innerHTML = `
          <div class="cadence-pip-head">
            <div class="cadence-pip-meta">
              <img class="cadence-pip-art" id="pip-art" alt="" />
              <div style="min-width:0">
                <div class="cadence-pip-title" id="pip-title"></div>
                <div class="cadence-pip-artist" id="pip-artist"></div>
              </div>
            </div>
            <button class="cadence-btn cadence-btn--icon" id="pip-play" type="button">▶</button>
          </div>
          <div class="cadence-pip-viewport" id="pip-vp">
            <div class="cadence-pip-track" id="pip-track"></div>
          </div>
        `;

        pip.document.getElementById('pip-play').addEventListener('click', () => {
          this.bridge.togglePlayPause();
        });

        pip.document.getElementById('pip-track').addEventListener('click', (e) => {
          const line = e.target.closest('.cadence-line[data-start-ms]');
          if (line) {
            const ms = parseInt(line.dataset.startMs, 10);
            if (!Number.isNaN(ms) && ms >= 0) {
              this.bridge.seekToMs(Math.max(0, ms - (this.prefs.offsetMs || 0)));
            }
          }
        });

        pip.addEventListener('pagehide', () => {
          this.pipWindow = null;
          this.pipNodes = [];
          if (!this.isOpen) this.stopTimer();
        });

        this.syncPiPHeader();
        this.rebuildPiPLines();
        this.startTimer();
      } catch {
        this.showToast('Could not open PiP window');
      }
    }

    syncPiPHeader() {
      if (!this.pipWindow) return;
      const doc = this.pipWindow.document;
      doc.body.style.setProperty('--mesh-1', this.colors.mesh1);
      doc.body.style.setProperty('--mesh-2', this.colors.mesh2);
      doc.body.style.setProperty('--accent-rgb', this.colors.accentRgb);

      const titleEl = doc.getElementById('pip-title');
      const artistEl = doc.getElementById('pip-artist');
      const artEl = doc.getElementById('pip-art');
      const playEl = doc.getElementById('pip-play');

      if (titleEl) titleEl.textContent = this.track?.title || 'Cadence';
      if (artistEl) artistEl.textContent = this.track?.artist || '';
      if (playEl) playEl.textContent = this.bridge.isPlaying ? '❚❚' : '▶';
      if (artEl) {
        const src = this.coverDataUrl || this.track?.coverUrl || '';
        if (src) artEl.src = src;
        else artEl.removeAttribute('src');
      }
    }

    rebuildPiPLines() {
      if (!this.pipWindow) return;
      const trackEl = this.pipWindow.document.getElementById('pip-track');
      if (!trackEl) return;
      trackEl.innerHTML = '';
      this.pipNodes = [];

      const frag = this.pipWindow.document.createDocumentFragment();
      for (const line of this.parsed.lines) {
        const p = this.pipWindow.document.createElement('p');
        p.className = 'cadence-line';
        p.dir = 'auto';
        p.textContent = String(line.text || '').replace(/^v2:\s*/i, '').trim();
        if (line.startMs >= 0) p.dataset.startMs = String(line.startMs);
        frag.appendChild(p);
        this.pipNodes.push(p);
      }
      trackEl.appendChild(frag);
      this.syncPiPActive(this.activeIdx);
    }

    syncPiPActive(idx) {
      if (!this.pipWindow) return;
      const doc = this.pipWindow.document;
      const playEl = doc.getElementById('pip-play');
      if (playEl) playEl.textContent = this.bridge.isPlaying ? '❚❚' : '▶';

      for (let i = 0; i < this.pipNodes.length; i++) {
        this.pipNodes[i].dataset.state = i === idx ? 'active' : i < idx ? 'past' : 'upcoming';
      }
      const vp = doc.getElementById('pip-vp');
      const trackEl = doc.getElementById('pip-track');
      if (vp && trackEl && idx >= 0 && this.pipNodes[idx]) {
        const y = Math.max(0, this.pipNodes[idx].offsetTop - vp.clientHeight * 0.36);
        trackEl.style.transform = `translateY(${-y}px)`;
      }
    }

    showToast(msg) {
      this.els.toast.textContent = msg;
      this.els.toast.dataset.visible = 'true';
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        this.els.toast.dataset.visible = 'false';
      }, 2000);
    }

    async init() {
      this.mount();

      try {
        const res = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
        if (res && res.ok && res.settings) {
          this.applySettings(res.settings);
          if (res.settings.autoOpen) this.setOpen(true);
        }
      } catch {
        // Use defaults
      }

      this.bridge.onChange((evt, payload) => {
        if (evt === 'track') this.handleTrack(payload);
        else if (evt === 'cover') {
          this.track = payload;
          this.updateCoverAndMesh(payload);
        } else if (evt === 'playstate') {
          this.setPlayState(payload);
          this.syncPiPHeader();
        } else if (evt === 'modes') {
          this.setPlaybackModes(payload);
        }
      });

      this.bridge.start(() => this.toggleOpen());
      this.setPlaybackModes({ shuffle: this.bridge.shuffle, repeatMode: this.bridge.repeatMode });
      if (this.bridge.currentTrack) {
        this.setPlayState(this.bridge.isPlaying);
        this.handleTrack(this.bridge.currentTrack);
      }

      window.addEventListener(
        'keydown',
        (e) => {
          const shadowActive = this.shadow && this.shadow.activeElement;
          const isEdit = (el) => {
            if (!el) return false;
            const t = (el.tagName || '').toLowerCase();
            return t === 'input' || t === 'textarea' || el.isContentEditable;
          };
          if (isEdit(e.target) || isEdit(shadowActive)) return;

          if (e.altKey && e.key.toLowerCase() === 'l') {
            e.preventDefault();
            this.toggleOpen();
            return;
          }
          if (!this.isOpen) return;

          switch (e.key) {
            case 'Escape':
              e.preventDefault();
              if (this.els.lrcModal.dataset.open === 'true') this.els.lrcModal.dataset.open = 'false';
              else this.setOpen(false);
              break;
            case '1':
            case '2':
            case '3':
            case '4':
            case '5':
            case '6':
            case '7':
            case '8':
            case '9':
              e.preventDefault();
              this.setStage(STAGES[parseInt(e.key, 10) - 1].id);
              break;
            case 'ArrowLeft':
              e.preventDefault();
              this.cycleStage(-1);
              break;
            case 'ArrowRight':
              e.preventDefault();
              this.cycleStage(1);
              break;
            case 'd':
            case 'D':
              e.preventDefault();
              this.handleAction('toggle-island');
              break;
            case 'p':
            case 'P':
              e.preventDefault();
              this.togglePiP();
              break;
            case '[':
              e.preventDefault();
              this.nudgeOffset(-50);
              break;
            case ']':
              e.preventDefault();
              this.nudgeOffset(50);
              break;
            case ' ':
              e.preventDefault();
              this.bridge.togglePlayPause();
              break;
          }
        },
        true
      );

      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || !msg.type) return;
        switch (msg.type) {
          case 'TOGGLE_STAGE':
            this.toggleOpen();
            sendResponse({ ok: true, isOpen: this.isOpen });
            break;
          case 'TOGGLE_PIP':
            this.togglePiP();
            sendResponse({ ok: true });
            break;
          case 'SETTINGS_UPDATED':
            if (msg.settings) {
              const incomingStage = msg.settings.stage;
              const activeOrPending = this.pendingStageId || this.settings.stage;
              if (incomingStage && incomingStage !== activeOrPending) {
                if (this.kineticShuffleActive) this.stopKineticShuffle();
                clearTimeout(this.stageMorphTimer);
                this.stageMorphTimer = null;
                this.pendingStageId = null;
                delete this.els.root.dataset.kMorph;
                this.applySettings(msg.settings);
              } else {
                const { stage: _ignored, ...rest } = msg.settings;
                this.applySettings(rest);
              }
            }
            sendResponse({ ok: true });
            break;
          case 'GET_STAGE_STATE':
            sendResponse({
              isOpen: this.isOpen,
              track: this.track,
              settings: this.settings,
            });
            break;
        }
        return true;
      });
    }
  }

  new CadenceApp().init();
})();
