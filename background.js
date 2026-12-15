const STORAGE_KEY = 'vkad_tracks';
const TABS_KEY = 'vkad_tabs';
const MAX_TRACKS = 3000;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender && sender.tab ? sender.tab.id : null;

  if (msg && msg.type === 'PAGE_HOOKED') {
    touchTab(tabId, { hooked: true }).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'SNIFF_EVENT') {
    touchTab(tabId, { sniffCount: 1, lastSniffAt: Date.now() }).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'NOW_PLAYING') {
    chrome.storage.session
      .set({ vkad_now_playing: { text: msg.text, at: Date.now() } })
      .then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'SAVE_TRACKS') {
    saveTracks(msg.tracks || [], tabId).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'DOWNLOAD') {
    downloadTrack(msg.track)
      .then((id) => sendResponse({ ok: true, id }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});

async function touchTab(tabId, fields) {
  if (!tabId) return;
  const store = await chrome.storage.session.get(TABS_KEY);
  const tabs = store[TABS_KEY] || {};
  const cur = tabs[tabId] || { hooked: false, sniffCount: 0, trackCount: 0, lastSniffAt: 0, lastTrackAt: 0 };
  if (fields.hooked) cur.hooked = true;
  if (fields.sniffCount) cur.sniffCount += fields.sniffCount;
  if (fields.lastSniffAt) cur.lastSniffAt = fields.lastSniffAt;
  if (fields.trackCount) cur.trackCount += fields.trackCount;
  if (fields.lastTrackAt) cur.lastTrackAt = fields.lastTrackAt;
  tabs[tabId] = cur;
  await chrome.storage.session.set({ [TABS_KEY]: tabs });
}

async function saveTracks(incoming, tabId) {
  const store = await chrome.storage.local.get(STORAGE_KEY);
  const tracks = store[STORAGE_KEY] || {};
  for (const t of incoming) {
    if (!t || !t.url) continue;
    tracks[t.key] = Object.assign(tracks[t.key] || {}, t, { savedAt: Date.now() });
  }
  let list = Object.values(tracks);
  if (list.length > MAX_TRACKS) {
    list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    list = list.slice(0, MAX_TRACKS);
    const rebuilt = {};
    for (const t of list) rebuilt[t.key] = t;
    await chrome.storage.local.set({ [STORAGE_KEY]: rebuilt });
  } else {
    await chrome.storage.local.set({ [STORAGE_KEY]: tracks });
  }
  await updateBadge();
  await touchTab(tabId, { trackCount: incoming.length, lastTrackAt: Date.now() });
}

async function updateBadge() {
  const store = await chrome.storage.local.get(STORAGE_KEY);
  const count = Object.keys(store[STORAGE_KEY] || {}).length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#4bb34b' });
}

function sanitizeFilename(name) {
  return String(name || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
}

async function downloadTrack(track) {
  const artist = sanitizeFilename(track.artist) || 'unknown';
  const title = sanitizeFilename(track.title) || 'track';
  const filename = `VK Audio/${artist} - ${title}.mp3`;
  return chrome.downloads.download({
    url: track.url,
    filename: filename,
    conflictAction: 'uniquify'
  });
}

chrome.runtime.onInstalled.addListener(() => updateBadge());
chrome.runtime.onStartup.addListener(() => updateBadge());
