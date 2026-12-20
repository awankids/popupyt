(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const videoId = params.get('v');
  const startTime = Math.max(0, parseInt(params.get('t') || '0', 10) || 0);
  const title = params.get('title') || 'YT Mini Video';
  const originTabId = params.get('tabId');

  const SIZE_PRESETS = {
    s: { width: 360, height: 204 },
    m: { width: 480, height: 270 },
    l: { width: 640, height: 360 }
  };

  const titleEl = document.getElementById('video-title');
  const iframeEl = document.getElementById('mini-iframe');
  const sensorEl = document.getElementById('hover-sensor');
  const topbarEl = document.getElementById('topbar');
  const placeBtn = document.getElementById('btn-place');
  const placeMenu = document.getElementById('place-menu');
  const returnBtn = document.getElementById('btn-return');
  const openYtBtn = document.getElementById('btn-open-yt');

  document.title = `${title} — YT Mini`;
  titleEl.textContent = title;

  if (!originTabId) {
    returnBtn.style.display = 'none';
  }

  const startedAt = Date.now();
  let lastExactTime = null;
  let activeVideoId = videoId;
  let hideTimer = null;

  window.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'YTF_POPOUT_TIME') return;
    if (typeof e.data.currentTime === 'number' && Number.isFinite(e.data.currentTime)) {
      lastExactTime = Math.max(0, Math.floor(e.data.currentTime));
    }
    if (e.data.videoId) {
      activeVideoId = e.data.videoId;
    }
  });
  let pointerOverBar = false;
  let menuOpen = false;
  let currentSize = 'm';
  let currentPos = 'br';

  try {
    chrome.storage.sync.get({ pipSize: 'm', pipPosition: 'br' }, (res) => {
      currentSize = res.pipSize || 'm';
      currentPos = res.pipPosition || 'br';
    });
  } catch {
    // Use defaults
  }

  function revealBar(ms = 1400) {
    document.body.classList.remove('bar-hidden');
    clearTimeout(hideTimer);
    if (pointerOverBar || menuOpen) return;
    hideTimer = setTimeout(() => {
      if (!pointerOverBar && !menuOpen) {
        document.body.classList.add('bar-hidden');
      }
    }, ms);
  }

  sensorEl.addEventListener('pointerenter', () => revealBar(1600));
  topbarEl.addEventListener('pointerenter', () => {
    pointerOverBar = true;
    clearTimeout(hideTimer);
    document.body.classList.remove('bar-hidden');
  });
  topbarEl.addEventListener('pointerleave', () => {
    pointerOverBar = false;
    revealBar(1000);
  });
  document.addEventListener('mouseleave', () => {
    pointerOverBar = false;
    if (!menuOpen) revealBar(600);
  });
  document.addEventListener('pointerdown', (e) => {
    if (menuOpen && !e.target.closest('#place-menu') && !e.target.closest('#btn-place')) {
      menuOpen = false;
      placeMenu.classList.remove('open');
      placeBtn.classList.remove('active');
      revealBar(900);
    }
  });

  function getScreenMetrics() {
    return {
      availLeft: typeof window.screen.availLeft === 'number' ? window.screen.availLeft : 0,
      availTop: typeof window.screen.availTop === 'number' ? window.screen.availTop : 0,
      availWidth: window.screen.availWidth || 1366,
      availHeight: window.screen.availHeight || 768
    };
  }

  function updatePopoutPlacement(pos, sizeKey) {
    const preset = SIZE_PRESETS[sizeKey] || SIZE_PRESETS.m;
    const chromeW = Math.max(0, (window.outerWidth || preset.width) - (window.innerWidth || preset.width));
    const chromeH = Math.max(0, (window.outerHeight || preset.height) - (window.innerHeight || preset.height));
    const targetPos = pos && pos !== 'remember' ? pos : 'br';

    chrome.runtime.sendMessage({
      type: 'POSITION_PIP_WINDOW',
      position: targetPos,
      width: preset.width + chromeW,
      height: preset.height + chromeH,
      screen: getScreenMetrics()
    }).catch(() => {});
  }

  placeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menuOpen = !menuOpen;
    placeMenu.classList.toggle('open', menuOpen);
    placeBtn.classList.toggle('active', menuOpen);
    if (menuOpen) {
      clearTimeout(hideTimer);
      document.body.classList.remove('bar-hidden');
    } else {
      revealBar(1000);
    }
  });

  placeMenu.querySelectorAll('[data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentSize = btn.dataset.size;
      chrome.storage.sync.set({ pipSize: currentSize });
      updatePopoutPlacement(currentPos, currentSize);
    });
  });

  placeMenu.querySelectorAll('[data-pos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentPos = btn.dataset.pos;
      chrome.storage.sync.set({ pipPosition: currentPos });
      updatePopoutPlacement(currentPos, currentSize);
    });
  });

  if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    const startParam = startTime > 0 ? `&t=${startTime}s` : '';
    iframeEl.src = `https://www.youtube.com/watch?v=${encodeURIComponent(
      videoId
    )}${startParam}&ytf_popup=1`;
  } else {
    titleEl.textContent = 'Video ID tidak valid';
  }

  function estimateCurrentTime() {
    if (typeof lastExactTime === 'number') {
      return lastExactTime;
    }
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    return startTime + Math.max(0, elapsed);
  }

  returnBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({
      type: 'RETURN_TO_TAB',
      tabId: originTabId ? Number(originTabId) : null,
      videoId: activeVideoId || videoId,
      title,
      currentTime: estimateCurrentTime()
    }).catch(() => {});
  });

  openYtBtn.addEventListener('click', () => {
    const vid = activeVideoId || videoId;
    if (!vid) return;
    const t = estimateCurrentTime();
    chrome.tabs.create({
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}${t > 1 ? `&t=${t}s` : ''}`
    });
    window.close();
  });

  // Show header briefly then slide away into True Frameless video
  revealBar(1800);
})();
