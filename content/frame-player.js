(function () {
  'use strict';

  // Only activate inside iframes opened with ?ytf_popup=1
  if (window.self === window.top) return;

  const isMarkedInUrl = (() => {
    try {
      return new URLSearchParams(window.location.search).get('ytf_popup') === '1';
    } catch {
      return false;
    }
  })();

  if (!isMarkedInUrl && !window.__ytFloatFrameMode) return;
  window.__ytFloatFrameMode = true;

  let resizeTimer = null;

  function applyFrameClass() {
    if (document.documentElement) {
      document.documentElement.classList.add('ytf-frame-mode');
    }
  }

  applyFrameClass();

  function triggerPlayerResize() {
    try {
      window.dispatchEvent(new Event('resize'));
      const player = document.getElementById('movie_player');
      if (player && typeof player.setSize === 'function') {
        player.setSize(window.innerWidth, window.innerHeight);
      }
    } catch {
      // Ignore
    }
  }

  function scheduleResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(triggerPlayerResize, 70);
  }

  function ensureAutoplayAndFit() {
    applyFrameClass();
    const video = document.querySelector('#movie_player video.html5-main-video, video');
    if (video && !video.__ytfAutoplayed && video.readyState >= 2) {
      video.__ytfAutoplayed = true;
      if (video.paused) {
        video.play().catch(() => {});
      }
      scheduleResize();
    }
  }

  function initFrameMode() {
    applyFrameClass();

    // Re-sync player & timeline bar dimensions after YouTube bootstraps
    setTimeout(triggerPlayerResize, 300);
    setTimeout(triggerPlayerResize, 900);
    setTimeout(triggerPlayerResize, 1800);

    // Keep timeline bar width synced whenever popup is resized
    if (typeof ResizeObserver === 'function' && document.documentElement) {
      const ro = new ResizeObserver(scheduleResize);
      ro.observe(document.documentElement);
    }

    const observer = new MutationObserver(() => {
      ensureAutoplayAndFit();
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    document.addEventListener('yt-navigate-finish', () => {
      applyFrameClass();
      setTimeout(triggerPlayerResize, 350);
    });

    // Report exact playback time to parent window (used by Mini Pop-out for accurate Return-to-Tab sync)
    setInterval(() => {
      try {
        const player = document.getElementById('movie_player');
        const video = document.querySelector('#movie_player video.html5-main-video, video');
        const currentTime =
          player && typeof player.getCurrentTime === 'function'
            ? Math.floor(player.getCurrentTime() || 0)
            : video && Number.isFinite(video.currentTime)
              ? Math.floor(video.currentTime)
              : null;
        if (currentTime !== null) {
          const urlVid = new URLSearchParams(window.location.search).get('v');
          window.parent.postMessage(
            { type: 'YTF_POPOUT_TIME', currentTime, videoId: urlVid || null },
            '*'
          );
        }
      } catch {
        // Ignore
      }
    }, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFrameMode, { once: true });
  } else {
    initFrameMode();
  }
})();
