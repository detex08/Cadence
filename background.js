'use strict';

const LRCLIB_BASE = 'https://lrclib.net/api';
const SETTINGS_KEY = 'cadence_settings_v2';
const TRACK_PREFS_KEY = 'cadence_track_prefs_v2';

const DEFAULT_SETTINGS = {
  stage: 'apple-glass',
  reducedMotion: false,
  autoOpen: false,
};

const coverCache = new Map();

const CENSORED_TOKEN_RE = /\p{L}\*{1,}\p{L}|\p{L}\*{2,}|\*{2,}\p{L}|\*{3,}/gu;

const EXPLICIT_LEXICON = [
  'ass', 'hoe', 'fag',
  'fuck', 'shit', 'dick', 'damn', 'cock', 'cunt', 'slut', 'piss', 'tits', 'thot', 'dyke', 'fags', 'crap',
  'bitch', 'nigga', 'pussy', 'whore', 'prick', 'dicks', 'fucks', 'shits', 'asses', 'sluts', 'cocks', 'cunts', 'hoes',
  'fucker', 'fuckin', 'niggas', 'nigger', 'fucked', 'shitty', 'bitchy', 'whores', 'faggot', 'retard', 'asshat',
  'fucking', 'bitches', 'asshole', 'bastard', 'niggers', 'faggots', 'retards', 'jackass', 'dipshit', 'bullshit',
  'assholes', 'fuckers', 'fuckboy', 'fuckboi', 'goddamn',
  'motherfucker', 'motherfuckers', 'motherfucking', 'motherfuckin',
  'mothafucka', 'mothafuckas', 'mothafuckin', 'mothafucking',
];

function countCensoredTokens(text) {
  if (!text) return 0;
  const matches = String(text).match(CENSORED_TOKEN_RE);
  return matches ? matches.length : 0;
}

function applyCasePattern(sourceCore, replacementWord) {
  const letters = sourceCore.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 2 && letters === letters.toUpperCase()) {
    return replacementWord.toUpperCase();
  }
  if (letters.length >= 1 && letters[0] === letters[0].toUpperCase() && letters[0] !== letters[0].toLowerCase()) {
    return replacementWord[0].toUpperCase() + replacementWord.slice(1);
  }
  return replacementWord;
}

function matchesCensorPattern(censoredCore, candidateWord) {
  const pat = censoredCore.toLowerCase();
  const cand = candidateWord.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (!cand || pat.length !== cand.length) return false;
  for (let i = 0; i < pat.length; i++) {
    if (pat[i] !== '*' && pat[i] !== cand[i]) return false;
  }
  return true;
}

function unmaskToken(rawToken) {
  if (!rawToken || !rawToken.includes('*')) return rawToken;
  const m = rawToken.match(/^([^\p{L}\p{N}*]*)([\p{L}\p{N}*]+)([^\p{L}\p{N}*]*)$/u);
  if (!m) return rawToken;
  const [, prefix, core, suffix] = m;
  if (!/\p{L}/u.test(core) || !/\*/.test(core)) return rawToken;

  const coreLower = core.toLowerCase();
  let pool = EXPLICIT_LEXICON;
  if (suffix.startsWith("'")) {
    pool = ['fuckin', 'motherfuckin', 'mothafuckin', ...EXPLICIT_LEXICON];
  }

  for (const word of pool) {
    if (matchesCensorPattern(coreLower, word)) {
      return `${prefix}${applyCasePattern(core, word)}${suffix}`;
    }
  }
  return rawToken;
}

function unmaskLyricsText(text) {
  if (!text || !text.includes('*')) return text;
  return String(text)
    .split(/(\r?\n)/)
    .map((part) => {
      if (part === '\n' || part === '\r\n') return part;
      // Preserve [mm:ss.xx] and <mm:ss.xx> tags untouched
      return part.replace(/(\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]|<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>)|([^\s<>\[\]]+)/g, (full, tag, tok) => {
        if (tag) return tag;
        return unmaskToken(tok);
      });
    })
    .join('');
}

