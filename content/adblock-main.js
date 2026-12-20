(function () {
  'use strict';

  if (window.__ytFloatAdblockMainInstalled) return;
  window.__ytFloatAdblockMainInstalled = true;

  const STORAGE_FLAG = '__yt_float_adblock';

  function isEnabled() {
    try {
      return window.localStorage.getItem(STORAGE_FLAG) !== '0';
    } catch {
      return true;
    }
  }

  function notifyPruned(count) {
    if (!count || count <= 0) return;
    try {
      window.dispatchEvent(new CustomEvent('yt-float-ad-pruned', { detail: { count } }));
    } catch {
      // Ignore cross-frame dispatch errors
    }
  }

  function prunePlayerPayload(data) {
    if (!data || typeof data !== 'object') return 0;
    let removed = 0;

    const adKeys = [
      'adPlacements',
      'playerAds',
      'adSlots',
      'adBreakHeartbeatParams'
    ];

    for (const key of adKeys) {
      if (key in data && data[key]) {
        if (Array.isArray(data[key])) {
          if (data[key].length > 0) removed += data[key].length;
          data[key] = [];
        } else {
          removed += 1;
          delete data[key];
        }
      }
    }

    if (
      data.playabilityStatus &&
      data.playabilityStatus.errorScreen &&
      data.playabilityStatus.errorScreen.playerLegacyDesktopYpcOfferRenderer
    ) {
      // Leave paid content notices untouched
    }

    if (data.auxiliaryUi && data.auxiliaryUi.messageRenderers) {
      if (data.auxiliaryUi.messageRenderers.bkaEnforcementMessageViewModel) {
        delete data.auxiliaryUi.messageRenderers.bkaEnforcementMessageViewModel;
        removed += 1;
      }
    }

    return removed;
  }

  function pruneAdRenderers(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 8) return 0;
    let removed = 0;

    if (Array.isArray(obj)) {
      for (let i = obj.length - 1; i >= 0; i--) {
        const item = obj[i];
        if (
          item &&
          typeof item === 'object' &&
          (item.adSlotRenderer ||
            item.promotedSparklesWebRenderer ||
            item.promotedSparklesTextSearchRenderer ||
            item.displayAdRenderer ||
            item.bannerPromoRenderer ||
            item.statementBannerRenderer ||
            item.enforcementMessageViewModel ||
            (item.richItemRenderer &&
              item.richItemRenderer.content &&
              item.richItemRenderer.content.adSlotRenderer))
        ) {
          obj.splice(i, 1);
          removed += 1;
        } else {
          removed += pruneAdRenderers(item, depth + 1);
        }
      }
      return removed;
    }

    const keys = ['contents', 'items', 'onResponseReceivedEndpoints', 'playerOverlays'];
    for (const key of keys) {
      if (key in obj && obj[key]) {
        removed += pruneAdRenderers(obj[key], depth + 1);
      }
    }
    return removed;
  }

  // 1. Trap window.ytInitialPlayerResponse
  try {
    let initialPlayerResponse = window.ytInitialPlayerResponse;
    if (initialPlayerResponse && isEnabled()) {
      const count = prunePlayerPayload(initialPlayerResponse);
      notifyPruned(count);
    }

    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() {
        return initialPlayerResponse;
      },
      set(val) {
        if (val && isEnabled()) {
          const count = prunePlayerPayload(val);
          notifyPruned(count);
        }
        initialPlayerResponse = val;
      }
    });
  } catch {
    // Ignore if already non-configurable
  }

  // 2. Intercept window.fetch for /youtubei/v1/player and /youtubei/v1/next
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function (...args) {
      const response = await originalFetch.apply(this, args);
      if (!isEnabled()) return response;

      try {
        const req = args[0];
        const url = typeof req === 'string' ? req : req && req.url ? req.url : '';
        const isPlayerApi = url.includes('/youtubei/v1/player');
        const isNextApi = url.includes('/youtubei/v1/next') || url.includes('/youtubei/v1/browse');

        if (!isPlayerApi && !isNextApi) return response;

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return response;

        const cloned = response.clone();
        const json = await cloned.json();
        let removed = 0;

        if (isPlayerApi) {
          removed += prunePlayerPayload(json);
        } else if (isNextApi) {
          removed += prunePlayerPayload(json);
          removed += pruneAdRenderers(json);
        }

        if (removed > 0) {
          notifyPruned(removed);
          const headers = new Headers(response.headers);
          headers.delete('content-length');
          return new Response(JSON.stringify(json), {
            status: response.status,
            statusText: response.statusText,
            headers
          });
        }
      } catch {
        // Always fall back to untouched original response
      }

      return response;
    };
  }

  // 3. Intercept XMLHttpRequest for /youtubei/v1/player
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__ytFloatUrl = typeof url === 'string' ? url : String(url || '');
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__ytFloatUrl && this.__ytFloatUrl.includes('/youtubei/v1/player')) {
      this.addEventListener('readystatechange', function () {
        if (this.readyState !== 4 || !isEnabled()) return;
        try {
          if (this.responseType === '' || this.responseType === 'text') {
            const text = this.responseText;
            if (!text || text[0] !== '{') return;
            const json = JSON.parse(text);
            const removed = prunePlayerPayload(json);
            if (removed > 0) {
              notifyPruned(removed);
              const cleaned = JSON.stringify(json);
              Object.defineProperty(this, 'responseText', { value: cleaned });
              Object.defineProperty(this, 'response', { value: cleaned });
            }
          }
        } catch {
          // Ignore malformed payloads
        }
      });
    }
    return origSend.apply(this, args);
  };
})();
