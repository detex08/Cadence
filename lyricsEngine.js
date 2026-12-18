(() => {
  'use strict';

  const DB_NAME = 'cadence_lyrics_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'lyrics';

  const LINE_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
  const META_TAG_RE = /^\[(ti|ar|al|au|by|offset|re|ve):(.*)\]$/i;

  function normalizeKeyPart(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function makeTrackKey(artist, title) {
    return `${normalizeKeyPart(artist)}::${normalizeKeyPart(title)}`;
  }

  function toMs(minStr, secStr, fracStr = '') {
    const m = parseInt(minStr, 10) || 0;
    const s = parseInt(secStr, 10) || 0;
    let ms = 0;
    if (fracStr) {
      if (fracStr.length === 1) ms = parseInt(fracStr, 10) * 100;
      else if (fracStr.length === 2) ms = parseInt(fracStr, 10) * 10;
      else ms = parseInt(fracStr.slice(0, 3), 10);
    }
    return m * 60000 + s * 1000 + ms;
  }

  function extractWordTimings(rawContent, lineStartMs, offsetMs) {
    WORD_TAG_RE.lastIndex = 0;
    if (!WORD_TAG_RE.test(rawContent)) return null;

    WORD_TAG_RE.lastIndex = 0;
    const rawWords = [];
    let lastIndex = 0;
    let currentTs = lineStartMs;
    let match;

    const pushChunk = (chunk, ts) => {
      const tokens = chunk.trim().split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        rawWords.push({ text: token, startMs: ts });
      }
    };

    while ((match = WORD_TAG_RE.exec(rawContent)) !== null) {
      if (match.index > lastIndex) {
        pushChunk(rawContent.slice(lastIndex, match.index), currentTs);
      }
      currentTs = Math.max(0, toMs(match[1], match[2], match[3]) + offsetMs);
      lastIndex = WORD_TAG_RE.lastIndex;
    }

    if (lastIndex < rawContent.length) {
      pushChunk(rawContent.slice(lastIndex), currentTs);
    }

    return rawWords.length > 0 ? rawWords : null;
  }

  function parseLrc(lrcText, durationMs = 0) {
    if (!lrcText || typeof lrcText !== 'string') {
      return { mode: 'none', lines: [] };
    }

    const rawLines = lrcText.split(/\r?\n/);
    let offsetMs = 0;
    const entries = [];

    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed) continue;

      const meta = trimmed.match(META_TAG_RE);
      if (meta) {
        if (meta[1].toLowerCase() === 'offset') {
          const parsed = parseInt(meta[2].trim(), 10);
          if (!Number.isNaN(parsed)) offsetMs = parsed;
        }
        continue;
      }

      LINE_TAG_RE.lastIndex = 0;
      const stamps = [];
      let m;
      while ((m = LINE_TAG_RE.exec(trimmed)) !== null) {
        stamps.push(Math.max(0, toMs(m[1], m[2], m[3]) + offsetMs));
      }
      if (stamps.length === 0) continue;

      const withoutLineTags = trimmed.replace(LINE_TAG_RE, '');
      const cleanText = withoutLineTags.replace(WORD_TAG_RE, '').trim();
      const words = stamps.length === 1 ? extractWordTimings(withoutLineTags, stamps[0], offsetMs) : null;
      for (const ts of stamps) {
        entries.push({ startMs: ts, text: cleanText, words });
      }
    }

    if (entries.length === 0) {
      return parsePlain(lrcText);
    }

    entries.sort((a, b) => a.startMs - b.startMs);

    const lines = [];
    for (let i = 0; i < entries.length; i++) {
      const curr = entries[i];
      if (!curr.text) continue;
      const next = entries[i + 1];
      let nextStart = next
        ? next.startMs
        : durationMs > curr.startMs
        ? durationMs
        : curr.startMs + 5000;
      if (nextStart <= curr.startMs) {
        const later = entries.slice(i + 1).find((e) => e.startMs > curr.startMs);
        nextStart = later ? later.startMs : curr.startMs + 4500;
      }
      const lineEndMs = Math.max(curr.startMs + 500, nextStart);
      let timedWords = null;
      if (curr.words && curr.words.length > 0) {
        timedWords = curr.words.map((w, wi) => {
          const nextWord = curr.words[wi + 1];
          const wEnd = nextWord ? Math.max(w.startMs + 80, nextWord.startMs) : Math.max(w.startMs + 80, lineEndMs);
          return { text: w.text, startMs: w.startMs, endMs: wEnd };
        });
      }
      lines.push({
        index: lines.length,
        startMs: curr.startMs,
        endMs: lineEndMs,
        text: curr.text,
        words: timedWords,
      });
    }

    return lines.length > 0 ? { mode: 'synced', lines } : { mode: 'none', lines: [] };
  }

  function parsePlain(plainText) {
    if (!plainText || typeof plainText !== 'string') {
      return { mode: 'none', lines: [] };
    }
    const lines = plainText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((text, index) => ({ index, startMs: -1, endMs: -1, text }));
    return lines.length > 0 ? { mode: 'plain', lines } : { mode: 'none', lines: [] };
  }

  function findActiveIndex(lines, currentMs) {
    if (!lines || lines.length === 0) return -1;
    if (currentMs < lines[0].startMs) return -1;

    let lo = 0;
    let hi = lines.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].startMs <= currentMs) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getCached(key) {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function putCached(entry) {
    try {
      const db = await openDb();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ ...entry, cachedAt: Date.now() });
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch {
      // Ignore storage quota / private-tab errors gracefully
    }
  }

  const CENSORED_RE = /\p{L}\*{1,}\p{L}|\p{L}\*{2,}|\*{2,}\p{L}|\*{3,}/u;

  function hasCensoredTokens(text) {
    return Boolean(text && CENSORED_RE.test(text));
  }

  /**
   * Load lyrics from IndexedDB in 0ms on repeat plays, or fetch via background LRCLIB worker.
   */
  async function getLyrics(track, forceRefresh = false) {
    const key = makeTrackKey(track.artist, track.title);
    let staleCached = null;

    if (!forceRefresh) {
      const cached = await getCached(key);
      if (cached && (cached.syncedLyrics || cached.plainLyrics)) {
        if (!hasCensoredTokens(cached.syncedLyrics) && !hasCensoredTokens(cached.plainLyrics)) {
          return {
            trackKey: key,
            source: 'IndexedDB Cache',
            syncedLyrics: cached.syncedLyrics || '',
            plainLyrics: cached.plainLyrics || '',
          };
        }
        staleCached = cached;
      }
    }

    const res = await chrome.runtime.sendMessage({ type: 'FETCH_LRCLIB', track });
    const payload = res && res.ok && res.lyrics ? res.lyrics : { syncedLyrics: '', plainLyrics: '', source: 'none' };

    if (!payload.syncedLyrics && !payload.plainLyrics && staleCached) {
      return {
        trackKey: key,
        source: 'IndexedDB Cache',
        syncedLyrics: staleCached.syncedLyrics || '',
        plainLyrics: staleCached.plainLyrics || '',
      };
    }

    if (payload.syncedLyrics || payload.plainLyrics) {
      await putCached({
        key,
        artist: track.artist,
        title: track.title,
        syncedLyrics: payload.syncedLyrics || '',
        plainLyrics: payload.plainLyrics || '',
      });
    }

    return {
      trackKey: key,
      source: payload.syncedLyrics ? 'LRCLIB' : payload.plainLyrics ? 'LRCLIB Plain' : 'Not Found',
      syncedLyrics: payload.syncedLyrics || '',
      plainLyrics: payload.plainLyrics || '',
    };
  }

  window.CadenceLyricsEngine = {
    makeTrackKey,
    parseLrc,
    parsePlain,
    findActiveIndex,
    getLyrics,
  };
})();
