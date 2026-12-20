(function () {
  'use strict';

  if (window.__ytFloatAdblockDomInstalled) return;
  window.__ytFloatAdblockDomInstalled = true;

  const STORAGE_FLAG = '__yt_float_adblock';
  const ENT = window.__ytFloatEntitlements;
  let userAdblockEnabled = true;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;
  let adblockEnabled = true;
  let savedMutedState = null;
  let savedPlaybackRate = null;
  let wasAdShowing = false;
  let pendingCountIncrement = 0;
  let countFlushTimer = null;

  function recomputeAdblockState() {
    const allowedByAdmin = ENT ? ENT.canUseFeature(adminConfig, 'adblock').allowed : true;
    applyEnabledState(Boolean(userAdblockEnabled) && allowedByAdmin);
  }

  function applyEnabledState(enabled) {
    adblockEnabled = Boolean(enabled);
    try {
      window.localStorage.setItem(STORAGE_FLAG, adblockEnabled ? '1' : '0');
    } catch {
      // Ignore storage access restrictions
    }
    if (document.documentElement) {
      document.documentElement.dataset.ytFloatAdblock = adblockEnabled ? 'on' : 'off';
    }
  }

  function queueBlockedCount(delta = 1) {
    if (!delta || delta <= 0) return;
    pendingCountIncrement += delta;
    if (countFlushTimer) return;
    countFlushTimer = setTimeout(() => {
      const amount = pendingCountIncrement;
      pendingCountIncrement = 0;
      countFlushTimer = null;
      try {
        chrome.runtime.sendMessage({ type: 'AD_BLOCKED', count: amount }).catch(() => {});
      } catch {
        // Extension context may be invalidated on reload
      }
    }, 600);
  }

  // Initial sync from chrome.storage.sync + admin entitlements
  try {
    chrome.storage.sync.get({ adblockEnabled: true }, (res) => {
      userAdblockEnabled = Boolean(res.adblockEnabled);
      recomputeAdblockState();
    });

    if (ENT) {
      ENT.loadAdminConfig((cfg) => {
        adminConfig = cfg;
        recomputeAdblockState();
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes.adblockEnabled) {
        userAdblockEnabled = Boolean(changes.adblockEnabled.newValue);
        recomputeAdblockState();
      }
      if (ENT && area === 'local' && changes[ENT.STORAGE_KEY]) {
        adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
        recomputeAdblockState();
      }
    });
  } catch {
    applyEnabledState(true);
  }

  // Ensure dataset is set once documentElement exists
  applyEnabledState(adblockEnabled);

  window.addEventListener('yt-float-ad-pruned', (e) => {
    const count = e && e.detail && typeof e.detail.count === 'number' ? e.detail.count : 1;
    queueBlockedCount(count);
  });

  const SKIP_BUTTON_SELECTORS = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button-slot button',
    'button.ytp-ad-skip-button-modern',
    '.videoAdUiSkipButton'
  ];

  function handleVideoAdFallback() {
    if (!adblockEnabled) return;

    const player = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    const video = player ? player.querySelector('video.html5-main-video') : document.querySelector('video');

    if (player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'))) {
      if (!wasAdShowing) {
        wasAdShowing = true;
        if (video) {
          savedMutedState = video.muted;
          savedPlaybackRate = video.playbackRate || 1;
        }
        queueBlockedCount(1);
      }

      if (video) {
        video.muted = true;
        if (Number.isFinite(video.duration) && video.duration > 0.2) {
          try {
            video.currentTime = Math.max(0, video.duration - 0.05);
          } catch {
            // Ignore seek errors on unbuffered streams
          }
        }
        try {
          if (video.playbackRate < 16) video.playbackRate = 16;
        } catch {
          // Ignore unsupported playbackRate
        }
      }

      for (const sel of SKIP_BUTTON_SELECTORS) {
        const btn = player.querySelector(sel);
        if (btn && btn.offsetParent !== null) {
          btn.click();
          break;
        }
      }
    } else if (wasAdShowing) {
      wasAdShowing = false;
      if (video) {
        if (savedMutedState !== null) video.muted = savedMutedState;
        if (savedPlaybackRate !== null) video.playbackRate = savedPlaybackRate;
      }
      savedMutedState = null;
      savedPlaybackRate = null;
    }

    // Close overlay ads
    const overlayCloseBtns = document.querySelectorAll('.ytp-ad-overlay-close-button');
    overlayCloseBtns.forEach((btn) => {
      if (btn && btn.offsetParent !== null) {
        btn.click();
        queueBlockedCount(1);
      }
    });

    // Dismiss anti-adblock enforcement dialog if shown
    const enforcement = document.querySelector('ytd-enforcement-message-view-model');
    if (enforcement) {
      const dialog = enforcement.closest('tp-yt-paper-dialog') || enforcement.closest('ytd-popup-container');
      if (dialog) {
        dialog.remove();
      } else {
        enforcement.remove();
      }
      const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop');
      if (backdrop) backdrop.remove();
      if (video && video.paused) {
        video.play().catch(() => {});
      }
      queueBlockedCount(1);
    }
  }

  function startObserver() {
    if (!document.body) {
      setTimeout(startObserver, 100);
      return;
    }

    const observer = new MutationObserver(() => {
      handleVideoAdFallback();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
    });

    // Lightweight periodic fallback check while playing
    setInterval(handleVideoAdFallback, 450);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }
})();