function normWordSimple(w) {
  return String(w || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function uncensorFromReferences(lyricsText, referenceTexts) {
  if (!lyricsText || !lyricsText.includes('*')) return lyricsText;

  const refLines = [];
  for (const ref of referenceTexts) {
    if (!ref || typeof ref !== 'string') continue;
    for (const rawLine of ref.split(/\r?\n/)) {
      const clean = rawLine
        .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
        .replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '')
        .trim();
      if (!clean || countCensoredTokens(clean) > 0) continue;
      const words = clean.split(/\s+/).filter(Boolean);
      if (words.length > 0) refLines.push(words);
    }
  }

  if (refLines.length === 0) return unmaskLyricsText(lyricsText);

  const outLines = String(lyricsText).split(/\r?\n/).map((line) => {
    if (!line.includes('*')) return line;
    const chunks = [];
    const wordIndices = [];
    const re = /(\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]|<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>|\s+)|([^\s<>\[\]]+)/g;
    let match;
    let last = 0;
    while ((match = re.exec(line)) !== null) {
      if (match.index > last) chunks.push(line.slice(last, match.index));
      if (match[2]) wordIndices.push(chunks.length);
      chunks.push(match[0]);
      last = re.lastIndex;
    }
    if (last < line.length) chunks.push(line.slice(last));

    const lineWords = wordIndices.map((idx) => chunks[idx]);
    if (lineWords.length === 0) return line;

    let bestRef = null;
    let bestMatches = 0;
    for (const refWords of refLines) {
      if (refWords.length !== lineWords.length) continue;
      let matchCount = 0;
      let comparable = 0;
      let compatible = true;
      for (let i = 0; i < lineWords.length; i++) {
        const lw = lineWords[i];
        const rw = refWords[i];
        if (lw.includes('*')) {
          const m = lw.match(/^([^\p{L}\p{N}*]*)([\p{L}\p{N}*]+)([^\p{L}\p{N}*]*)$/u);
          const rwClean = normWordSimple(rw);
          if (!m || !rwClean) {
            compatible = false;
            break;
          }
          const core = m[2].toLowerCase();
          const hasLetters = /\p{L}/u.test(core);
          if (hasLetters && !matchesCensorPattern(core, rwClean)) {
            // Also allow variable-length * (e.g. f*ck -> fuck or f**k -> fuck)
            const regexStr = '^' + core.replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === '*' ? '.+' : '\\' + ch)) + '$';
            if (!new RegExp(regexStr, 'u').test(rwClean)) {
              compatible = false;
              break;
            }
          }
        } else {
          comparable++;
          if (normWordSimple(lw) === normWordSimple(rw)) matchCount++;
        }
      }
      if (compatible && (comparable === 0 || matchCount >= Math.ceil(comparable * 0.6)) && matchCount >= bestMatches) {
        bestMatches = matchCount;
        bestRef = refWords;
      }
    }

    if (bestRef) {
      for (let i = 0; i < wordIndices.length; i++) {
        const lw = lineWords[i];
        if (!lw.includes('*')) continue;
        const m = lw.match(/^([^\p{L}\p{N}*]*)([\p{L}\p{N}*]+)([^\p{L}\p{N}*]*)$/u);
        const rwClean = bestRef[i].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        if (m && rwClean) {
          chunks[wordIndices[i]] = `${m[1]}${applyCasePattern(m[2], rwClean)}${m[3]}`;
        }
      }
      return chunks.join('');
    }
    return line;
  });

  return unmaskLyricsText(outLines.join('\n'));
}

