const STORAGE_KEY = 'vkad_tracks';
let allTracks = [];

const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const countEl = document.getElementById('count');
const searchEl = document.getElementById('search');
const downloadAllBtn = document.getElementById('download-all');
const clearBtn = document.getElementById('clear');

function formatDuration(seconds) {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function render() {
  const query = searchEl.value.trim().toLowerCase();
  const tracks = query
    ? allTracks.filter(
        (t) =>
          (t.artist || '').toLowerCase().includes(query) ||
          (t.title || '').toLowerCase().includes(query)
      )
    : allTracks;

  listEl.textContent = '';
  tracks.forEach((track) => {
    const row = document.createElement('div');
    row.className = 'track';

    const info = document.createElement('div');
    info.className = 'track__info';

    const title = document.createElement('div');
    title.className = 'track__title';
    title.textContent = track.title || 'Без названия';

    const meta = document.createElement('div');
    meta.className = 'track__meta';
    const parts = [track.artist || 'Неизвестный исполнитель'];
    const dur = formatDuration(track.duration);
    if (dur) parts.push(dur);
    meta.textContent = parts.join(' · ');

    info.appendChild(title);
    info.appendChild(meta);

    const btn = document.createElement('button');
    btn.className = 'track__download';
    btn.textContent = '⬇';
    btn.title = 'Скачать';
    btn.addEventListener('click', () => {
      btn.disabled = true;
      chrome.runtime
        .sendMessage({ type: 'DOWNLOAD', track })
        .catch(() => {})
        .finally(() => {
          setTimeout(() => (btn.disabled = false), 1000);
        });
    });

    row.appendChild(info);
    row.appendChild(btn);
    listEl.appendChild(row);
  });

  const hasAny = allTracks.length > 0;
  emptyEl.classList.toggle('hidden', hasAny);
  countEl.textContent = `${allTracks.length} трек(ов)`;
  downloadAllBtn.disabled = tracks.length === 0;
}

async function load() {
  const store = await chrome.storage.local.get(STORAGE_KEY);
  const map = store[STORAGE_KEY] || {};
  allTracks = Object.values(map).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  render();
}

searchEl.addEventListener('input', render);

downloadAllBtn.addEventListener('click', async () => {
  downloadAllBtn.disabled = true;
  const query = searchEl.value.trim().toLowerCase();
  const tracks = query
    ? allTracks.filter(
        (t) =>
          (t.artist || '').toLowerCase().includes(query) ||
          (t.title || '').toLowerCase().includes(query)
      )
    : allTracks;
  for (const track of tracks) {
    try {
      await chrome.runtime.sendMessage({ type: 'DOWNLOAD', track });
    } catch (e) {}
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  downloadAllBtn.disabled = false;
});

clearBtn.addEventListener('click', async () => {
  await chrome.storage.local.set({ [STORAGE_KEY]: {} });
  await chrome.action.setBadgeText({ text: '' });
  allTracks = [];
  render();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) load();
});

load();
