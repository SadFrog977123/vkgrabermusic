(() => {
  const STORAGE_KEY = 'vkad_tracks';
  const knownKeys = new Set();
  let scanScheduled = false;

  if (!window.__VK_AUDIO_DOWNLOADER_INJECTED__) {
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL('inject.js');
    (document.head || document.documentElement).appendChild(s);
  }

  function decodeEscapes(s) {
    if (!s) return '';
    return s
      .replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\\//g, '/')
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }

  const urlRe = /"(?:url|download_url)":"(https:(?:[^"\\]|\\.)*?(?:vkuseraudio\.(?:net|com)|\.mp3)(?:[^"\\]|\\.)*)"/g;

  function extractFromText(text) {
    const results = new Map();
    urlRe.lastIndex = 0;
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
    return results;
  }

  function extractTracks(text) {
    const variants = [text, text.replace(/\\(["\\/])/g, '$1')];
    const merged = new Map();
    for (const variant of variants) {
      for (const [key, track] of extractFromText(variant)) {
        if (!merged.has(key)) merged.set(key, track);
      }
    }
    return Array.from(merged.values());
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const data = e.data;
    if (!data || data.source !== 'vk-audio-downloader') return;

    if (data.type === 'HOOKED') {
      try {
        chrome.runtime.sendMessage({ type: 'PAGE_HOOKED' }).catch(() => {});
      } catch (e) {}
      return;
    }

    if (data.type === 'SNIFF') {
      try {
        chrome.runtime.sendMessage({ type: 'SNIFF_EVENT' }).catch(() => {});
      } catch (e) {}
      const tracks = extractTracks(data.text);
      const fresh = tracks.filter((t) => !knownKeys.has(t.key));
      fresh.forEach((t) => knownKeys.add(t.key));
      if (fresh.length) {
        try {
          chrome.runtime.sendMessage({ type: 'SAVE_TRACKS', tracks: fresh }).catch(() => {});
        } catch (e) {}
      }
      scheduleScan();
    }
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'PING') {
      sendResponse({
        ok: true,
        rows: document.querySelectorAll('.audio_row, .audio_item, [data-full-id], [data-id]').length
      });
    }
  });

  function getTrackKeyFromRow(row) {
    const candidates = [
      row.getAttribute('data-full-id'),
      row.getAttribute('data-audio-id'),
      row.getAttribute('data-id'),
      row.dataset.audioId,
      row.dataset.fullId
    ];
    for (const c of candidates) {
      const v = c && String(c).trim();
      if (v && /^\d+_-?\d+$/.test(v)) return v;
    }
    return '';
  }

  function makeButton() {
    const btn = document.createElement('div');
    btn.className = 'vkad-dl-btn';
    btn.title = 'Скачать';
    btn.textContent = '⬇';
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const row = btn.closest('.audio_row') || btn.closest('.audio_item') || btn.parentElement;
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
      try {
        chrome.runtime.sendMessage({ type: 'DOWNLOAD', track: track }).catch(() => {});
      } catch (e) {}
      btn.classList.add('vkad-dl-btn--done');
      setTimeout(() => btn.classList.remove('vkad-dl-btn--done'), 1500);
    });
    return btn;
  }

  function scanForRows() {
    scanScheduled = false;
    const rows = document.querySelectorAll(
      '.audio_row:not(.vkad-processed), .audio_item:not(.vkad-processed), ' +
        '[data-full-id]:not(.vkad-processed), [data-id]:not(.vkad-processed)'
    );
    rows.forEach((row) => {
      if (!getTrackKeyFromRow(row)) return;
      row.classList.add('vkad-processed');
      const anchor = row.querySelector('.ai_body') || row;
      anchor.appendChild(makeButton());
    });
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanForRows, 300);
  }

  const observer = new MutationObserver(() => scheduleScan());
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      scheduleScan();
      observer.observe(document.body, { childList: true, subtree: true });
    });
  } else {
    scheduleScan();
    observer.observe(document.body, { childList: true, subtree: true });
  }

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
