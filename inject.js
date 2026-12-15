(() => {
  if (window.__VK_AUDIO_DOWNLOADER_INJECTED__) return;
  window.__VK_AUDIO_DOWNLOADER_INJECTED__ = true;

  const MAX_TEXT_LENGTH = 2000000;

  function post(type, extra) {
    try {
      window.postMessage(Object.assign({ source: 'vk-audio-downloader', type: type }, extra || {}), '*');
    } catch (e) {}
  }

  function interesting(text) {
    if (!text) return false;
    if (text.indexOf('vkuseraudio') !== -1) return true;
    if (text.indexOf('.mp3') !== -1) return true;
    return text.indexOf('"artist"') !== -1 && text.indexOf('"title"') !== -1;
  }

  function send(text, src) {
    if (!interesting(text)) return;
    post('SNIFF', {
      text: text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text,
      src: String(src || '')
    });
  }

  post('HOOKED');
  setTimeout(() => post('HOOKED'), 700);
  setTimeout(() => post('HOOKED'), 2500);

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url) {
    this.__vkadUrl = String(url || '');
    return origOpen.apply(this, arguments);
  };

  XMLHttpRequest.prototype.send = function () {
    const xhr = this;
    xhr.addEventListener('load', () => {
      let text = '';
      try {
        if (xhr.responseType === '' || xhr.responseType === 'text') {
          text = xhr.responseText || '';
        }
      } catch (e) {}
      try {
        if (!text && typeof xhr.response === 'string') text = xhr.response;
      } catch (e) {}
      send(text, xhr.__vkadUrl);
    });
    return origSend.apply(this, arguments);
  };

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      return origFetch.apply(this, arguments).then((response) => {
        try {
          response
            .clone()
            .text()
            .then((text) => send(text, url))
            .catch(() => {});
        } catch (e) {}
        return response;
      });
    };
  }
})();
