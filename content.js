(() => {
  const STORAGE_KEY = 'vkad_tracks';
  const knownKeys = new Set();
  let scanScheduled = false;
  let lastNowPlayingText = null;

  if (!window.__VK_AUDIO_DOWNLOADER_INJECTED__) {
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL('inject.js');
    (document.head || document.documentElement).appendChild(s);
  }

  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[\s\u00a0]+/g, ' ')
      .trim();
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
      const rows = document.querySelectorAll(
        '.audio_row, .audio_item, [data-full-id], [class*="audio_row" i], [class*="AudioRow"]'
      );
      const buttons = document.querySelectorAll('.vkad-dl-btn');
      const samples = Array.from(document.querySelectorAll('[class*="audio" i]'))
        .slice(0, 6)
        .map((el) => String(el.className || '').slice(0, 140));
      let audioSrc = '';
      const media = document.querySelector('audio, video');
      if (media) audioSrc = media.currentSrc || media.src || '';
      sendResponse({
        ok: true,
        rows: rows.length,
        durationRows: findRowsByDuration().length,
        buttons: buttons.length,
        samples,
        audioSrc
      });
    }
    if (msg && msg.type === 'DEBUG') {
      const samples = Array.from(document.querySelectorAll('[class*="audio" i]'))
        .slice(0, 15)
        .map((el) => ({ tag: el.tagName, cls: String(el.className || '').slice(0, 150) }));
      const rows = findRowsByDuration();
      const rowSamples = rows.slice(0, 3).map((r) => r.outerHTML.slice(0, 400));
      sendResponse({
        ok: true,
        url: location.href,
        samples,
        durationRows: rows.length,
        rowSamples
      });
    }
  });

  async function getTracksMap() {
    const store = await chrome.storage.local.get(STORAGE_KEY);
    return store[STORAGE_KEY] || {};
  }

  function matchByUrl(tracks, src) {
    const base = String(src || '').split('?')[0];
    if (!base) return null;
    for (const t of Object.values(tracks)) {
      if ((t.url || '').split('?')[0] === base) return t;
    }
    return null;
  }

  async function findTrackForRow(row) {
    const key = getTrackKeyFromRow(row);
    const tracks = await getTracksMap();
    if (key && tracks[key]) return tracks[key];

    const text = norm(row.textContent || '');
    let best = null;
    let bestScore = 0;
    for (const t of Object.values(tracks)) {
      let score = 0;
      const a = norm(t.artist);
      const ti = norm(t.title);
      if (a && text.includes(a)) score += 2;
      if (ti && text.includes(ti)) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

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
    btn.title = 'Скачать этот трек';
    btn.textContent = '⬇';
    btn.addEventListener('click', async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const row = btn.closest('.audio_row') || btn.closest('.audio_item') || btn.parentElement;
      const track = row ? await findTrackForRow(row) : null;
      if (!track) {
        showToast('Ссылка ещё не получена. Нажмите Play на этом треке и попробуйте снова.');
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

  function isAudioRowLike(row) {
    if (row.getAttribute('data-full-id') || row.dataset.fullId) return true;
    return /audio/i.test(String(row.className || ''));
  }

  const DUR_RE = /^\d{1,2}:\d{2}$/;
  const DUR_ANY_RE = /\b\d{1,2}:\d{2}\b/g;

  function findRowsByDuration() {
    const results = [];
    const seen = new Set();
    let walker;
    try {
      walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          return DUR_RE.test(String(n.textContent || '').trim())
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        }
      });
    } catch (e) {
      return results;
    }
    let node;
    while ((node = walker.nextNode())) {
      let row = node.parentElement;
      if (!row) continue;
      let steps = 0;
      while (row.parentElement && row.parentElement !== document.body && steps < 6) {
        const parent = row.parentElement;
        let h = 0;
        try {
          h = parent.getBoundingClientRect().height;
        } catch (e) {}
        if (h === 0 || h > 90) break;
        const durCount = (parent.textContent.match(DUR_ANY_RE) || []).length;
        if (durCount > 1) break;
        row = parent;
        steps++;
      }
      if (seen.has(row)) continue;
      seen.add(row);
      results.push(row);
    }
    return results;
  }

  function scanForRows() {
    scanScheduled = false;
    const processed = new Set();
    const candidates = [];

    document
      .querySelectorAll(
        '.audio_row:not(.vkad-processed), .audio_item:not(.vkad-processed), ' +
          '[data-full-id]:not(.vkad-processed), [class*="audio_row" i]:not(.vkad-processed), ' +
          '[class*="AudioRow"]:not(.vkad-processed), [class*="audio-item" i]:not(.vkad-processed)'
      )
      .forEach((row) => {
        if (!isAudioRowLike(row)) return;
        processed.add(row);
        candidates.push(row);
      });

    findRowsByDuration().forEach((row) => {
      if (processed.has(row) || row.classList.contains('vkad-processed')) return;
      if (row.querySelector('.vkad-dl-btn')) {
        row.classList.add('vkad-processed');
        return;
      }
      processed.add(row);
      candidates.push(row);
    });

    candidates.forEach((row) => {
      row.classList.add('vkad-processed');
      try {
        if (!row.style.position) row.style.position = 'relative';
      } catch (e) {}
      const anchor = row.querySelector('.ai_body') || row;
      anchor.appendChild(makeButton());
    });
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanForRows, 300);
  }

  const NP_SELECTORS = [
    '[class*="Player" i] [class*="itle" i]',
    '#top_audio_player .top_audio_player_title'
  ];

  function detectNowPlayingFromDom() {
    let bestEl = null;
    let bestTop = -Infinity;
    for (const sel of NP_SELECTORS) {
      let els = [];
      try {
        els = Array.from(document.querySelectorAll(sel));
      } catch (e) {}
      for (const el of els) {
        const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length < 2) continue;
        const top = el.getBoundingClientRect ? el.getBoundingClientRect().top : 0;
        if (top > bestTop) {
          bestTop = top;
          bestEl = el;
        }
      }
    }
    return bestEl ? String(bestEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  async function detectNowPlaying() {
    let text = '';
    let key = '';

    let audioSrc = '';
    try {
      const media = document.querySelector('audio, video');
      if (media) audioSrc = media.currentSrc || media.src || '';
    } catch (e) {}

    if (/^https?:/.test(audioSrc)) {
      const tracks = await getTracksMap();
      const found = matchByUrl(tracks, audioSrc);
      if (found) {
        key = found.key;
        text = (found.artist ? found.artist + ' — ' : '') + (found.title || '');
      }
    }

    if (!text) text = detectNowPlayingFromDom();
    if (!text || text === lastNowPlayingText) return;
    lastNowPlayingText = text;
    try {
      chrome.runtime.sendMessage({ type: 'NOW_PLAYING', text: text, key: key }).catch(() => {});
    } catch (e) {}
  }

  const observer = new MutationObserver(() => {
    scheduleScan();
    detectNowPlaying();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      scheduleScan();
      detectNowPlaying();
      observer.observe(document.body, { childList: true, subtree: true });
    });
  } else {
    scheduleScan();
    detectNowPlaying();
    observer.observe(document.body, { childList: true, subtree: true });
  }
  document.addEventListener('play', () => {
    detectNowPlaying();
    scheduleScan();
  }, true);
  setInterval(detectNowPlaying, 1500);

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
