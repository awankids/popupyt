(function () {
  'use strict';

  if (window.__ytFloatPipManagerInstalled) return;
  window.__ytFloatPipManagerInstalled = true;

  const isTopFrame = window.self === window.top;
  const ENT = window.__ytFloatEntitlements;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;

  const DEFAULT_PIP_SETTINGS = {
    autoPipOnTabSwitch: true,
    preferDocumentPiP: true,
    pipPosition: 'br', // 'remember' | 'br' | 'bl' | 'tr' | 'tl' | 'center'
    pipSize: 'm',      // 's' | 'm' | 'l'
    pipAutoHideBar: true
  };

  const PIP_SIZE_PRESETS = {
    s: { width: 360, height: 204 },
    m: { width: 480, height: 270 },
    l: { width: 640, height: 360 }
  };

  let pipSettings = { ...DEFAULT_PIP_SETTINGS };
  let activeDocPiP = null; // { pipWin, cleanup }

  try {
    chrome.storage.sync.get(DEFAULT_PIP_SETTINGS, (res) => {
      pipSettings = { ...DEFAULT_PIP_SETTINGS, ...res };
      registerAutoPiPHandler();
    });

    if (ENT) {
      ENT.loadAdminConfig((cfg) => {
        adminConfig = cfg;
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (ENT && area === 'local' && changes[ENT.STORAGE_KEY]) {
        adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
        return;
      }
      if (area !== 'sync') return;
      if (changes.autoPipOnTabSwitch) {
        pipSettings.autoPipOnTabSwitch = Boolean(changes.autoPipOnTabSwitch.newValue);
        registerAutoPiPHandler();
      }
      if (changes.preferDocumentPiP) {
        pipSettings.preferDocumentPiP = Boolean(changes.preferDocumentPiP.newValue);
      }
      if (changes.pipPosition) {
        pipSettings.pipPosition = String(changes.pipPosition.newValue || 'br');
      }
      if (changes.pipSize) {
        pipSettings.pipSize = String(changes.pipSize.newValue || 'm');
      }
      if (changes.pipAutoHideBar) {
        pipSettings.pipAutoHideBar = Boolean(changes.pipAutoHideBar.newValue);
      }
    });
  } catch {
    // Use defaults
  }

  function getActiveVideoElement(doc = document) {
    const videos = Array.from(doc.querySelectorAll('video'));
    const playing = videos.find((v) => !v.paused && !v.ended && v.readyState >= 2);
    if (playing) return playing;
    return doc.querySelector('#movie_player video.html5-main-video') || videos[0] || null;
  }

  function extractPageVideoId() {
    try {
      const url = new URL(window.location.href);
      if (url.pathname === '/watch') {
        return url.searchParams.get('v');
      }
      const shortsMatch = url.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})/);
      if (shortsMatch) return shortsMatch[1];
      const embedMatch = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{11})/);
      if (embedMatch) return embedMatch[1];
    } catch {
      return null;
    }
    return null;
  }

  function extractPageTitle() {
    const h1 = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title yt-formatted-string');
    if (h1 && h1.textContent.trim()) return h1.textContent.trim();
    return document.title.replace(/\s*-\s*YouTube\s*$/, '').trim() || 'YouTube Video';
  }

  function getScreenMetrics() {
    return {
      availLeft: typeof window.screen.availLeft === 'number' ? window.screen.availLeft : 0,
      availTop: typeof window.screen.availTop === 'number' ? window.screen.availTop : 0,
      availWidth: window.screen.availWidth || window.innerWidth || 1366,
      availHeight: window.screen.availHeight || window.innerHeight || 768
    };
  }

  function requestNativePiPPlacement(position, sizeKey) {
    const preset = PIP_SIZE_PRESETS[sizeKey || pipSettings.pipSize] || PIP_SIZE_PRESETS.m;
    const targetPos = position || pipSettings.pipPosition;
    if (!targetPos || targetPos === 'remember') return;

    try {
      chrome.runtime.sendMessage({
        type: 'POSITION_PIP_WINDOW',
        position: targetPos,
        width: preset.width,
        height: preset.height,
        screen: getScreenMetrics()
      }).catch(() => {});
    } catch {
      // Ignore
    }
  }

  function buildDocPiPStyles() {
    return `
      * {
        box-sizing: border-box;
      }

      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        overflow: hidden !important;
        background: #000 !important;
        border: none !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      }

      #ytf-docpip-stage {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        background: #000;
        overflow: hidden;
      }

      #ytf-docpip-stage #movie_player {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw !important;
        height: 100vh !important;
        max-width: 100vw !important;
        max-height: 100vh !important;
        min-width: 0 !important;
        min-height: 0 !important;
        border-radius: 0 !important;
        background: #000 !important;
      }

      #ytf-docpip-stage #movie_player .html5-video-container {
        width: 100% !important;
        height: 100% !important;
        inset: 0 !important;
      }

      #ytf-docpip-stage #movie_player video.html5-main-video {
        width: 100% !important;
        height: 100% !important;
        left: 0 !important;
        top: 0 !important;
        object-fit: contain !important;
      }

      #ytf-docpip-stage #movie_player .ytp-chrome-bottom {
        left: 10px !important;
        right: 10px !important;
        width: calc(100% - 20px) !important;
      }

      #ytf-docpip-stage .ytp-size-button,
      #ytf-docpip-stage .ytp-miniplayer-button,
      #ytf-docpip-stage .ytf-player-pip-btn {
        display: none !important;
      }

      /* Invisible top sensor strip so bar reappears smoothly */
      #ytf-docpip-sensor {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 22px;
        z-index: 2147483645;
        background: transparent;
      }

      /* True Frameless Auto-Hide Top Bar — Apple Vibrancy */
      #ytf-docpip-bar {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        height: 40px;
        padding: 0 9px;
        display: flex;
        align-items: center;
        gap: 5px;
        background: linear-gradient(180deg, rgba(20, 20, 24, 0.86) 0%, rgba(20, 20, 24, 0.52) 72%, transparent 100%);
        backdrop-filter: blur(22px) saturate(180%);
        -webkit-backdrop-filter: blur(22px) saturate(180%);
        z-index: 2147483646;
        opacity: 1;
        transform: translateY(0);
        transition: opacity 220ms cubic-bezier(0.22, 1, 0.36, 1), transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
        user-select: none;
        -webkit-font-smoothing: antialiased;
      }

      body.bar-hidden #ytf-docpip-bar {
        opacity: 0;
        transform: translateY(-100%);
        pointer-events: none;
      }

      .dp-title {
        flex: 1;
        min-width: 0;
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: -0.012em;
        color: rgba(255, 255, 255, 0.95);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        padding-left: 4px;
      }

      .dp-btn {
        appearance: none;
        border: none;
        background: rgba(255, 255, 255, 0.14);
        color: rgba(255, 255, 255, 0.96);
        height: 25px;
        padding: 0 8px;
        border-radius: 7px;
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background 120ms ease-out, transform 90ms ease-out;
        flex-shrink: 0;
      }

      .dp-btn:hover {
        background: rgba(255, 255, 255, 0.26);
      }

      .dp-btn:active {
        transform: scale(0.94);
      }

      .dp-btn.active {
        background: #0a84ff;
        color: #fff;
      }

      .dp-menu {
        position: fixed;
        top: 42px;
        right: 8px;
        width: 202px;
        padding: 10px;
        border-radius: 13px;
        background: rgba(28, 28, 32, 0.88);
        backdrop-filter: blur(26px) saturate(190%);
        -webkit-backdrop-filter: blur(26px) saturate(190%);
        box-shadow: 0 18px 44px rgba(0, 0, 0, 0.58), inset 0 0.5px 0 rgba(255, 255, 255, 0.2);
        border: none;
        display: none;
        flex-direction: column;
        gap: 8px;
        z-index: 2147483647;
        transform-origin: top right;
      }

      .dp-menu.open {
        display: flex;
      }

      .dp-menu-label {
        font-size: 9.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.055em;
        color: rgba(235, 235, 245, 0.56);
      }

      .dp-row {
        display: flex;
        gap: 5px;
      }

      .dp-chip {
        flex: 1;
        appearance: none;
        border: none;
        background: rgba(255, 255, 255, 0.11);
        color: #fff;
        height: 27px;
        border-radius: 7px;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: background 120ms ease-out, transform 90ms ease-out;
      }

      .dp-chip:hover {
        background: #0a84ff;
      }

      .dp-chip:active {
        transform: scale(0.95);
      }

      #ytf-docpip-toast {
        position: fixed;
        left: 50%;
        bottom: 14px;
        transform: translateX(-50%);
        background: rgba(28, 28, 32, 0.88);
        backdrop-filter: blur(18px) saturate(180%);
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.44), inset 0 0.5px 0 rgba(255, 255, 255, 0.18);
        color: rgba(255, 255, 255, 0.96);
        font-size: 11px;
        font-weight: 600;
        padding: 6px 12px;
        border-radius: 999px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 160ms ease;
        z-index: 2147483647;
        white-space: nowrap;
      }

      #ytf-docpip-toast.show {
        opacity: 1;
      }

      @media (prefers-reduced-motion: reduce) {
        #ytf-docpip-bar {
          transition: opacity 150ms ease;
          transform: none !important;
        }
      }

      @media (prefers-reduced-transparency: reduce) {
        #ytf-docpip-bar,
        .dp-menu,
        #ytf-docpip-toast {
          background: #1c1c1e !important;
          backdrop-filter: none !important;
        }
      }
    `;
  }

  function copyPlayerStylesheets(sourceDoc, targetDoc) {
    let copiedAny = false;
    try {
      const sheets = Array.from(sourceDoc.styleSheets || []);
      for (const sheet of sheets) {
        const href = sheet.href || '';
        const isPlayerSheet = href.includes('www-player') || href.includes('/s/player/');
        if (!isPlayerSheet) continue;

        try {
          const rules = Array.from(sheet.cssRules || []);
          if (rules.length > 0) {
            const cssText = rules
              .map((r) => r.cssText)
              .join('\n')
              .replace(/position-visibility\s*:\s*anchors-visible/g, 'position-visibility: anchor-visible');
            const style = targetDoc.createElement('style');
            style.textContent = cssText;
            targetDoc.head.appendChild(style);
            copiedAny = true;
          }
        } catch {
          // Cross-origin fallback: link only player stylesheet (skip YouTube page base CSS)
          const clone = targetDoc.createElement('link');
          clone.rel = 'stylesheet';
          clone.href = href;
          targetDoc.head.appendChild(clone);
          copiedAny = true;
        }
      }
    } catch {
      // Fallback styles below still ensure video fills 100%
    }

    if (!copiedAny) {
      try {
        const links = sourceDoc.querySelectorAll('link[rel="stylesheet"]');
        links.forEach((link) => {
          const href = link.href || '';
          if (href.includes('www-player') || href.includes('/s/player/')) {
            const clone = targetDoc.createElement('link');
            clone.rel = 'stylesheet';
            clone.href = href;
            targetDoc.head.appendChild(clone);
          }
        });
      } catch {
        // Ignore
      }
    }
  }

  // --- Frameless Document Picture-in-Picture Engine (Top Frame Only) ---
  async function openDocumentPiP(options = {}) {
    if (!isTopFrame) return false;
    if (!('documentPictureInPicture' in window)) return false;

    // If a Document PiP window is already open, close it (toggle behavior)
    if (window.documentPictureInPicture.window) {
      window.documentPictureInPicture.window.close();
      return true;
    }

    const sourceDoc = options.sourceDocument || document;
    const sourceWin = options.sourceWindow || window;
    const moviePlayer = sourceDoc.getElementById('movie_player') || sourceDoc.querySelector('.html5-video-player');
    const video = getActiveVideoElement(sourceDoc);

    if (!moviePlayer || !video) return false;

    const sizePreset = PIP_SIZE_PRESETS[pipSettings.pipSize] || PIP_SIZE_PRESETS.m;
    const title = options.title || extractPageTitle();

    let pipWin = null;
    try {
      pipWin = await window.documentPictureInPicture.requestWindow({
        width: sizePreset.width,
        height: sizePreset.height,
        disallowReturnToOpener: true,
        preferInitialWindowPlacement: pipSettings.pipPosition !== 'remember'
      });
    } catch {
      return false;
    }

    // Save original DOM location so player returns with zero reload
    const originalParent = moviePlayer.parentNode;
    const originalNextSibling = moviePlayer.nextSibling;

    // Optional clean placeholder in watch page while in Document PiP
    let placeholder = null;
    if (!options.isFromPopup && originalParent) {
      placeholder = sourceDoc.createElement('div');
      placeholder.id = 'ytf-docpip-placeholder';
      placeholder.style.cssText = [
        'width:100%',
        'height:100%',
        'min-height:360px',
        'display:flex',
        'flex-direction:column',
        'align-items:center',
        'justify-content:center',
        'gap:12px',
        'background:radial-gradient(circle at center, #181c2a 0%, #0d0f17 100%)',
        'color:#f4f6fb',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'border-radius:12px'
      ].join(';');
      placeholder.innerHTML = `
        <div style="font-size:15px;font-weight:600;">Video sedang diputar di Document PiP (Always-on-Top)</div>
        <button id="ytf-return-from-docpip" style="border:none;background:#ff3b3b;color:#fff;padding:8px 16px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;">↩ Kembalikan ke Halaman Ini</button>
      `;
      originalParent.insertBefore(placeholder, originalNextSibling);
      const retBtn = placeholder.querySelector('#ytf-return-from-docpip');
      if (retBtn) {
        retBtn.addEventListener('click', () => {
          returnRequested = true;
          pipWin.close();
        });
      }
    }

    pipWin.document.title = `${title} — YT PiP`;
    copyPlayerStylesheets(sourceDoc, pipWin.document);

    const styleEl = pipWin.document.createElement('style');
    styleEl.textContent = buildDocPiPStyles();
    pipWin.document.head.appendChild(styleEl);

    pipWin.document.body.innerHTML = `
      <div id="ytf-docpip-stage"></div>
      <div id="ytf-docpip-sensor"></div>
      <div id="ytf-docpip-bar">
        <span class="dp-title" id="dp-title"></span>
        <button class="dp-btn" id="dp-back10" title="Mundur 10 detik">-10d</button>
        <button class="dp-btn" id="dp-fwd10" title="Maju 10 detik">+10d</button>
        <button class="dp-btn" id="dp-speed" title="Kecepatan (Klik = preset, Scroll = ±0.25×)">1×</button>
        <button class="dp-btn" id="dp-spatial" title="Spatial Audio 3D ala Dolby">🎧</button>
        <button class="dp-btn" id="dp-boost" title="Volume Booster hingga 300%">🔊+</button>
        <button class="dp-btn" id="dp-shot" title="Screenshot 1-Klik">📷</button>
        <button class="dp-btn" id="dp-place" title="Penempatan & Ukuran PiP">⊞</button>
        <button class="dp-btn" id="dp-return" title="Kembali ke Tab/Popup">↩</button>
      </div>
      <div class="dp-menu" id="dp-menu">
        <div class="dp-menu-label">Ukuran PiP</div>
        <div class="dp-row">
          <button class="dp-chip" data-pip-size="s">S</button>
          <button class="dp-chip" data-pip-size="m">M</button>
          <button class="dp-chip" data-pip-size="l">L</button>
        </div>
        <div class="dp-menu-label">Pindah Sudut (via Pop-out)</div>
        <div class="dp-row">
          <button class="dp-chip" data-pip-pos="tl" title="Buka Pop-out di Kiri Atas">↖</button>
          <button class="dp-chip" data-pip-pos="tr" title="Buka Pop-out di Kanan Atas">↗</button>
          <button class="dp-chip" data-pip-pos="center" title="Buka Pop-out di Tengah">◎</button>
          <button class="dp-chip" data-pip-pos="bl" title="Buka Pop-out di Kiri Bawah">↙</button>
          <button class="dp-chip" data-pip-pos="br" title="Buka Pop-out di Kanan Bawah">↘</button>
        </div>
        <div style="font-size:10px;line-height:1.35;color:rgba(235,235,245,0.52);">
          Info: Chrome membatasi geser otomatis Document PiP. Seret bilah atas untuk geser manual, atau klik sudut di atas untuk Pop-out.
        </div>
      </div>
      <div id="ytf-docpip-toast"></div>
    `;

    const stage = pipWin.document.getElementById('ytf-docpip-stage');
    const sensor = pipWin.document.getElementById('ytf-docpip-sensor');
    const bar = pipWin.document.getElementById('ytf-docpip-bar');
    const menu = pipWin.document.getElementById('dp-menu');
    const toast = pipWin.document.getElementById('ytf-docpip-toast');
    const titleNode = pipWin.document.getElementById('dp-title');
    const speedBtn = pipWin.document.getElementById('dp-speed');
    const spatialBtn = pipWin.document.getElementById('dp-spatial');
    const boostBtn = pipWin.document.getElementById('dp-boost');
    const placeBtn = pipWin.document.getElementById('dp-place');

    titleNode.textContent = title;

    // Move live #movie_player into Document PiP without reloading stream!
    stage.appendChild(moviePlayer);

    // Notify caller (e.g. popup-player hides overlay while Document PiP is active)
    if (typeof options.onEnter === 'function') {
      options.onEnter(pipWin);
    }

    // Apply preferred corner placement via Background Service Worker
    if (pipSettings.pipPosition && pipSettings.pipPosition !== 'remember') {
      setTimeout(() => requestNativePiPPlacement(pipSettings.pipPosition, pipSettings.pipSize), 80);
    }

    // Trigger player layout recalculation inside PiP window
    const syncPlayerResize = () => {
      try {
        sourceWin.dispatchEvent(new Event('resize'));
        pipWin.dispatchEvent(new Event('resize'));
      } catch {
        // Ignore
      }
    };
    setTimeout(syncPlayerResize, 120);
    setTimeout(syncPlayerResize, 450);

    let toastTimer = null;
    function showPipToast(msg) {
      toast.textContent = msg;
      toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
    }

    // Frameless Auto-Hide Top Bar Controller
    let barHideTimer = null;
    let pointerOverBar = false;
    let menuOpen = false;

    function revealBar(ms = 1400) {
      pipWin.document.body.classList.remove('bar-hidden');
      clearTimeout(barHideTimer);
      if (!pipSettings.pipAutoHideBar || pointerOverBar || menuOpen) return;
      barHideTimer = setTimeout(() => {
        if (!pointerOverBar && !menuOpen && pipSettings.pipAutoHideBar) {
          pipWin.document.body.classList.add('bar-hidden');
        }
      }, ms);
    }

    sensor.addEventListener('pointerenter', () => revealBar(1600));
    bar.addEventListener('pointerenter', () => {
      pointerOverBar = true;
      clearTimeout(barHideTimer);
      pipWin.document.body.classList.remove('bar-hidden');
    });
    bar.addEventListener('pointerleave', () => {
      pointerOverBar = false;
      revealBar(1000);
    });
    pipWin.document.addEventListener('mouseleave', () => {
      pointerOverBar = false;
      if (!menuOpen) revealBar(600);
    });
    pipWin.document.addEventListener(
      'mousemove',
      (ev) => {
        if (ev.clientY <= 44) revealBar(1400);
      },
      { passive: true }
    );
    pipWin.document.addEventListener('pointerdown', (ev) => {
      if (menuOpen && !ev.target.closest('#dp-menu') && !ev.target.closest('#dp-place')) {
        menuOpen = false;
        menu.classList.remove('open');
        placeBtn.classList.remove('active');
        revealBar(900);
      }
    });

    // Media Pro helper attached to sourceWin — bind live PiP video so Speed/Booster/Spatial work
    const mediaPro = sourceWin.__ytFloatMediaPro || null;
    const SPEED_CYCLE = [1, 1.25, 1.5, 2, 2.5, 3, 4, 0.5];
    const BOOST_CYCLE = [100, 150, 200, 250, 300];

    function getLivePiPVideo() {
      return (
        moviePlayer.querySelector('video.html5-main-video') ||
        stage.querySelector('video') ||
        video
      );
    }

    if (mediaPro && typeof mediaPro.setExternalVideo === 'function') {
      mediaPro.setExternalVideo(getLivePiPVideo());
    }

    function seekVideoBy(deltaSec) {
      const liveVid = getLivePiPVideo();
      const hasPlayerApi =
        typeof moviePlayer.getCurrentTime === 'function' &&
        typeof moviePlayer.seekTo === 'function';

      const current = hasPlayerApi
        ? Number(moviePlayer.getCurrentTime()) || 0
        : liveVid
          ? Number(liveVid.currentTime) || 0
          : 0;

      const rawDur =
        typeof moviePlayer.getDuration === 'function'
          ? Number(moviePlayer.getDuration())
          : liveVid
            ? Number(liveVid.duration)
            : NaN;
      const maxTime = Number.isFinite(rawDur) && rawDur > 0 ? Math.max(0, rawDur - 0.5) : Infinity;
      const target = Math.min(maxTime, Math.max(0, current + deltaSec));

      if (hasPlayerApi) {
        try {
          moviePlayer.seekTo(target, true);
        } catch {
          if (liveVid) liveVid.currentTime = target;
        }
      } else if (liveVid) {
        liveVid.currentTime = target;
      }
    }

    function syncControlLabels() {
      const liveVid = getLivePiPVideo();
      const rate = mediaPro ? mediaPro.getSpeed() : (liveVid && liveVid.playbackRate) || 1;
      const boost = mediaPro ? mediaPro.getBoost() : 100;
      const spatial = mediaPro && mediaPro.getSpatialMode ? mediaPro.getSpatialMode() : 'off';
      speedBtn.textContent = `${Number(rate.toFixed(2))}×`;
      speedBtn.classList.toggle('active', Math.abs(rate - 1) > 0.02);
      boostBtn.textContent = boost > 100 ? `${boost}%` : '🔊+';
      boostBtn.classList.toggle('active', boost > 100);
      if (spatialBtn) {
        const preset = mediaPro && mediaPro.SPATIAL_PRESETS ? mediaPro.SPATIAL_PRESETS[spatial] : null;
        spatialBtn.textContent = preset ? preset.shortLabel : '🎧';
        spatialBtn.classList.toggle('active', spatial !== 'off');
      }
    }
    syncControlLabels();

    if (spatialBtn) {
      spatialBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!mediaPro || !mediaPro.setSpatialMode) return;
        if (mediaPro.setExternalVideo) mediaPro.setExternalVideo(getLivePiPVideo());
        const order = mediaPro.SPATIAL_ORDER || ['off', 'cinema', 'music', 'voice', 'gaming', '8d'];
        const cur = mediaPro.getSpatialMode();
        const next = order[(order.indexOf(cur) + 1) % order.length];
        const applied = mediaPro.setSpatialMode(next, false);
        syncControlLabels();
        const lbl = mediaPro.SPATIAL_PRESETS?.[applied]?.label || applied;
        showPipToast(applied === next ? `Spatial: ${lbl}` : '🔒 Fitur Pro: Spatial Audio 3D');
      });
    }

    pipWin.document.getElementById('dp-back10').addEventListener('click', (e) => {
      e.stopPropagation();
      seekVideoBy(-10);
      showPipToast('-10 detik');
    });

    pipWin.document.getElementById('dp-fwd10').addEventListener('click', (e) => {
      e.stopPropagation();
      seekVideoBy(10);
      showPipToast('+10 detik');
    });

    speedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const liveVid = getLivePiPVideo();
      if (mediaPro && mediaPro.setExternalVideo) mediaPro.setExternalVideo(liveVid);
      const cur = mediaPro ? mediaPro.getSpeed() : (liveVid && liveVid.playbackRate) || 1;
      const idx = SPEED_CYCLE.findIndex((s) => Math.abs(s - cur) < 0.05);
      const next = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
      let applied = next;
      if (mediaPro) applied = mediaPro.setSpeed(next, false);
      else if (liveVid) liveVid.playbackRate = next;
      syncControlLabels();
      showPipToast(applied === next ? `Kecepatan: ${applied}×` : `🔒 Max ${applied}× (Fitur Pro)`);
    });

    speedBtn.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const liveVid = getLivePiPVideo();
        if (mediaPro && mediaPro.setExternalVideo) mediaPro.setExternalVideo(liveVid);
        const cur = mediaPro ? mediaPro.getSpeed() : (liveVid && liveVid.playbackRate) || 1;
        const next = Math.round(Math.min(4, Math.max(0.25, cur + (e.deltaY < 0 ? 0.25 : -0.25))) * 100) / 100;
        let applied = next;
        if (mediaPro) applied = mediaPro.setSpeed(next, false);
        else if (liveVid) liveVid.playbackRate = next;
        syncControlLabels();
        showPipToast(`Kecepatan: ${applied}×`);
      },
      { passive: false }
    );

    boostBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!mediaPro) return;
      if (mediaPro.setExternalVideo) mediaPro.setExternalVideo(getLivePiPVideo());
      const cur = mediaPro.getBoost();
      const idx = BOOST_CYCLE.findIndex((b) => Math.abs(b - cur) < 15);
      const next = BOOST_CYCLE[(idx + 1) % BOOST_CYCLE.length];
      const applied = mediaPro.setBoost(next, false);
      syncControlLabels();
      showPipToast(applied === next ? `Boost Audio: ${applied}%` : '🔒 Fitur Pro: Volume Booster');
    });

    pipWin.document.getElementById('dp-shot').addEventListener('click', async (e) => {
      e.stopPropagation();
      if (ENT) {
        const check = ENT.canUseFeature(adminConfig, 'screenshot');
        if (!check.allowed) {
          showPipToast(ENT.getLockedReasonText(check, 'Screenshot 1-Klik'));
          return;
        }
      }
      const liveVid = getLivePiPVideo();
      if (!liveVid || !liveVid.videoWidth || !liveVid.videoHeight) {
        showPipToast('Video belum siap');
        return;
      }
      const canvas = pipWin.document.createElement('canvas');
      canvas.width = liveVid.videoWidth;
      canvas.height = liveVid.videoHeight;
      const ctx = canvas.getContext('2d');
      try {
        ctx.drawImage(liveVid, 0, 0, canvas.width, canvas.height);
      } catch {
        showPipToast('Tidak dapat capture frame');
        return;
      }
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      if (!blob) return;

      let copied = false;
      if (!e.shiftKey && pipWin.navigator.clipboard && typeof pipWin.ClipboardItem === 'function') {
        try {
          await pipWin.navigator.clipboard.write([new pipWin.ClipboardItem({ 'image/png': blob })]);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied || e.shiftKey) {
        const url = URL.createObjectURL(blob);
        const a = pipWin.document.createElement('a');
        a.href = url;
        a.download = `yt_pip_${Math.floor(liveVid.currentTime || 0)}s.png`;
        pipWin.document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      showPipToast(copied && !e.shiftKey ? 'Screenshot tersalin!' : 'Screenshot diunduh!');
    });

    placeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      menu.classList.toggle('open', menuOpen);
      placeBtn.classList.toggle('active', menuOpen);
      if (menuOpen) {
        clearTimeout(barHideTimer);
        pipWin.document.body.classList.remove('bar-hidden');
      } else {
        revealBar(1000);
      }
    });

    menu.querySelectorAll('[data-pip-size]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sz = btn.dataset.pipSize;
        const preset = PIP_SIZE_PRESETS[sz];
        if (!preset) return;
        pipSettings.pipSize = sz;
        try {
          chrome.storage.sync.set({ pipSize: sz });
          const chromeW = Math.max(0, (pipWin.outerWidth || preset.width) - (pipWin.innerWidth || preset.width));
          const chromeH = Math.max(0, (pipWin.outerHeight || preset.height) - (pipWin.innerHeight || preset.height));
          pipWin.resizeTo(preset.width + chromeW, preset.height + chromeH);
        } catch {
          // Ignore
        }
        setTimeout(syncPlayerResize, 120);
        showPipToast(`Ukuran PiP: ${sz.toUpperCase()}`);
      });
    });

    menu.querySelectorAll('[data-pip-pos]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const pos = btn.dataset.pipPos;
        pipSettings.pipPosition = pos;
        try {
          chrome.storage.sync.set({ pipPosition: pos });
        } catch {
          // Ignore
        }

        // Open positioned Mini Pop-out window at the chosen screen corner (since Chrome blocks moving Document PiP)
        const liveVid = getLivePiPVideo();
        const curSec = Math.floor(
          (typeof moviePlayer.getCurrentTime === 'function'
            ? moviePlayer.getCurrentTime()
            : liveVid && liveVid.currentTime) || 0
        );
        const videoId =
          options.videoId ||
          (typeof moviePlayer.getVideoData === 'function' && moviePlayer.getVideoData()?.video_id) ||
          extractPageVideoId();

        if (videoId) {
          if (liveVid && !liveVid.paused) liveVid.pause();
          chrome.runtime.sendMessage({
            type: 'OPEN_POPOUT_WINDOW',
            videoId,
            currentTime: curSec,
            title,
            position: pos,
            size: pipSettings.pipSize,
            screen: getScreenMetrics()
          }).catch(() => {});
          pipWin.close();
        } else {
          showPipToast('Seret bilah atas PiP untuk memindahkan posisi');
        }
      });
    });

    // Keyboard shortcuts while Document PiP has focus
    pipWin.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekVideoBy(-5);
        showPipToast('-5 detik');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekVideoBy(5);
        showPipToast('+5 detik');
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const liveVid = getLivePiPVideo();
        if (liveVid) {
          if (liveVid.paused) liveVid.play().catch(() => {});
          else liveVid.pause();
        }
      }
    });

    let returnRequested = false;
    pipWin.document.getElementById('dp-return').addEventListener('click', () => {
      returnRequested = true;
      pipWin.close();
    });

    // Show bar briefly on open, then fade into True Frameless PiP
    revealBar(2000);

    let cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(barHideTimer);
      clearTimeout(toastTimer);
      activeDocPiP = null;
      if (mediaPro && typeof mediaPro.setExternalVideo === 'function') {
        mediaPro.setExternalVideo(null);
      }

      try {
        if (placeholder && placeholder.parentNode) {
          placeholder.remove();
        }
        if (originalParent && originalParent.isConnected) {
          if (originalNextSibling && originalNextSibling.parentNode === originalParent) {
            originalParent.insertBefore(moviePlayer, originalNextSibling);
          } else {
            originalParent.appendChild(moviePlayer);
          }
        }
        setTimeout(() => {
          try {
            sourceWin.dispatchEvent(new Event('resize'));
          } catch {
            // Ignore
          }
        }, 120);
      } catch {
        // Ignore restore errors if page navigated away
      }

      if (typeof options.onExit === 'function') {
        options.onExit({ returnRequested });
      }
    }

    pipWin.addEventListener('pagehide', cleanup, { once: true });
    activeDocPiP = { pipWin, cleanup };
    return true;
  }

  async function toggleStandardVideoPiP(video) {
    if (!video) return false;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return true;
      }
      if (video.readyState === 0) return false;
      if (typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  async function toggleBestPiP(options = {}) {
    const docPipAllowed = ENT ? ENT.canUseFeature(adminConfig, 'documentPiP').allowed : true;
    if (isTopFrame && pipSettings.preferDocumentPiP && docPipAllowed && 'documentPictureInPicture' in window) {
      const ok = await openDocumentPiP(options);
      if (ok) return true;
    }
    const video = options.video || getActiveVideoElement(options.sourceDocument || document);
    return toggleStandardVideoPiP(video);
  }

  function isInAnyPiP() {
    return Boolean(
      document.pictureInPictureElement ||
      (isTopFrame && window.documentPictureInPicture && window.documentPictureInPicture.window)
    );
  }

  // 1. Register Chrome Automatic PiP on tab switch (Media Session API)
  function registerAutoPiPHandler() {
    if (!('mediaSession' in navigator)) return;
    try {
      if (pipSettings.autoPipOnTabSwitch) {
        navigator.mediaSession.setActionHandler('enterpictureinpicture', async () => {
          if (isInAnyPiP()) return;
          const video = getActiveVideoElement();
          if (video && !video.paused) {
            await toggleBestPiP({ video });
          }
        });
      } else {
        navigator.mediaSession.setActionHandler('enterpictureinpicture', null);
      }
    } catch {
      // enterpictureinpicture not supported in older Chrome versions
    }
  }

  // 2. Direct user-gesture shortcut: Alt + P toggles Frameless Document PiP / Video PiP
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.key.toLowerCase() === 'p') {
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || document.activeElement?.isContentEditable) {
        return;
      }

      if (isTopFrame && window.__ytFloatPopup && window.__ytFloatPopup.isOpen()) {
        e.preventDefault();
        window.__ytFloatPopup.requestPiP();
        return;
      }

      const video = getActiveVideoElement();
      if (video) {
        e.preventDefault();
        toggleBestPiP({ video });
      }
    }
  });

  // 3. Inject 1-click PiP button into YouTube player controls
  function injectPlayerPiPButton() {
    const controls = document.querySelector('.ytp-right-controls');
    if (!controls || controls.querySelector('.ytf-player-pip-btn')) return;

    const btn = document.createElement('button');
    btn.className = 'ytp-button ytf-player-pip-btn';
    btn.title = 'Document PiP Frameless Always-on-Top (Alt+P)';
    btn.setAttribute('aria-label', 'Mini Video Picture-in-Picture');
    btn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;';
    btn.innerHTML = `
      <svg height="22" width="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"/>
      </svg>
    `;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const video = getActiveVideoElement();
      toggleBestPiP({ video });
    });

    controls.insertBefore(btn, controls.firstChild);
  }

  // 4. Report playback state from top frame (watch/shorts page) to background service worker
  let lastReportedKey = '';

  function reportTopPagePlayback(force = false) {
    if (!isTopFrame) return;
    if (window.__ytFloatPopup && window.__ytFloatPopup.isOpen()) return;

    const videoId = extractPageVideoId();
    const video = getActiveVideoElement();

    if (!videoId || !video) {
      if (lastReportedKey !== 'idle') {
        lastReportedKey = 'idle';
        try {
          chrome.runtime.sendMessage({
            type: 'PLAYBACK_STATE',
            state: { videoId: null, playing: false, source: 'page', inPiP: false }
          }).catch(() => {});
        } catch {
          // Ignore
        }
      }
      return;
    }

    const playing = !video.paused && !video.ended;
    const currentTime = Math.floor(video.currentTime || 0);
    const inPiP = isInAnyPiP();
    const stateKey = `${videoId}:${playing}:${inPiP}:${Math.floor(currentTime / 2)}`;

    if (!force && stateKey === lastReportedKey) return;
    lastReportedKey = stateKey;

    try {
      chrome.runtime.sendMessage({
        type: 'PLAYBACK_STATE',
        state: {
          videoId,
          title: extractPageTitle(),
          currentTime,
          playing,
          source: 'page',
          inPiP
        }
      }).catch(() => {});
    } catch {
      // Ignore
    }
  }

  // 5. Listen to background messages (top frame)
  if (isTopFrame) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return false;

      if (msg.type === 'GET_ACTIVE_VIDEO_AND_PAUSE') {
        const inPiP = isInAnyPiP();

        if (window.__ytFloatPopup && window.__ytFloatPopup.isOpen()) {
          const popupState = window.__ytFloatPopup.getState();
          if (!inPiP) window.__ytFloatPopup.pause();
          sendResponse({
            ok: Boolean(popupState && popupState.videoId),
            ...popupState,
            inPiP
          });
          return true;
        }

        const videoId = extractPageVideoId();
        const video = getActiveVideoElement();
        if (videoId && video) {
          const playing = !video.paused && !video.ended;
          const currentTime = Math.floor(video.currentTime || 0);
          if (playing && !inPiP) {
            video.pause();
          }
          sendResponse({
            ok: true,
            videoId,
            title: extractPageTitle(),
            currentTime,
            playing,
            inPiP,
            source: 'page'
          });
          return true;
        }

        sendResponse({ ok: false });
        return true;
      }

      if (msg.type === 'RESUME_VIDEO_AT') {
        const targetId = msg.videoId;
        const targetTime = Math.max(0, Number(msg.currentTime) || 0);
        const targetTitle = msg.title || 'YouTube Video';

        // 1. If Transparent Popup is already open on the same video, seek & resume immediately (no reload)
        if (window.__ytFloatPopup && window.__ytFloatPopup.isOpen()) {
          const st = window.__ytFloatPopup.getState();
          if (st && st.videoId === targetId && typeof window.__ytFloatPopup.resumeAt === 'function') {
            window.__ytFloatPopup.resumeAt(targetTime);
            sendResponse({ ok: true, mode: 'popup-resume' });
            return true;
          }
        }

        // 2. If current tab is the matching /watch page, seek & resume natively
        const pageId = extractPageVideoId();
        if (pageId && pageId === targetId) {
          const player = document.getElementById('movie_player');
          const video = getActiveVideoElement();
          if (targetTime > 0) {
            if (player && typeof player.seekTo === 'function') {
              try {
                player.seekTo(targetTime, true);
              } catch {
                if (video) video.currentTime = targetTime;
              }
            } else if (video) {
              video.currentTime = targetTime;
            }
          }
          if (video) {
            video.play().catch(() => {});
          }
          sendResponse({ ok: true, mode: 'page-resume' });
          return true;
        }

        // 3. Otherwise (e.g. YouTube Home/Search where popup was closed when moving to Pop-out),
        // reopen seamlessly in the Transparent Popup at the exact timestamp!
        if (targetId && window.__ytFloatPopup && typeof window.__ytFloatPopup.open === 'function') {
          window.__ytFloatPopup.open({
            videoId: targetId,
            title: targetTitle,
            startTime: targetTime,
            isShort: false
          });
          sendResponse({ ok: true, mode: 'popup-reopen' });
          return true;
        }

        sendResponse({ ok: false });
        return true;
      }

      return false;
    });
  }

  // Expose Document PiP engine to popup-player.js in top frame
  window.__ytFloatPiP = {
    openDocumentPiP,
    toggleBestPiP,
    isInAnyPiP,
    closeDocumentPiP: () => {
      if (activeDocPiP && activeDocPiP.pipWin && !activeDocPiP.pipWin.closed) {
        activeDocPiP.pipWin.close();
      }
    }
  };

  function init() {
    registerAutoPiPHandler();
    injectPlayerPiPButton();

    const observer = new MutationObserver(() => {
      injectPlayerPiPButton();
      registerAutoPiPHandler();
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    if (isTopFrame) {
      setInterval(() => reportTopPagePlayback(false), 1200);
      document.addEventListener('yt-navigate-finish', () => {
        setTimeout(() => reportTopPagePlayback(true), 400);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