function normalizeText(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s-\s*(remaster(ed)?|radio edit|live|acoustic|mono|stereo|deluxe|bonus track|feat\.?|ft\.?).*$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTrackDecorations(title) {
  return (title || '')
    .replace(/\s*[\(\[](feat\.?|ft\.?|with|remaster(ed)?|live|deluxe|version|edit|radio|explicit|clean|official\s*(video|audio|lyric))[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+-\s+(remaster(ed)?|live|acoustic|radio edit|single version|album version|bonus track).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJson(url, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function scoreCandidate(item, targetTitle, targetArtist, durationSec) {
  if (!item) return -1;
  const itemTitle = normalizeText(item.trackName || item.name || '');
  const itemArtist = normalizeText(item.artistName || '');
  const normTitle = normalizeText(targetTitle);
  const normArtist = normalizeText(targetArtist);

  let score = 0;
  if (item.syncedLyrics) score += 120;
  else if (item.plainLyrics) score += 35;
  else return -1;

  if (itemTitle === normTitle) score += 80;
  else if (itemTitle.includes(normTitle) || normTitle.includes(itemTitle)) score += 45;

  const targetWords = normArtist.split(/\s+/).filter((w) => w.length > 1);
  const matches = targetWords.filter((w) => itemArtist.includes(w)).length;
  if (itemArtist === normArtist) score += 60;
  else if (matches > 0) score += Math.min(45, matches * 18);
  else score -= 25;

  if (durationSec > 0 && item.duration > 0) {
    const delta = Math.abs(item.duration - durationSec);
    if (delta <= 2) score += 50;
    else if (delta <= 5) score += 30;
    else if (delta <= 10) score += 10;
    else if (delta > 25) score -= 40;
  }

  const rawItemName = `${item.trackName || item.name || ''} ${item.albumName || ''}`;
  if (
    /\b(clean|radio\s*edit|edited|censored|kidz)\b/i.test(rawItemName) &&
    !/\b(clean|radio\s*edit|edited|censored)\b/i.test(targetTitle || '')
  ) {
    score -= 85;
  }

  const censoredCount = countCensoredTokens(item.syncedLyrics || item.plainLyrics || '');
  if (censoredCount > 0) {
    score -= Math.min(130, 50 + censoredCount * 15);
  }
  return score;
}

async function lookupLrclib(track) {
  const title = track.title || '';
  const artist = track.artist || '';
  const album = track.album || '';
  const durationSec = track.durationMs > 0 ? Math.round(track.durationMs / 1000) : 0;

  const exactParams = new URLSearchParams({
    artist_name: artist,
    track_name: title,
  });
  if (album) exactParams.set('album_name', album);
  if (durationSec > 0) exactParams.set('duration', String(durationSec));

  const exact = await fetchJson(`${LRCLIB_BASE}/get?${exactParams.toString()}`);
  if (
    exact &&
    exact.syncedLyrics &&
    countCensoredTokens(exact.syncedLyrics) === 0 &&
    !/\b(clean|radio\s*edit|edited|censored)\b/i.test(`${exact.trackName || ''} ${exact.albumName || ''}`)
  ) {
    return {
      source: 'lrclib-get',
      syncedLyrics: exact.syncedLyrics,
      plainLyrics: exact.plainLyrics || '',
    };
  }

  const cleanTitle = stripTrackDecorations(title);
  const primaryArtist = artist.split(',')[0].trim();

  const queries = [
    new URLSearchParams({ track_name: title, artist_name: primaryArtist }),
  ];
  if (cleanTitle && cleanTitle !== title) {
    queries.push(new URLSearchParams({ track_name: cleanTitle, artist_name: primaryArtist }));
  }
  queries.push(new URLSearchParams({ q: `${cleanTitle || title} ${primaryArtist}`.trim() }));

  const candidates = [];
  if (exact) candidates.push(exact);

  for (const q of queries) {
    const list = await fetchJson(`${LRCLIB_BASE}/search?${q.toString()}`);
    if (Array.isArray(list) && list.length > 0) {
      candidates.push(...list);
      if (
        list.some(
          (c) =>
            scoreCandidate(c, title, primaryArtist, durationSec) >= 210 &&
            countCensoredTokens(c.syncedLyrics || '') === 0
        )
      ) {
        break;
      }
    }
  }

  if (candidates.length === 0) {
    return { source: 'none', syncedLyrics: '', plainLyrics: '' };
  }

  candidates.sort(
    (a, b) =>
      scoreCandidate(b, title, primaryArtist, durationSec) -
      scoreCandidate(a, title, primaryArtist, durationSec)
  );

  const best = candidates[0];
  if (scoreCandidate(best, title, primaryArtist, durationSec) < 55) {
    return { source: 'none', syncedLyrics: '', plainLyrics: '' };
  }

  const references = [];
  for (const c of candidates) {
    if (c.plainLyrics) references.push(c.plainLyrics);
    if (c.syncedLyrics) references.push(c.syncedLyrics);
  }

  return {
    source: best.syncedLyrics ? 'lrclib-synced' : 'lrclib-plain',
    syncedLyrics: uncensorFromReferences(best.syncedLyrics || '', references),
    plainLyrics: uncensorFromReferences(best.plainLyrics || '', references),
  };
}

async function fetchItunesCoverUrl(track) {
  if (!track?.title) return null;
  const q = `${track.title} ${(track.artist || '').split(',')[0]}`.trim();
  const itunes = await fetchJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=3`,
    5000
  );
  const hit = itunes && Array.isArray(itunes.results) ? itunes.results[0] : null;
  return hit && hit.artworkUrl100
    ? hit.artworkUrl100.replace(/\/\d+x\d+bb\./i, '/1000x1000bb.')
    : null;
}

async function fetchBestCoverUrl(track) {
  let url = track?.coverUrl || '';

  if (track?.spotifyUrl) {
    try {
      const oembed = await fetchJson(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(track.spotifyUrl)}`,
        5000
      );
      if (oembed && oembed.thumbnail_url) {
        url = oembed.thumbnail_url
          .replace('ab67616d00004851', 'ab67616d0000b273')
          .replace('ab67616d00001e02', 'ab67616d0000b273');
      }
    } catch {
      // Fallback below
    }
  }

  const looksLowRes =
    !url ||
    /ab67616d0000(4851|1e02|11ec)/i.test(url) ||
    /mosaic\.scdn\.co\/(60|300)\//i.test(url);

  if (looksLowRes) {
    const itunesUrl = await fetchItunesCoverUrl(track);
    if (itunesUrl) url = itunesUrl;
  }

  return url;
}

async function urlToDataUrl(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return {
      size: blob.size,
      dataUrl: `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`,
    };
  } catch {
    return null;
  }
}

async function fetchCoverDataUrl(urlOrTrack) {
  const track = typeof urlOrTrack === 'object' ? urlOrTrack : null;
  const url = track ? await fetchBestCoverUrl(track) : urlOrTrack;
  if (!url) return null;
  if (coverCache.has(url)) return coverCache.get(url);

  let fetched = await urlToDataUrl(url);
  // If fetched cover is tiny/blurry (< 20KB) and we have track metadata, upgrade via iTunes 1000px
  if ((!fetched || fetched.size < 20000) && track) {
    const hiResUrl = await fetchItunesCoverUrl(track);
    if (hiResUrl) {
      const hiRes = await urlToDataUrl(hiResUrl);
      if (hiRes && (!fetched || hiRes.size > fetched.size)) {
        fetched = hiRes;
      }
    }
  }

  if (!fetched) return null;
  if (coverCache.size > 40) coverCache.delete(coverCache.keys().next().value);
  coverCache.set(url, fetched.dataUrl);
  return fetched.dataUrl;
}

async function getSettings() {
  const res = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(res[SETTINGS_KEY] || {}) };
}

async function saveSettings(partial) {
  const next = { ...(await getSettings()), ...partial };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

async function getTrackPrefs(trackKey) {
  const res = await chrome.storage.local.get(TRACK_PREFS_KEY);
  const all = res[TRACK_PREFS_KEY] || {};
  return all[trackKey] || { offsetMs: 0, customLrc: '' };
}

async function saveTrackPrefs(trackKey, partial) {
  const res = await chrome.storage.local.get(TRACK_PREFS_KEY);
  const all = res[TRACK_PREFS_KEY] || {};
  all[trackKey] = { ...(all[trackKey] || { offsetMs: 0, customLrc: '' }), ...partial };
  const keys = Object.keys(all);
  if (keys.length > 400) delete all[keys[0]];
  await chrome.storage.local.set({ [TRACK_PREFS_KEY]: all });
  return all[trackKey];
}

async function queryMusicTabs() {
  return chrome.tabs.query({
    url: ['https://open.spotify.com/*', 'https://music.youtube.com/*'],
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) {
      sendResponse({ ok: false });
      return;
    }

    switch (msg.type) {
      case 'FETCH_LRCLIB': {
        const lyrics = await lookupLrclib(msg.track || {});
        sendResponse({ ok: true, lyrics });
        return;
      }
      case 'FETCH_COVER_DATA_URL': {
        const dataUrl = await fetchCoverDataUrl(msg.track || msg.url);
        sendResponse({ ok: Boolean(dataUrl), dataUrl });
        return;
      }
      case 'GET_SETTINGS': {
        sendResponse({ ok: true, settings: await getSettings() });
        return;
      }
      case 'SAVE_SETTINGS': {
        const settings = await saveSettings(msg.settings || {});
        const tabs = await queryMusicTabs();
        for (const tab of tabs) {
          chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings }).catch(() => {});
        }
        sendResponse({ ok: true, settings });
        return;
      }
      case 'GET_TRACK_PREFS': {
        sendResponse({ ok: true, prefs: await getTrackPrefs(msg.trackKey) });
        return;
      }
      case 'SAVE_TRACK_PREFS': {
        const prefs = await saveTrackPrefs(msg.trackKey, msg.prefs || {});
        sendResponse({ ok: true, prefs });
        return;
      }
      case 'GET_ACTIVE_STATE': {
        const tabs = await queryMusicTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, noTab: true });
          return;
        }
        const tab = tabs.find((t) => t.active) || tabs[0];
        try {
          const state = await chrome.tabs.sendMessage(tab.id, { type: 'GET_STAGE_STATE' });
          sendResponse({ ok: true, tabId: tab.id, ...state });
        } catch {
          sendResponse({ ok: false, error: 'Refresh music tab' });
        }
        return;
      }
      case 'RELAY_TO_MUSIC_TAB': {
        const tabs = await queryMusicTabs();
        if (tabs.length === 0) {
          sendResponse({ ok: false, noTab: true });
          return;
        }
        const tab = tabs.find((t) => t.active) || tabs[0];
        try {
          const res = await chrome.tabs.sendMessage(tab.id, msg.payload);
          sendResponse({ ok: true, res });
        } catch {
          sendResponse({ ok: false });
        }
        return;
      }
    }
  })();
  return true;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-stage') return;
  const tabs = await queryMusicTabs();
  const tab = tabs.find((t) => t.active) || tabs[0];
  if (tab) {
    chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_STAGE' }).catch(() => {});
  }
});
