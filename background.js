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
  if (exact && exact.syncedLyrics) {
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
      if (list.some((c) => scoreCandidate(c, cleanTitle || title, primaryArtist, durationSec) >= 210)) {
        break;
      }
    }
  }

  if (candidates.length === 0) {
    return { source: 'none', syncedLyrics: '', plainLyrics: '' };
  }

  candidates.sort(
    (a, b) =>
      scoreCandidate(b, cleanTitle || title, primaryArtist, durationSec) -
      scoreCandidate(a, cleanTitle || title, primaryArtist, durationSec)
  );

  const best = candidates[0];
  if (scoreCandidate(best, cleanTitle || title, primaryArtist, durationSec) < 55) {
    return { source: 'none', syncedLyrics: '', plainLyrics: '' };
  }

  return {
    source: best.syncedLyrics ? 'lrclib-synced' : 'lrclib-plain',
    syncedLyrics: best.syncedLyrics || '',
    plainLyrics: best.plainLyrics || '',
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
