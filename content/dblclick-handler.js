(function () {
  'use strict';

  if (window.__ytFloatDblClickInstalled) return;
  window.__ytFloatDblClickInstalled = true;

  const ENT = window.__ytFloatEntitlements;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;

  let config = {
    dblclickEnabled: true,
    dblclickDelay: 320,
    altClickEnabled: true
  };

  function isPopupFeatureAllowed() {
    if (!ENT) return true;
    return ENT.canUseFeature(adminConfig, 'dblclickPopup').allowed;
  }

  try {
    chrome.storage.sync.get(config, (res) => {
      config = { ...config, ...res };
    });
    if (ENT) {
      ENT.loadAdminConfig((cfg) => {
        adminConfig = cfg;
      });
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync') {
        if (changes.dblclickEnabled) config.dblclickEnabled = Boolean(changes.dblclickEnabled.newValue);
        if (changes.dblclickDelay) config.dblclickDelay = Number(changes.dblclickDelay.newValue) || 320;
        if (changes.altClickEnabled) config.altClickEnabled = Boolean(changes.altClickEnabled.newValue);
      } else if (ENT && area === 'local' && changes[ENT.STORAGE_KEY]) {
        adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
      }
    });
  } catch {
    // Use default config
  }

  let pendingTimer = null;
  let pendingVideoId = null;
  let isReplayingClick = false;

  // Exclude only the actual watch/shorts primary player, navbar, comments, and our own popup.
  // IMPORTANT: Do NOT exclude `.html5-video-player` globally because YouTube's homepage
  // hover preview (`ytd-video-preview`) uses `.html5-video-player`!
  const EXCLUDED_CONTAINERS = [
    '#yt-float-popup-root',
    'ytd-watch-flexy #player-container',
    'ytd-watch-flexy #movie_player',
    'ytd-watch-grid #player-container',
    'ytd-watch-grid #movie_player',
    'ytd-reel-video-renderer #shorts-player',
    'ytd-shorts #shorts-player',
    '#masthead-container',
    'ytd-masthead',
    'ytd-miniplayer',
    'ytd-comments',
    'ytd-comment-view-model',
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-macro-markers-description-chapters"]',
    'ytd-macro-markers-list-renderer'
  ].join(',');

  const CARD_SELECTORS = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-compact-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-playlist-video-renderer',
    'ytd-reel-item-renderer',
    'yt-lockup-view-model',
    'ytm-shorts-lockup-view-model',
    'ytm-shorts-lockup-view-model-v2',
    'ytd-video-preview'
  ].join(',');

  const INTERACTIVE_CONTROL_SELECTORS = [
    'button',
    'yt-icon-button',
    'ytd-menu-renderer',
    'ytd-thumbnail-overlay-toggle-button-renderer',
    '.ytp-inline-preview-controls',
    'ytd-channel-name',
    'a[href^="/@"]',
    'a[href^="/channel/"]',
    'a[href^="/c/"]',
    'a[href^="/user/"]',
    '#menu'
  ].join(',');

  function parseYouTubeVideoUrl(href) {
    if (!href) return null;
    try {
      const url = new URL(href, window.location.origin);
      if (!url.hostname.endsWith('youtube.com') && url.hostname !== 'youtu.be') {
        return null;
      }

      if (url.pathname === '/watch') {
        const videoId = url.searchParams.get('v');
        if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
          const tParam = url.searchParams.get('t');
          const startTime = tParam ? parseInt(tParam, 10) || 0 : 0;
          return { videoId, isShort: false, startTime, url: url.href };
        }
      }

      const shortsMatch = url.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})/);
      if (shortsMatch) {
        return { videoId: shortsMatch[1], isShort: true, startTime: 0, url: url.href };
      }
    } catch {
      return null;
    }
    return null;
  }

  function cleanTitleText(raw) {
    if (!raw) return '';
    return raw
      .replace(/\s+\d+\s+(hours?|minutes?|seconds?|jam|menit|detik)(?:,\s*\d+\s+(minutes?|seconds?|menit|detik))*\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractTitle(anchor, cardHint) {
    const card = cardHint || (anchor && anchor.closest(CARD_SELECTORS));

    if (card) {
      const titleEl = card.querySelector(
        '#video-title, a#video-title-link, .yt-lockup-metadata-view-model__title, h3 a, .shortsLockupViewModelHostMetadataTitle'
      );
      if (titleEl) {
        const text = cleanTitleText(titleEl.getAttribute('title') || titleEl.textContent || '');
        if (text && text.length > 1) return text;
      }
    }

    if (anchor) {
      const fallback = cleanTitleText(
        anchor.getAttribute('title') ||
        anchor.textContent ||
        anchor.getAttribute('aria-label') ||
        ''
      );
      if (fallback && fallback.length < 180) return fallback;
    }

    return 'YouTube Popup';
  }

  function findAnchorInElement(el) {
    if (!(el instanceof Element)) return null;

    // 1. Direct anchor ancestor
    const directAnchor = el.closest('a[href]');
    if (directAnchor && parseYouTubeVideoUrl(directAnchor.getAttribute('href') || directAnchor.href)) {
      return { anchor: directAnchor, card: directAnchor.closest(CARD_SELECTORS) };
    }

    // 2. Inside YouTube hover preview overlay (`ytd-video-preview`)
    const preview = el.closest('ytd-video-preview, #video-preview');
    if (preview) {
      const previewAnchor = preview.querySelector(
        'a#media-container-link[href], a#thumbnail[href], a[href*="/watch"], a[href*="/shorts/"]'
      );
      if (previewAnchor && parseYouTubeVideoUrl(previewAnchor.getAttribute('href') || previewAnchor.href)) {
        return { anchor: previewAnchor, card: preview };
      }
    }

    // 3. Inside a video card's thumbnail/title area (even if click lands on an overlay div)
    const card = el.closest(CARD_SELECTORS);
    if (card) {
      const isThumbOrTitle = Boolean(
        el.closest(
          'ytd-thumbnail, yt-thumbnail-view-model, #thumbnail, #dismissible, .yt-lockup-view-model__content-image, #video-title, h3, .shortsLockupViewModelHostThumbnailContainer'
        )
      );
      if (isThumbOrTitle) {
        const cardAnchor = card.querySelector(
          'a#thumbnail[href], a.yt-lockup-view-model__content-image[href], a#video-title-link[href], a[href*="/watch"], a[href*="/shorts/"]'
        );
        if (cardAnchor && parseYouTubeVideoUrl(cardAnchor.getAttribute('href') || cardAnchor.href)) {
          return { anchor: cardAnchor, card };
        }
      }
    }

    return null;
  }

  function findVideoLinkFromEvent(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    const primaryTarget = path[0] instanceof Element ? path[0] : e.target instanceof Element ? e.target : null;

    if (!primaryTarget) return null;

    // Never intercept inside our own popup, navbar, comments, or watch-page primary player
    for (const node of path) {
      if (!(node instanceof Element)) continue;
      if (node.id === 'yt-float-popup-root') return null;
      if (node.matches && node.matches(EXCLUDED_CONTAINERS)) {
        // Double-check it's not a hover preview player
        if (!node.closest('ytd-video-preview')) return null;
      }
    }

    // Ignore clicks on buttons, 3-dot menus, channel links, and preview mute/CC buttons
    if (primaryTarget.closest(INTERACTIVE_CONTROL_SELECTORS)) {
      return null;
    }

    // Try direct path lookup first
    let found = findAnchorInElement(primaryTarget);

    // Fallback: inspect elements underneath cursor (handles floating `ytd-video-preview` over cards)
    if (!found && typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      for (const el of stack) {
        if (el.closest(EXCLUDED_CONTAINERS) && !el.closest('ytd-video-preview')) continue;
        const candidate = findAnchorInElement(el);
        if (candidate) {
          found = candidate;
          break;
        }
      }
    }

    if (!found || !found.anchor) return null;

    const parsed = parseYouTubeVideoUrl(found.anchor.getAttribute('href') || found.anchor.href);
    if (!parsed) return null;

    // Also try to grab title from underlying card if `found.card` was `ytd-video-preview`
    let cardForTitle = found.card;
    if (cardForTitle && cardForTitle.tagName === 'YTD-VIDEO-PREVIEW' && typeof e.clientX === 'number') {
      const stack = document.elementsFromPoint(e.clientX, e.clientY);
      for (const el of stack) {
        const underlyingCard = el.closest(CARD_SELECTORS);
        if (underlyingCard && underlyingCard.tagName !== 'YTD-VIDEO-PREVIEW') {
          cardForTitle = underlyingCard;
          break;
        }
      }
    }

    return {
      anchor: found.anchor,
      ...parsed,
      title: extractTitle(found.anchor, cardForTitle)
    };
  }

  function replaySingleClick(anchor, fallbackUrl) {
    isReplayingClick = true;
    try {
      if (anchor && anchor.isConnected) {
        anchor.click();
      } else if (fallbackUrl) {
        window.location.href = fallbackUrl;
      }
    } finally {
      setTimeout(() => {
        isReplayingClick = false;
      }, 60);
    }
  }

  function openInPopup(info) {
    if (window.__ytFloatPopup && typeof window.__ytFloatPopup.open === 'function') {
      window.__ytFloatPopup.open(info);
    }
  }

  // Capture on `window` so we ALWAYS run before YouTube's internal SPA / preview listeners
  window.addEventListener(
    'click',
    (e) => {
      if (isReplayingClick) return;
      if (window.__ytFloatPopup && window.__ytFloatPopup.isOpen()) return;
      if (!isPopupFeatureAllowed()) return;
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;

      const info = findVideoLinkFromEvent(e);
      if (!info) return;

      // Instant trigger: Alt + Click
      if (config.altClickEnabled && e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        clearTimeout(pendingTimer);
        pendingTimer = null;
        pendingVideoId = null;
        openInPopup(info);
        return;
      }

      if (!config.dblclickEnabled) return;

      // Intercept click to distinguish single-click vs double-click
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();

      if (pendingTimer && pendingVideoId === info.videoId) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
        pendingVideoId = null;
        openInPopup(info);
        return;
      }

      clearTimeout(pendingTimer);
      pendingVideoId = info.videoId;
      const delay = Math.min(550, Math.max(160, Number(config.dblclickDelay) || 320));

      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        pendingVideoId = null;
        replaySingleClick(info.anchor, info.url);
      }, delay);
    },
    true
  );

  window.addEventListener(
    'dblclick',
    (e) => {
      if (!config.dblclickEnabled || !isPopupFeatureAllowed()) return;
      const info = findVideoLinkFromEvent(e);
      if (!info) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    },
    true
  );
})();
