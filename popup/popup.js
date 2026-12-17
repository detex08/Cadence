'use strict';

async function initPopup() {
  const statusBadge = document.getElementById('status-badge');
  const trackArt = document.getElementById('track-art');
  const trackTitle = document.getElementById('track-title');
  const trackArtist = document.getElementById('track-artist');
  const toggleBtn = document.getElementById('toggle-stage-btn');
  const pipBtn = document.getElementById('pip-btn');
  const stageGrid = document.getElementById('stage-grid');

  let hasTab = false;

  const setRes = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  if (setRes && setRes.ok) syncUi(setRes.settings);

  const stateRes = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_STATE' });
  if (stateRes && stateRes.ok) {
    hasTab = true;
    statusBadge.textContent = 'Connected';
    statusBadge.classList.add('connected');
    if (stateRes.track) {
      trackTitle.textContent = stateRes.track.title || 'Unknown Track';
      trackArtist.textContent = stateRes.track.artist || '';
      if (stateRes.track.coverUrl) trackArt.src = stateRes.track.coverUrl;
    } else {
      trackTitle.textContent = 'Ready';
      trackArtist.textContent = 'Start playing any song';
    }
    toggleBtn.textContent = stateRes.isOpen ? 'Hide Stage (Alt+L)' : 'Open Stage (Alt+L)';
  } else if (stateRes && stateRes.noTab) {
    statusBadge.textContent = 'No Tab';
    toggleBtn.textContent = 'Open Spotify Web';
  } else {
    statusBadge.textContent = 'Refresh Tab';
  }

  function syncUi(settings) {
    stageGrid.querySelectorAll('.theme-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.stage === settings.stage);
    });
    const autoEl = document.getElementById('opt-autoOpen');
    const rmEl = document.getElementById('opt-reducedMotion');
    if (autoEl) autoEl.checked = Boolean(settings.autoOpen);
    if (rmEl) rmEl.checked = Boolean(settings.reducedMotion);
  }

  async function savePartial(partial) {
    const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: partial });
    if (res && res.ok) syncUi(res.settings);
  }

  stageGrid.addEventListener('click', (e) => {
    const chip = e.target.closest('.theme-chip');
    if (chip) savePartial({ stage: chip.dataset.stage });
  });

  document.getElementById('opt-autoOpen')?.addEventListener('change', (e) => {
    savePartial({ autoOpen: e.target.checked });
  });

  document.getElementById('opt-reducedMotion')?.addEventListener('change', (e) => {
    savePartial({ reducedMotion: e.target.checked });
  });

  toggleBtn.addEventListener('click', async () => {
    if (!hasTab) {
      await chrome.tabs.create({ url: 'https://open.spotify.com/' });
      window.close();
      return;
    }
    const res = await chrome.runtime.sendMessage({
      type: 'RELAY_TO_MUSIC_TAB',
      payload: { type: 'TOGGLE_STAGE' },
    });
    if (res && res.ok && res.res) {
      toggleBtn.textContent = res.res.isOpen ? 'Hide Stage (Alt+L)' : 'Open Stage (Alt+L)';
    }
  });

  pipBtn.addEventListener('click', async () => {
    if (!hasTab) return;
    await chrome.runtime.sendMessage({
      type: 'RELAY_TO_MUSIC_TAB',
      payload: { type: 'TOGGLE_PIP' },
    });
  });
}

initPopup();
