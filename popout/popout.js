(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const videoId = params.get('v');
  const startTime = Math.max(0, parseInt(params.get('t') || '0', 10) || 0);
  const title = params.get('title') || 'YT Mini Video';
  const originTabId = params.get('tabId');

  const titleEl = document.getElementById('video-title');
  const iframeEl = document.getElementById('mini-iframe');
  const returnBtn = document.getElementById('btn-return');
  const openYtBtn = document.getElementById('btn-open-yt');
  const tipEl = document.getElementById('pip-tip');
  const closeTipBtn = document.getElementById('btn-close-tip');

  document.title = `${title} — YT Mini`;
  titleEl.textContent = title;

  if (!originTabId) {
    returnBtn.style.display = 'none';
  }

  const startedAt = Date.now();

  if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    const startParam = startTime > 0 ? `&t=${startTime}s` : '';
    iframeEl.src = `https://www.youtube.com/watch?v=${encodeURIComponent(
      videoId
    )}${startParam}&ytf_popup=1`;
  } else {
    titleEl.textContent = 'Video ID tidak valid';
  }

  function estimateCurrentTime() {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    return startTime + Math.max(0, elapsed);
  }

  returnBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({
      type: 'RETURN_TO_TAB',
      tabId: originTabId ? Number(originTabId) : null,
      videoId,
      currentTime: estimateCurrentTime()
    }).catch(() => {});
  });

  openYtBtn.addEventListener('click', () => {
    if (!videoId) return;
    const t = estimateCurrentTime();
    chrome.tabs.create({
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}${t > 1 ? `&t=${t}s` : ''}`
    });
    window.close();
  });

  closeTipBtn.addEventListener('click', () => {
    tipEl.classList.add('hidden');
  });
})();
