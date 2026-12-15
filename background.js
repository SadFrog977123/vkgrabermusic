const STORAGE_KEY = 'vkad_tracks';
const MAX_TRACKS = 3000;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'SAVE_TRACKS') {
    saveTracks(msg.tracks || []).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg && msg.type === 'DOWNLOAD') {
    downloadTrack(msg.track)
      .then((id) => sendResponse({ ok: true, id }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
});

async function saveTracks(incoming) {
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
