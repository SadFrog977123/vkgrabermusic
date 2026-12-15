(() => {
  if (window.__VK_AUDIO_DOWNLOADER_INJECTED__) return;
  window.__VK_AUDIO_DOWNLOADER_INJECTED__ = true;

  const MAX_TEXT_LENGTH = 4000000;

  function send(text, src) {
    if (!text || text.indexOf('vkuseraudio.net') === -1) return;
    try {
      window.postMessage(
        {
          source: 'vk-audio-downloader',
          type: 'SNIFF',
          text: text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text,
          src: String(src || '')
        },
        '*'
      );
    } catch (e) {}
  }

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
