(() => {
  const STORAGE_KEY = 'vkad_tracks';
  const MAX_TRACKS = 3000;
  const knownKeys = new Set();
  let scanScheduled = false;

  function decodeEscapes(s) {
    if (!s) return '';
    return s
      .replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\\//g, '/')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }

  function extractTracks(text) {
    const results = new Map();
    const urlRe = /"(?:url|download_url)":"((?:[^"\\]|\\.)*?vkuseraudio\.net(?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = urlRe.exec(text))) {
      const url = decodeEscapes(m[1]);
      if (!/^https:\/\//.test(url)) continue;
      const start = Math.max(0, m.index - 3000);
      const ctx = text.slice(start, m.index);

      const getStr = (key) => {
        const r = ctx.match(new RegExp('"' + key + '":"((?:[^"\\\\]|\\\\.)*)"'));
        return r ? decodeEscapes(r[1]) : '';
      };
      const getNum = (key) => {
        const r = ctx.match(new RegExp('"' + key + '":(-?\\d+)'));
        return r ? r[1] : '';
      };

      const owner = getNum('owner_id');
      const id = getNum('id');
      const key = owner && id ? owner + '_' + id : url;
      if (results.has(key)) continue;

      results.set(key, {
        key: key,
        owner_id: owner,
        id: id,
        artist: getStr('artist'),
        title: getStr('title'),
        url: url,
        duration: parseInt(getNum('duration'), 10) || 0,
        savedAt: Date.now()
      });
    }
    return Array.from(results.values());
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const data = e.data;
    if (!data || data.source !== 'vk-audio-downloader' || data.type !== 'SNIFF') return;
    const tracks = extractTracks(data.text);
    const fresh = tracks.filter((t) => !knownKeys.has(t.key));
    if (!fresh.length) return;
    fresh.forEach((t) => knownKeys.add(t.key));
    try {
      chrome.runtime.sendMessage({ type: 'SAVE_TRACKS', tracks: fresh }).catch(() => {});
    } catch (e) {}
    scheduleScan();
  });

  function getTrackKeyFromRow(row) {
    const raw =
      row.getAttribute('data-full-id') ||
      row.getAttribute('data-audio-id') ||
      row.dataset.audioId ||
      row.dataset.fullId ||
      '';
    return raw.trim();
  }

  function findAnchorRow(node) {
    if (node.nodeType !== 1) return null;
    if (node.classList && node.classList.contains('audio_row')) return node;
    if (node.querySelector) return node.querySelector('.audio_row');
    return null;
  }

  function makeButton() {
    const btn = document.createElement('div');
    btn.className = 'vkad-dl-btn';
    btn.title = 'Скачать';
    btn.textContent = '⬇';
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const row = btn.closest('.audio_row');
      const key = row ? getTrackKeyFromRow(row) : '';
      let track = null;
      if (key) {
        const store = await chrome.storage.local.get(STORAGE_KEY);
        track = (store[STORAGE_KEY] || {})[key];
      }
      if (!track) {
        showToast('Ссылка ещё не получена. Нажмите Play на треке и попробуйте снова.');
        return;
      }
      chrome.runtime.sendMessage({ type: 'DOWNLOAD', track: track }).catch(() => {});
      btn.classList.add('vkad-dl-btn--done');
      setTimeout(() => btn.classList.remove('vkad-dl-btn--done'), 1500);
    });
    return btn;
  }

  function scanForRows() {
    scanScheduled = false;
    const rows = document.querySelectorAll(
      '.audio_row:not(.vkad-processed), [data-full-id]:not(.vkad-processed):not(.audio_row)'
    );
    rows.forEach((row) => {
      if (!getTrackKeyFromRow(row)) return;
      row.classList.add('vkad-processed');
      const btn = makeButton();
      row.appendChild(btn);
    });
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanForRows, 300);
  }

  const observer = new MutationObserver(() => scheduleScan());
  document.addEventListener('DOMContentLoaded', () => {
    scheduleScan();
    observer.observe(document.body, { childList: true, subtree: true });
  });

  let toastEl = null;
  let toastTimer = null;
  function showToast(message) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'vkad-toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add('vkad-toast--visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('vkad-toast--visible'), 3500);
  }
})();
