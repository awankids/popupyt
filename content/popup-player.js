(function () {
  'use strict';

  if (window.__ytFloatPopup) return;

  const ENT = window.__ytFloatEntitlements;
  const MOT = window.__ytFloatMotion;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;

  function checkFeature(featureKey) {
    if (!ENT) return { allowed: true };
    return ENT.canUseFeature(adminConfig, featureKey);
  }

  function showLockedToast(featureKey, label) {
    const res = checkFeature(featureKey);
    if (res.allowed) return false;
    showToast(ENT ? ENT.getLockedReasonText(res, label) : `🔒 Fitur Pro: ${label}`);
    return true;
  }

  const DEFAULT_SETTINGS = {
    backdropBlur: 40, // 0 - 100% blur & dim on backdrop
    transparentBackdrop: true,
    autoHideHeader: true,
    rememberBounds: true,
    defaultSpeed: 1.0,
    defaultBoost: 100,
    spatialMode: 'off',
    spatialDepth: 70,
    screenshotAutoDownload: false,
    motionEnabled: true,
    motionPreset: 'spring'
  };

  function motionOpts(kind = 'enter') {
    return {
      enabled: Boolean(settings.motionEnabled),
      preset: settings.motionPreset || 'spring',
      kind
    };
  }

  function animateNode(el, keyframes, kind = 'enter') {
    if (!el) return Promise.resolve();
    if (MOT) {
      return MOT.animateEl(el, keyframes, motionOpts(kind));
    }
    return Promise.resolve();
  }

  let settings = { ...DEFAULT_SETTINGS };
  let savedBounds = { normal: null, short: null };
  let popupSpeed = 1.0;
  let popupBoost = 100;
  let popupSpatialMode = 'off';
  let popupSpatialDepth = 70;

  let hostEl = null;
  let shadowRoot = null;
  let backdropEl = null;
  let windowEl = null;
  let headerEl = null;
  let hoverZoneEl = null;
  let titleEl = null;
  let iframeEl = null;
  let opacityInput = null;
  let opacityValueEl = null;
  let backdropBtn = null;
  let layoutBtn = null;
  let layoutMenuEl = null;
  let mediaBtn = null;
  let mediaMenuEl = null;
  let boostSliderEl = null;
  let boostValEl = null;
  let spatialDepthSliderEl = null;
  let spatialDepthValEl = null;
  let speedDisplayEl = null;
  let autoHideToggleBtn = null;
  let errorBannerEl = null;
  let toastEl = null;

  let currentVideo = null; // { videoId, isShort, title, url }
  let isOpen = false;
  let lastNonZeroBlur = 45;
  let userMovedOrResized = false;
  let isDraggingOrResizing = false;
  let isPointerOverHeader = false;
  let isLayoutMenuOpen = false;
  let isMediaMenuOpen = false;
  let isHeaderHidden = false;
  let popupSessionId = 0;
  let monitorInterval = null;
  let toastTimer = null;
  let hideHeaderTimer = null;
  let saveBoundsTimer = null;
  let iframeSensorBoundDoc = null;

  function loadStoredState() {
    try {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
        settings = { ...DEFAULT_SETTINGS, ...res };
        const blurPct = Math.min(100, Math.max(0, Number(settings.backdropBlur) || 0));
        settings.backdropBlur = blurPct;
        if (blurPct > 0) lastNonZeroBlur = blurPct;
        popupSpeed = Math.min(4, Math.max(0.25, Number(settings.defaultSpeed) || 1.0));
        popupBoost = Math.min(300, Math.max(100, Number(settings.defaultBoost) || 100));
        popupSpatialMode = String(settings.spatialMode || 'off');
        popupSpatialDepth = Math.min(100, Math.max(0, Math.round(Number(settings.spatialDepth) || 70)));
        applyVisualSettings();
        syncHeaderAutoHideState();
        updateMediaControlsUI();
      });

      chrome.storage.local.get({ savedPopupBounds: { normal: null, short: null } }, (res) => {
        if (res && res.savedPopupBounds && typeof res.savedPopupBounds === 'object') {
          savedBounds = {
            normal: res.savedPopupBounds.normal || null,
            short: res.savedPopupBounds.short || null
          };
        }
      });

      if (ENT) {
        ENT.loadAdminConfig((cfg) => {
          adminConfig = cfg;
          syncHeaderAutoHideState();
          enforcePopupEntitlements();
        });
      }

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync') {
          if (changes.backdropBlur) {
            const blurPct = Math.min(100, Math.max(0, Number(changes.backdropBlur.newValue) || 0));
            settings.backdropBlur = blurPct;
            if (blurPct > 0) lastNonZeroBlur = blurPct;
          }
          if (changes.transparentBackdrop) {
            settings.transparentBackdrop = Boolean(changes.transparentBackdrop.newValue);
          }
          if (changes.autoHideHeader) {
            settings.autoHideHeader = Boolean(changes.autoHideHeader.newValue);
            syncHeaderAutoHideState();
          }
          if (changes.rememberBounds) {
            settings.rememberBounds = Boolean(changes.rememberBounds.newValue);
          }
          if (changes.defaultSpeed) {
            settings.defaultSpeed = Number(changes.defaultSpeed.newValue) || 1.0;
          }
          if (changes.defaultBoost) {
            settings.defaultBoost = Number(changes.defaultBoost.newValue) || 100;
          }
          if (changes.spatialMode) {
            settings.spatialMode = String(changes.spatialMode.newValue || 'off');
            setPopupSpatialMode(settings.spatialMode, true);
          }
          if (changes.spatialDepth) {
            settings.spatialDepth = Math.min(100, Math.max(0, Math.round(Number(changes.spatialDepth.newValue) || 70)));
            setPopupSpatialDepth(settings.spatialDepth, true);
          }
          if (changes.screenshotAutoDownload) {
            settings.screenshotAutoDownload = Boolean(changes.screenshotAutoDownload.newValue);
          }
          if (changes.motionEnabled) {
            settings.motionEnabled = Boolean(changes.motionEnabled.newValue);
          }
          if (changes.motionPreset) {
            settings.motionPreset = String(changes.motionPreset.newValue || 'spring');
          }
          applyVisualSettings();
        } else if (area === 'local') {
          if (changes.savedPopupBounds) {
            const val = changes.savedPopupBounds.newValue || {};
            savedBounds = {
              normal: val.normal || null,
              short: val.short || null
            };
          }
          if (ENT && changes[ENT.STORAGE_KEY]) {
            adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
            syncHeaderAutoHideState();
            enforcePopupEntitlements();
          }
        }
      });
    } catch {
      // Ignore storage errors
    }
  }

  loadStoredState();

  const POPUP_STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      font-optical-sizing: auto;
    }

    * {
      box-sizing: border-box;
    }

    .ytf-backdrop {
      position: fixed;
      inset: 0;
      background: transparent;
      pointer-events: none;
      transition: background 0.22s ease, backdrop-filter 0.22s ease;
    }

    .ytf-window {
      position: fixed;
      display: block;
      pointer-events: auto;
      border-radius: 16px;
      overflow: hidden;
      background: #000;
      border: none;
      box-shadow: 0 28px 80px rgba(0, 0, 0, 0.56), 0 8px 24px rgba(0, 0, 0, 0.32);
      min-width: 320px;
      min-height: 180px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 24px);
      opacity: 0;
    }

    /* Invisible slim hover trigger at the top edge when header is hidden */
    .ytf-hover-zone {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 20px;
      z-index: 22;
      pointer-events: auto;
      background: transparent;
    }

    /* Apple Vibrancy Floating Overlay Header (scroll-edge gradient, zero hard divider) */
    .ytf-header {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 44px;
      padding: 0 10px 0 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      background: linear-gradient(
        180deg,
        rgba(20, 20, 24, 0.84) 0%,
        rgba(20, 20, 24, 0.56) 68%,
        rgba(20, 20, 24, 0) 100%
      );
      backdrop-filter: blur(22px) saturate(180%);
      -webkit-backdrop-filter: blur(22px) saturate(180%);
      border: none;
      color: rgba(255, 255, 255, 0.96);
      cursor: grab;
      user-select: none;
      z-index: 25;
      opacity: 1;
    }

    .ytf-header:active {
      cursor: grabbing;
    }

    .ytf-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 7px;
      background: linear-gradient(145deg, #ff453a, #ff6961);
      color: #fff;
      flex-shrink: 0;
      box-shadow: 0 2px 8px rgba(255, 69, 58, 0.35);
    }

    .ytf-title {
      flex: 1;
      min-width: 0;
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: -0.012em;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: rgba(255, 255, 255, 0.96);
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.45);
    }

    .ytf-opacity-wrap {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      padding: 0 9px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.12);
      border: none;
    }

    .ytf-opacity-slider {
      width: 54px;
      height: 3px;
      accent-color: #0a84ff;
      cursor: pointer;
      margin: 0;
    }

    .ytf-opacity-val {
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.01em;
      color: rgba(255, 255, 255, 0.88);
      min-width: 28px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    .ytf-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }

    /* Instant pointer-down response (Apple §1 Response) */
    .ytf-btn {
      appearance: none;
      border: none;
      background: rgba(255, 255, 255, 0.13);
      color: rgba(255, 255, 255, 0.95);
      height: 26px;
      padding: 0 9px;
      border-radius: 8px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: -0.005em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      transition: background 120ms ease-out, transform 90ms ease-out;
    }

    .ytf-btn svg {
      width: 14px;
      height: 14px;
      display: block;
      flex-shrink: 0;
    }

    .ytf-btn:hover {
      background: rgba(255, 255, 255, 0.24);
    }

    .ytf-btn:active {
      transform: scale(0.94);
    }

    .ytf-btn.active {
      background: rgba(10, 132, 255, 0.82);
      color: #fff;
    }

    .ytf-btn.icon-only {
      width: 26px;
      padding: 0;
    }

    .ytf-btn.close:hover {
      background: rgba(255, 69, 58, 0.9);
      color: #fff;
    }

    /* Apple Material Popovers — anchored transform-origin, vibrant dark glass */
    .ytf-layout-menu,
    .ytf-media-menu {
      position: absolute;
      top: 48px;
      padding: 12px;
      border-radius: 14px;
      background: rgba(28, 28, 32, 0.84);
      backdrop-filter: blur(28px) saturate(190%);
      -webkit-backdrop-filter: blur(28px) saturate(190%);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.56), inset 0 0.5px 0 rgba(255, 255, 255, 0.22);
      border: none;
      color: rgba(255, 255, 255, 0.96);
      z-index: 30;
      display: none;
      flex-direction: column;
      gap: 10px;
      user-select: none;
      transform-origin: top right;
    }

    .ytf-layout-menu {
      right: 10px;
      width: 222px;
    }

    .ytf-media-menu {
      right: 54px;
      width: 256px;
    }

    .ytf-layout-menu.open,
    .ytf-media-menu.open {
      display: flex;
    }

    .ytf-menu-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.055em;
      color: rgba(235, 235, 245, 0.58);
    }

    .ytf-menu-row {
      display: flex;
      gap: 5px;
    }

    .ytf-chip {
      flex: 1;
      appearance: none;
      border: none;
      background: rgba(255, 255, 255, 0.1);
      color: rgba(255, 255, 255, 0.94);
      height: 28px;
      border-radius: 8px;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: -0.005em;
      cursor: pointer;
      transition: background 120ms ease-out, transform 90ms ease-out;
    }

    .ytf-chip:hover {
      background: rgba(255, 255, 255, 0.2);
    }

    .ytf-chip:active {
      transform: scale(0.95);
    }

    .ytf-menu-action {
      appearance: none;
      border: none;
      background: rgba(255, 255, 255, 0.08);
      color: rgba(255, 255, 255, 0.94);
      padding: 8px 10px;
      border-radius: 9px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      transition: background 120ms ease-out, transform 90ms ease-out;
    }

    .ytf-menu-action:hover {
      background: rgba(255, 255, 255, 0.16);
    }

    .ytf-menu-action:active {
      transform: scale(0.98);
    }

    .ytf-pill-status {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.02em;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      color: rgba(255, 255, 255, 0.85);
    }

    .ytf-pill-status.on {
      background: #30d158;
      color: #06210d;
    }

    .ytf-media-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .ytf-media-val {
      font-size: 11.5px;
      font-weight: 600;
      color: #64d2ff;
      font-variant-numeric: tabular-nums;
    }

    .ytf-speed-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px;
    }

    .ytf-spatial-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px;
    }

    .ytf-chip.selected {
      background: #0a84ff;
      color: #fff;
    }

    .ytf-chip.spatial-selected {
      background: linear-gradient(135deg, #0a84ff, #5e5ce6);
      color: #fff;
    }

    .ytf-boost-slider {
      width: 100%;
      accent-color: #0a84ff;
      cursor: pointer;
      margin: 2px 0;
    }

    .ytf-body {
      position: relative;
      width: 100%;
      height: 100%;
      background: #000;
      overflow: hidden;
    }

    .ytf-iframe {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: #000;
    }

    .ytf-iframe.dragging {
      pointer-events: none;
    }

    .ytf-error-banner {
      position: absolute;
      inset: 14px;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      text-align: center;
      padding: 20px;
      border-radius: 14px;
      background: rgba(24, 24, 28, 0.9);
      backdrop-filter: blur(22px) saturate(180%);
      color: rgba(255, 255, 255, 0.96);
      border: none;
      z-index: 15;
    }

    .ytf-error-banner.show {
      display: flex;
    }

    .ytf-error-banner p {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      color: rgba(235, 235, 245, 0.8);
      max-width: 340px;
    }

    .ytf-error-cta {
      appearance: none;
      border: 0;
      background: #0a84ff;
      color: #fff;
      font-size: 12.5px;
      font-weight: 600;
      padding: 8px 16px;
      border-radius: 999px;
      cursor: pointer;
      transition: background 120ms ease-out, transform 90ms ease-out;
    }

    .ytf-error-cta:hover {
      background: #409cff;
    }

    .ytf-error-cta:active {
      transform: scale(0.96);
    }

    .ytf-toast {
      position: absolute;
      left: 50%;
      bottom: 16px;
      transform: translateX(-50%);
      background: rgba(28, 28, 32, 0.86);
      backdrop-filter: blur(20px) saturate(180%);
      -webkit-backdrop-filter: blur(20px) saturate(180%);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 0.5px 0 rgba(255, 255, 255, 0.18);
      color: rgba(255, 255, 255, 0.96);
      padding: 7px 14px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: -0.005em;
      border: none;
      opacity: 0;
      pointer-events: none;
      white-space: nowrap;
      z-index: 28;
    }

    .ytf-resize-handle {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 22px;
      height: 22px;
      cursor: nwse-resize;
      z-index: 26;
      opacity: 0;
      transition: opacity 150ms ease;
      background: linear-gradient(135deg, transparent 52%, rgba(255, 255, 255, 0.36) 52%, rgba(255, 255, 255, 0.1) 100%);
      border-bottom-right-radius: 16px;
    }

    .ytf-resize-handle:hover {
      opacity: 1;
      background: linear-gradient(135deg, transparent 48%, rgba(10, 132, 255, 0.88) 48%);
    }

    @media (prefers-reduced-transparency: reduce) {
      .ytf-header,
      .ytf-layout-menu,
      .ytf-media-menu,
      .ytf-toast,
      .ytf-error-banner {
        background: #1c1c1e !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
    }

    @media (prefers-contrast: more) {
      .ytf-layout-menu,
      .ytf-media-menu {
        background: #141416;
        box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.38), 0 18px 44px rgba(0, 0, 0, 0.65);
      }
    }
  `;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    animateNode(toastEl, { opacity: [0, 1], y: [10, 0], scale: [0.94, 1] }, 'popover');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) {
        animateNode(toastEl, { opacity: 0, y: 8, scale: 0.96 }, 'exit');
      }
    }, 2200);
  }

  function enforcePopupEntitlements() {
    if (!checkFeature('speed4x').allowed && popupSpeed > 2.0) {
      setPopupSpeed(2.0, true);
    }
    if (!checkFeature('volumeBooster').allowed && popupBoost > 100) {
      setPopupBoost(100, true);
    }
    if (!checkFeature('spatialAudio').allowed && popupSpatialMode !== 'off') {
      setPopupSpatialMode('off', true);
    }
    updateMediaControlsUI();
  }

  // --- Auto-Hide Header (True Frameless) Controller ---
  function isAutoHideEffective() {
    return Boolean(settings.autoHideHeader) && checkFeature('autoHideHeader').allowed;
  }

  function setHeaderHiddenVisual(hidden) {
    if (!headerEl) return;
    if (isHeaderHidden === hidden) return;
    isHeaderHidden = hidden;
    if (hidden) {
      headerEl.style.pointerEvents = 'none';
      animateNode(headerEl, { opacity: 0, y: -40 }, 'header');
    } else {
      headerEl.style.pointerEvents = 'auto';
      animateNode(headerEl, { opacity: 1, y: 0 }, 'header');
    }
  }

  function revealHeader(autoHideAfterMs = 1500) {
    if (!windowEl || !headerEl) return;
    setHeaderHiddenVisual(false);
    clearTimeout(hideHeaderTimer);

    if (!isAutoHideEffective()) return;
    if (isDraggingOrResizing || isPointerOverHeader || isLayoutMenuOpen || isMediaMenuOpen) return;

    hideHeaderTimer = setTimeout(() => {
      if (
        isOpen &&
        isAutoHideEffective() &&
        !isDraggingOrResizing &&
        !isPointerOverHeader &&
        !isLayoutMenuOpen &&
        !isMediaMenuOpen
      ) {
        setHeaderHiddenVisual(true);
      }
    }, autoHideAfterMs);
  }

  function syncHeaderAutoHideState() {
    if (!windowEl) return;
    const effective = isAutoHideEffective();
    const allowed = checkFeature('autoHideHeader').allowed;
    if (autoHideToggleBtn) {
      const badge = autoHideToggleBtn.querySelector('.ytf-pill-status');
      if (badge) {
        badge.textContent = !allowed ? 'PRO' : settings.autoHideHeader ? 'ON' : 'OFF';
        badge.classList.toggle('on', effective);
      }
    }
    if (!effective) {
      clearTimeout(hideHeaderTimer);
      setHeaderHiddenVisual(false);
    } else if (isOpen) {
      revealHeader(1600);
    }
  }

  function closeLayoutMenu() {
    if (!isLayoutMenuOpen) return;
    isLayoutMenuOpen = false;
    if (layoutBtn) layoutBtn.classList.remove('active');
    if (layoutMenuEl) {
      animateNode(layoutMenuEl, { opacity: 0, scale: 0.94, y: -6 }, 'exit').then(() => {
        if (!isLayoutMenuOpen && layoutMenuEl) {
          layoutMenuEl.classList.remove('open');
        }
      });
    }
    if (isAutoHideEffective() && !isPointerOverHeader && !isMediaMenuOpen) {
      revealHeader(1100);
    }
  }

  function closeMediaMenu() {
    if (!isMediaMenuOpen) return;
    isMediaMenuOpen = false;
    if (mediaBtn) mediaBtn.classList.toggle('active', popupSpeed !== 1 || popupBoost > 100);
    if (mediaMenuEl) {
      animateNode(mediaMenuEl, { opacity: 0, scale: 0.94, y: -6 }, 'exit').then(() => {
        if (!isMediaMenuOpen && mediaMenuEl) {
          mediaMenuEl.classList.remove('open');
        }
      });
    }
    if (isAutoHideEffective() && !isPointerOverHeader && !isLayoutMenuOpen) {
      revealHeader(1100);
    }
  }

  function closeAllMenus() {
    closeLayoutMenu();
    closeMediaMenu();
  }

  function toggleLayoutMenu(e) {
    if (e) e.stopPropagation();
    if (isMediaMenuOpen) closeMediaMenu();
    if (isLayoutMenuOpen) {
      closeLayoutMenu();
      return;
    }
    isLayoutMenuOpen = true;
    if (layoutMenuEl) {
      layoutMenuEl.classList.add('open');
      animateNode(layoutMenuEl, { opacity: [0, 1], scale: [0.92, 1], y: [-8, 0] }, 'popover');
    }
    if (layoutBtn) layoutBtn.classList.add('active');
    clearTimeout(hideHeaderTimer);
    setHeaderHiddenVisual(false);
  }

  function toggleMediaMenu(e) {
    if (e) e.stopPropagation();
    if (isLayoutMenuOpen) closeLayoutMenu();
    if (isMediaMenuOpen) {
      closeMediaMenu();
      return;
    }
    isMediaMenuOpen = true;
    if (mediaMenuEl) {
      mediaMenuEl.classList.add('open');
      animateNode(mediaMenuEl, { opacity: [0, 1], scale: [0.92, 1], y: [-8, 0] }, 'popover');
    }
    if (mediaBtn) mediaBtn.classList.add('active');
    clearTimeout(hideHeaderTimer);
    setHeaderHiddenVisual(false);
    updateMediaControlsUI();
  }

  // --- Media Pro Bridge (Speed up to 4x, Volume Booster 300%, 1-Click Screenshot) ---
  function getIframeMediaPro() {
    try {
      if (iframeEl && iframeEl.contentWindow && iframeEl.contentWindow.__ytFloatMediaPro) {
        return iframeEl.contentWindow.__ytFloatMediaPro;
      }
    } catch {
      return null;
    }
    return null;
  }

  function formatSpeedLabel(rate) {
    return `${Number(rate.toFixed(2))}×`;
  }

  function updateMediaControlsUI() {
    if (mediaBtn) {
      const parts = [formatSpeedLabel(popupSpeed)];
      if (popupSpatialMode !== 'off') parts.push('🎧');
      if (popupBoost > 100) parts.push(`🔊${popupBoost}%`);
      mediaBtn.textContent = parts.join(' ');
      mediaBtn.classList.toggle(
        'active',
        isMediaMenuOpen || popupSpeed !== 1 || popupBoost > 100 || popupSpatialMode !== 'off'
      );
    }
    if (speedDisplayEl) {
      speedDisplayEl.textContent = formatSpeedLabel(popupSpeed);
    }
    if (boostSliderEl) {
      boostSliderEl.value = String(popupBoost);
    }
    if (boostValEl) {
      boostValEl.textContent = `${popupBoost}%`;
    }
    if (spatialDepthSliderEl) {
      spatialDepthSliderEl.value = String(popupSpatialDepth);
    }
    if (spatialDepthValEl) {
      spatialDepthValEl.textContent = popupSpatialMode === 'off' ? 'Off' : `${popupSpatialDepth}%`;
    }
    if (mediaMenuEl) {
      mediaMenuEl.querySelectorAll('[data-speed]').forEach((btn) => {
        const val = Number(btn.dataset.speed);
        btn.classList.toggle('selected', Math.abs(val - popupSpeed) < 0.02);
      });
      mediaMenuEl.querySelectorAll('[data-boost]').forEach((btn) => {
        const val = Number(btn.dataset.boost);
        btn.classList.toggle('selected', Math.abs(val - popupBoost) < 5);
      });
      mediaMenuEl.querySelectorAll('[data-spatial]').forEach((btn) => {
        btn.classList.toggle('spatial-selected', btn.dataset.spatial === popupSpatialMode);
      });
    }
  }

  const SPATIAL_LABELS = {
    off: 'Off',
    cinema: 'Cinema (Dolby)',
    music: 'Music Concert',
    voice: 'Voice / Podcast',
    gaming: 'Gaming 3D',
    '8d': '8D Orbit 360°'
  };

  function setPopupSpatialMode(mode, silent = false) {
    let target = Object.prototype.hasOwnProperty.call(SPATIAL_LABELS, mode) ? mode : 'off';
    let locked = false;
    if (target !== 'off' && !checkFeature('spatialAudio').allowed) {
      target = 'off';
      locked = true;
      if (!silent) showLockedToast('spatialAudio', 'Spatial Audio 3D');
    }
    popupSpatialMode = target;
    const mp = getIframeMediaPro();
    if (mp && typeof mp.setSpatialMode === 'function') {
      mp.setSpatialMode(popupSpatialMode, false);
    }
    updateMediaControlsUI();
    if (!silent && !locked) {
      showToast(`Spatial Audio: ${SPATIAL_LABELS[popupSpatialMode]}`);
    }
  }

  function setPopupSpatialDepth(pct, silent = false) {
    popupSpatialDepth = Math.min(100, Math.max(0, Math.round(Number(pct) || 0)));
    const mp = getIframeMediaPro();
    if (mp && typeof mp.setSpatialDepth === 'function') {
      mp.setSpatialDepth(popupSpatialDepth, false);
    }
    updateMediaControlsUI();
    if (!silent && popupSpatialMode !== 'off') {
      showToast(`Spatial Depth: ${popupSpatialDepth}%`);
    }
  }

  function setPopupSpeed(nextRate, silent = false) {
    let target = Math.round(Math.min(4.0, Math.max(0.25, Number(nextRate) || 1.0)) * 100) / 100;
    let locked = false;
    if (target > 2.0 && !checkFeature('speed4x').allowed) {
      target = 2.0;
      locked = true;
      if (!silent) showLockedToast('speed4x', 'Speed hingga 4×');
    }
    popupSpeed = target;
    const mp = getIframeMediaPro();
    if (mp) {
      mp.setSpeed(popupSpeed, false);
    } else {
      const video = getIframeVideo();
      if (video) {
        try {
          video.playbackRate = popupSpeed;
        } catch {
          // Ignore
        }
      }
    }
    updateMediaControlsUI();
    if (!silent && !locked) {
      showToast(`Kecepatan: ${formatSpeedLabel(popupSpeed)}`);
    }
  }

  function setPopupBoost(nextPct, silent = false) {
    let target = Math.round(Math.min(300, Math.max(100, Number(nextPct) || 100)));
    let locked = false;
    if (target > 100 && !checkFeature('volumeBooster').allowed) {
      target = 100;
      locked = true;
      if (!silent) showLockedToast('volumeBooster', 'Volume Booster 300%');
    }
    popupBoost = target;
    const mp = getIframeMediaPro();
    if (mp) {
      mp.setBoost(popupBoost, false);
    }
    updateMediaControlsUI();
    if (!silent && !locked) {
      showToast(`Boost Audio: ${popupBoost}%`);
    }
  }

  async function takePopupScreenshot(forceDownload = false) {
    if (showLockedToast('screenshot', 'Screenshot 1-Klik')) return;
    const video = getIframeVideo();
    if (!video || !video.videoWidth || !video.videoHeight) {
      showToast('Tunggu video tampil dulu sebelum screenshot');
      return;
    }

    // Run capture in top document context so clipboard write uses our active user gesture
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showToast('Gagal membuat screenshot');
      return;
    }

    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    } catch {
      showToast('Frame video tidak dapat di-capture');
      return;
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      showToast('Gagal membuat gambar PNG');
      return;
    }

    const sec = Math.max(0, Math.floor(video.currentTime || 0));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const cleanTitle = (currentVideo?.title || 'youtube')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60);
    const filename = `${cleanTitle}_${mm}m${ss}s.png`;
    const resolution = `${canvas.width}×${canvas.height}`;
    const shouldDownload = Boolean(forceDownload || settings.screenshotAutoDownload);

    let copied = false;
    if (!forceDownload && navigator.clipboard && typeof window.ClipboardItem === 'function') {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (shouldDownload || !copied) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    if (copied && shouldDownload) {
      showToast(`Screenshot ${resolution} tersalin & diunduh!`);
    } else if (copied) {
      showToast(`Screenshot ${resolution} tersalin! (Shift+Klik = unduh)`);
    } else {
      showToast(`Screenshot ${resolution} diunduh (PNG)`);
    }
  }

  function applyVisualSettings() {
    if (!windowEl || !backdropEl) return;
    const blurPct = Math.min(100, Math.max(0, Math.round(Number(settings.backdropBlur) || 0)));

    // Keep popup video 100% crisp & opaque while open
    if (isOpen) {
      windowEl.style.opacity = '1';
    }

    // Apply proportional blur (0px -> 24px) & dark glass tint (0 -> 0.72) ONLY to backdrop
    const blurPx = (blurPct / 100) * 24;
    const dimAlpha = (blurPct / 100) * 0.72;

    if (blurPct > 0) {
      const blurVal = `blur(${blurPx.toFixed(1)}px)`;
      backdropEl.style.backdropFilter = blurVal;
      backdropEl.style.webkitBackdropFilter = blurVal;
      backdropEl.style.background = `rgba(8, 10, 16, ${dimAlpha.toFixed(3)})`;
    } else {
      backdropEl.style.backdropFilter = 'none';
      backdropEl.style.webkitBackdropFilter = 'none';
      backdropEl.style.background = 'transparent';
    }

    // Always capture clicks on backdrop while popup is open so clicking outside closes popup
    // and NEVER clicks through to YouTube video cards underneath.
    backdropEl.style.pointerEvents = isOpen ? 'auto' : 'none';
    if (hostEl) {
      hostEl.style.pointerEvents = isOpen ? 'auto' : 'none';
    }

    if (opacityInput) {
      opacityInput.value = String(blurPct);
    }
    if (opacityValueEl) {
      opacityValueEl.textContent = `${blurPct}%`;
    }
    if (backdropBtn) {
      backdropBtn.classList.toggle('active', blurPct > 0);
      backdropBtn.title =
        blurPct > 0
          ? `Backdrop Blur ${blurPct}% (klik untuk matikan blur / 0%)`
          : 'Backdrop 0% Transparan (klik untuk aktifkan Blur)';
    }
    syncHeaderAutoHideState();
  }

  // --- Bounds Persistence & Safe Viewport Clamping ---
  function clampBounds(bounds) {
    const margin = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(320, Math.round(bounds.width)), Math.max(320, vw - margin * 2));
    const height = Math.min(Math.max(180, Math.round(bounds.height)), Math.max(180, vh - margin * 2));
    const maxLeft = Math.max(margin, vw - width - margin);
    const maxTop = Math.max(margin, vh - height - margin);
    const left = Math.min(maxLeft, Math.max(margin, Math.round(bounds.left)));
    const top = Math.min(maxTop, Math.max(margin, Math.round(bounds.top)));
    return { left, top, width, height };
  }

  function applyBounds(bounds, animate = false) {
    if (!windowEl) return;
    const safe = clampBounds(bounds);
    if (animate && isOpen && MOT && MOT.isMotionActive(motionOpts('snap'))) {
      animateNode(
        windowEl,
        {
          left: `${safe.left}px`,
          top: `${safe.top}px`,
          width: `${safe.width}px`,
          height: `${safe.height}px`
        },
        'snap'
      );
    } else {
      if (MOT) MOT.stop(windowEl);
      windowEl.style.width = `${safe.width}px`;
      windowEl.style.height = `${safe.height}px`;
      windowEl.style.left = `${safe.left}px`;
      windowEl.style.top = `${safe.top}px`;
    }
    return safe;
  }

  function getDefaultBounds(isShort) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = isShort
      ? Math.min(360, vw - 32)
      : Math.min(760, Math.max(480, Math.round(vw * 0.56)));
    // Exact 16:9 for normal videos because header is frameless overlay!
    const height = isShort
      ? Math.min(640, vh - 40)
      : Math.min(Math.round((width * 9) / 16), vh - 40);
    const left = Math.max(12, Math.round((vw - width) / 2));
    const top = Math.max(12, Math.round((vh - height) / 2));
    return { left, top, width, height };
  }

  function persistCurrentBounds(immediate = false) {
    if (!settings.rememberBounds || !checkFeature('rememberBounds').allowed || !windowEl || !currentVideo) return;
    const rect = windowEl.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return;

    const bucket = currentVideo.isShort ? 'short' : 'normal';
    const nextBounds = {
      left: Math.round(rect.left),
      top: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    };
    savedBounds[bucket] = nextBounds;

    const commit = () => {
      try {
        chrome.storage.local.set({ savedPopupBounds: { ...savedBounds } });
      } catch {
        // Ignore
      }
    };

    clearTimeout(saveBoundsTimer);
    if (immediate) {
      commit();
    } else {
      saveBoundsTimer = setTimeout(commit, 220);
    }
  }

  function resetSavedBounds() {
    savedBounds = { normal: null, short: null };
    userMovedOrResized = false;
    try {
      chrome.storage.local.set({ savedPopupBounds: { normal: null, short: null } });
    } catch {
      // Ignore
    }
    if (currentVideo) {
      applyBounds(getDefaultBounds(currentVideo.isShort));
    }
    closeLayoutMenu();
    showToast('Posisi & ukuran popup direset');
  }

  function applySizePreset(sizeKey) {
    if (showLockedToast('rememberBounds', 'Preset Ukuran & Snap')) return;
    if (!windowEl || !currentVideo) return;
    const presets = currentVideo.isShort
      ? {
          s: { width: 280, height: 498 },
          m: { width: 360, height: 640 },
          l: { width: 430, height: 764 }
        }
      : {
          s: { width: 480, height: 270 },
          m: { width: 760, height: 428 },
          l: { width: 1024, height: 576 }
        };

    const chosen = presets[sizeKey];
    if (!chosen) return;

    const rect = windowEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    applyBounds(
      {
        width: chosen.width,
        height: chosen.height,
        left: centerX - chosen.width / 2,
        top: centerY - chosen.height / 2
      },
      true
    );
    userMovedOrResized = true;
    setTimeout(() => persistCurrentBounds(true), 280);
    showToast(`Ukuran: ${sizeKey.toUpperCase()}`);
  }

  function snapToPosition(pos) {
    if (showLockedToast('rememberBounds', 'Snap Posisi Popup')) return;
    if (!windowEl) return;
    const rect = windowEl.getBoundingClientRect();
    const margin = 16;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left;
    let top = rect.top;

    if (pos === 'tl') {
      left = margin;
      top = margin;
    } else if (pos === 'tr') {
      left = vw - rect.width - margin;
      top = margin;
    } else if (pos === 'bl') {
      left = margin;
      top = vh - rect.height - margin;
    } else if (pos === 'br') {
      left = vw - rect.width - margin;
      top = vh - rect.height - margin;
    } else if (pos === 'center') {
      left = (vw - rect.width) / 2;
      top = (vh - rect.height) / 2;
    }

    applyBounds({ left, top, width: rect.width, height: rect.height }, true);
    userMovedOrResized = true;
    setTimeout(() => persistCurrentBounds(true), 280);
  }

  // --- Video & Iframe Controls ---
  function getIframeVideo() {
    if (!iframeEl) return null;
    try {
      const doc = iframeEl.contentDocument;
      if (!doc) return null;
      return doc.querySelector('video');
    } catch {
      return null;
    }
  }

  function getCurrentTimeSeconds() {
    const video = getIframeVideo();
    if (video && Number.isFinite(video.currentTime)) {
      return Math.floor(video.currentTime);
    }
    return 0;
  }

  function resumePopupVideoAt(seconds) {
    if (!isOpen) return false;
    const video = getIframeVideo();
    let player = null;
    try {
      player = iframeEl && iframeEl.contentDocument ? iframeEl.contentDocument.getElementById('movie_player') : null;
    } catch {
      player = null;
    }
    const sec = Math.max(0, Number(seconds) || 0);
    if (sec > 0) {
      if (player && typeof player.seekTo === 'function') {
        try {
          player.seekTo(sec, true);
        } catch {
          if (video) video.currentTime = sec;
        }
      } else if (video) {
        try {
          video.currentTime = sec;
        } catch {
          // Ignore
        }
      }
    }
    if (video && video.paused) {
      video.play().catch(() => {});
    }
    if (hostEl) {
      hostEl.style.display = 'block';
      hostEl.style.pointerEvents = 'auto';
    }
    if (backdropEl) {
      backdropEl.style.pointerEvents = 'auto';
    }
    return true;
  }

  function pausePopupVideo() {
    const video = getIframeVideo();
    if (video && !video.paused) {
      video.pause();
      return true;
    }
    try {
      if (iframeEl && iframeEl.contentWindow) {
        iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
          '*'
        );
      }
    } catch {
      // Ignore
    }
    return false;
  }

  async function triggerPiPFromPopup() {
    const video = getIframeVideo();
    if (!video) {
      showToast('Tunggu video mulai diputar lalu klik PiP lagi');
      return false;
    }

    if (video.readyState === 0) {
      showToast('Video masih memuat, coba 1 detik lagi...');
      return false;
    }

    // Prefer Frameless Document PiP (zero-reload, with Pro controls & placement)
    if (window.__ytFloatPiP && typeof window.__ytFloatPiP.toggleBestPiP === 'function') {
      try {
        const wasInDocPiP = Boolean(
          window.documentPictureInPicture && window.documentPictureInPicture.window
        );
        if (wasInDocPiP) {
          window.__ytFloatPiP.closeDocumentPiP();
          return true;
        }

        const ok = await window.__ytFloatPiP.toggleBestPiP({
          sourceDocument: iframeEl.contentDocument,
          sourceWindow: iframeEl.contentWindow,
          video,
          videoId: currentVideo ? currentVideo.videoId : null,
          title: currentVideo ? currentVideo.title : 'YouTube Video',
          isFromPopup: true,
          onEnter: () => {
            // Keep iframe alive in background while player lives inside Document PiP
            closeAllMenus();
            if (hostEl) hostEl.style.display = 'none';
          },
          onExit: ({ returnRequested } = {}) => {
            if (!isOpen) return;
            if (returnRequested) {
              if (hostEl) hostEl.style.display = 'block';
              revealHeader(1800);
            } else {
              // User closed the PiP window directly -> pause & close popup cleanly
              pausePopupVideo();
              closePopup();
            }
          }
        });
        if (ok) return true;
      } catch {
        // Fall through to standard Video PiP
      }
    }

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        showToast('Keluar dari Mini Video (PiP)');
        return true;
      }

      if (typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
        showToast('Mini Video (PiP) aktif — aman saat browser di-minimize');
        return true;
      }
    } catch {
      showToast('Gagal aktifkan PiP — membuka Mini Pop-out...');
      openStandalonePopout();
      return false;
    }
    return false;
  }

  function openStandalonePopout() {
    if (!currentVideo) return;
    const t = getCurrentTimeSeconds();
    pausePopupVideo();
    try {
      chrome.runtime.sendMessage({
        type: 'OPEN_POPOUT_WINDOW',
        videoId: currentVideo.videoId,
        currentTime: t,
        title: currentVideo.title || 'YouTube Mini Video'
      }).catch(() => {});
      closePopup();
    } catch {
      showToast('Tidak dapat membuka pop-out');
    }
  }

  function openOnYouTubePage() {
    if (!currentVideo) return;
    const t = getCurrentTimeSeconds();
    const targetUrl = currentVideo.isShort
      ? `https://www.youtube.com/shorts/${currentVideo.videoId}`
      : `https://www.youtube.com/watch?v=${currentVideo.videoId}${t > 1 ? `&t=${t}s` : ''}`;
    closePopup();
    window.location.href = targetUrl;
  }

  function attachIframeHoverSensor() {
    if (!iframeEl) return;
    try {
      const doc = iframeEl.contentDocument;
      if (!doc || doc === iframeSensorBoundDoc) return;
      iframeSensorBoundDoc = doc;

      let lastCheck = 0;
      doc.addEventListener(
        'mousemove',
        (ev) => {
          const now = Date.now();
          if (now - lastCheck < 80) return;
          lastCheck = now;

          // Reveal frameless header smoothly when moving cursor near top 56px of video
          if (ev.clientY <= 56) {
            revealHeader(1600);
          }
        },
        { passive: true }
      );

      doc.addEventListener('pointerdown', () => {
        if (isLayoutMenuOpen || isMediaMenuOpen) closeAllMenus();
      });
    } catch {
      // Ignore cross-origin or loading transient errors
    }
  }

  function ensureMounted() {
    if (hostEl && document.documentElement.contains(hostEl)) return;

    hostEl = document.createElement('div');
    hostEl.id = 'yt-float-popup-root';
    hostEl.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;';
    shadowRoot = hostEl.attachShadow({ mode: 'open' });

    shadowRoot.innerHTML = `
      <style>${POPUP_STYLES}</style>
      <div class="ytf-backdrop" id="ytf-backdrop"></div>
      <div class="ytf-window" id="ytf-window" role="dialog" aria-label="YouTube Floating Player">
        <div class="ytf-hover-zone" id="ytf-hover-zone"></div>
        <div class="ytf-header" id="ytf-header" title="Seret untuk memindahkan popup">
          <span class="ytf-badge" aria-hidden="true">
            <svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><path d="M3 2.2v7.6a.6.6 0 0 0 .92.5l6.1-3.8a.6.6 0 0 0 0-1L3.92 1.7A.6.6 0 0 0 3 2.2z"/></svg>
          </span>
          <span class="ytf-title" id="ytf-title">YouTube Popup</span>
          <div class="ytf-opacity-wrap" title="Atur tingkat blur backdrop (0% - 100%)">
            <input type="range" class="ytf-opacity-slider" id="ytf-opacity" min="0" max="100" value="40" />
            <span class="ytf-opacity-val" id="ytf-opacity-val">40%</span>
          </div>
          <div class="ytf-actions">
            <button class="ytf-btn" id="ytf-media-btn" title="Speed (hingga 4×), Spatial 3D & Booster (300%) — Scroll untuk ubah cepat">1×</button>
            <button class="ytf-btn icon-only" id="ytf-shot-btn" title="Screenshot 1-Klik (Shift+Klik = Unduh PNG)" aria-label="Screenshot">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </button>
            <button class="ytf-btn icon-only" id="ytf-layout-btn" title="Ukuran, Snap Sudut & Auto-Hide Header" aria-label="Layout">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
            </button>
            <button class="ytf-btn icon-only" id="ytf-backdrop-btn" title="Toggle Backdrop Blur" aria-label="Backdrop Blur">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>
            </button>
            <button class="ytf-btn" id="ytf-pip-btn" title="Document PiP Frameless (Always-on-Top saat minimize)">PiP</button>
            <button class="ytf-btn icon-only" id="ytf-popout-btn" title="Buka di Jendela Mini Terpisah" aria-label="Mini Pop-out">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><rect x="11" y="11" width="7" height="6" rx="1.2" fill="currentColor" stroke="none"/></svg>
            </button>
            <button class="ytf-btn icon-only" id="ytf-open-btn" title="Buka halaman YouTube penuh" aria-label="Buka di YouTube">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M8 7h9v9"/></svg>
            </button>
            <button class="ytf-btn icon-only close" id="ytf-close-btn" title="Tutup (Esc)" aria-label="Tutup">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
        </div>
        <div class="ytf-media-menu" id="ytf-media-menu">
          <div class="ytf-media-head">
            <span class="ytf-menu-label">Kecepatan Video</span>
            <span class="ytf-media-val" id="ytf-speed-display">1×</span>
          </div>
          <div class="ytf-menu-row">
            <button class="ytf-chip" id="ytf-speed-dec" title="Kurangi 0.25×">−0.25</button>
            <button class="ytf-chip" id="ytf-speed-reset" title="Normal 1×">1×</button>
            <button class="ytf-chip" id="ytf-speed-inc" title="Tambah 0.25×">+0.25</button>
          </div>
          <div class="ytf-speed-grid">
            <button class="ytf-chip" data-speed="0.5">0.5×</button>
            <button class="ytf-chip" data-speed="1">1×</button>
            <button class="ytf-chip" data-speed="1.25">1.25×</button>
            <button class="ytf-chip" data-speed="1.5">1.5×</button>
            <button class="ytf-chip" data-speed="2">2×</button>
            <button class="ytf-chip" data-speed="2.5">2.5×</button>
            <button class="ytf-chip" data-speed="3">3×</button>
            <button class="ytf-chip" data-speed="4">4×</button>
          </div>
          <div class="ytf-media-head">
            <span class="ytf-menu-label">Volume Booster</span>
            <span class="ytf-media-val" id="ytf-boost-val">100%</span>
          </div>
          <input type="range" class="ytf-boost-slider" id="ytf-boost-slider" min="100" max="300" step="10" value="100" />
          <div class="ytf-menu-row">
            <button class="ytf-chip" data-boost="100">100%</button>
            <button class="ytf-chip" data-boost="150">150%</button>
            <button class="ytf-chip" data-boost="200">200%</button>
            <button class="ytf-chip" data-boost="300">300%</button>
          </div>
          <div class="ytf-media-head">
            <span class="ytf-menu-label">Spatial Audio 3D (Dolby)</span>
            <span class="ytf-media-val" id="ytf-spatial-depth-val">Off</span>
          </div>
          <div class="ytf-spatial-grid">
            <button class="ytf-chip" data-spatial="off">Off</button>
            <button class="ytf-chip" data-spatial="cinema">Cinema</button>
            <button class="ytf-chip" data-spatial="music">Music</button>
            <button class="ytf-chip" data-spatial="voice">Voice</button>
            <button class="ytf-chip" data-spatial="gaming">Gaming</button>
            <button class="ytf-chip" data-spatial="8d">8D 360°</button>
          </div>
          <input type="range" class="ytf-boost-slider" id="ytf-spatial-depth" min="10" max="100" step="5" value="70" title="Kedalaman efek Spatial Audio 3D" />
        </div>
        <div class="ytf-layout-menu" id="ytf-layout-menu">
          <div class="ytf-menu-label">Preset Ukuran</div>
          <div class="ytf-menu-row">
            <button class="ytf-chip" data-size="s" title="Kecil (480×270)">S</button>
            <button class="ytf-chip" data-size="m" title="Sedang (760×428)">M</button>
            <button class="ytf-chip" data-size="l" title="Besar (1024×576)">L</button>
          </div>
          <div class="ytf-menu-label">Snap Posisi</div>
          <div class="ytf-menu-row">
            <button class="ytf-chip" data-snap="tl" title="Kiri Atas">↖</button>
            <button class="ytf-chip" data-snap="tr" title="Kanan Atas">↗</button>
            <button class="ytf-chip" data-snap="center" title="Tengah">◎</button>
            <button class="ytf-chip" data-snap="bl" title="Kiri Bawah">↙</button>
            <button class="ytf-chip" data-snap="br" title="Kanan Bawah">↘</button>
          </div>
          <button class="ytf-menu-action" id="ytf-autohide-toggle">
            <span>Auto-Hide Header</span>
            <span class="ytf-pill-status on">ON</span>
          </button>
          <button class="ytf-menu-action" id="ytf-reset-bounds">
            <span>Reset Posisi &amp; Ukuran</span>
            <span>↺</span>
          </button>
        </div>
        <div class="ytf-body">
          <iframe
            class="ytf-iframe"
            id="ytf-iframe"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; gyroscope"
          ></iframe>
          <div class="ytf-error-banner" id="ytf-error-banner">
            <p>Video ini tidak dapat dimuat di popup. Anda bisa langsung membukanya di halaman YouTube.</p>
            <button class="ytf-error-cta" id="ytf-error-open">Buka di YouTube</button>
          </div>
          <div class="ytf-toast" id="ytf-toast"></div>
        </div>
        <div class="ytf-resize-handle" id="ytf-resize" title="Tarik untuk ubah ukuran"></div>
      </div>
    `;

    backdropEl = shadowRoot.getElementById('ytf-backdrop');
    windowEl = shadowRoot.getElementById('ytf-window');
    headerEl = shadowRoot.getElementById('ytf-header');
    hoverZoneEl = shadowRoot.getElementById('ytf-hover-zone');
    titleEl = shadowRoot.getElementById('ytf-title');
    iframeEl = shadowRoot.getElementById('ytf-iframe');
    opacityInput = shadowRoot.getElementById('ytf-opacity');
    opacityValueEl = shadowRoot.getElementById('ytf-opacity-val');
    backdropBtn = shadowRoot.getElementById('ytf-backdrop-btn');
    layoutBtn = shadowRoot.getElementById('ytf-layout-btn');
    layoutMenuEl = shadowRoot.getElementById('ytf-layout-menu');
    mediaBtn = shadowRoot.getElementById('ytf-media-btn');
    mediaMenuEl = shadowRoot.getElementById('ytf-media-menu');
    boostSliderEl = shadowRoot.getElementById('ytf-boost-slider');
    boostValEl = shadowRoot.getElementById('ytf-boost-val');
    spatialDepthSliderEl = shadowRoot.getElementById('ytf-spatial-depth');
    spatialDepthValEl = shadowRoot.getElementById('ytf-spatial-depth-val');
    speedDisplayEl = shadowRoot.getElementById('ytf-speed-display');
    autoHideToggleBtn = shadowRoot.getElementById('ytf-autohide-toggle');
    errorBannerEl = shadowRoot.getElementById('ytf-error-banner');
    toastEl = shadowRoot.getElementById('ytf-toast');

    const resizeEl = shadowRoot.getElementById('ytf-resize');

    // Auto-hide header hover interactions
    hoverZoneEl.addEventListener('pointerenter', () => {
      revealHeader(1800);
    });

    headerEl.addEventListener('pointerenter', () => {
      isPointerOverHeader = true;
      clearTimeout(hideHeaderTimer);
      setHeaderHiddenVisual(false);
    });

    headerEl.addEventListener('pointerleave', () => {
      isPointerOverHeader = false;
      if (settings.autoHideHeader && !isDraggingOrResizing && !isLayoutMenuOpen && !isMediaMenuOpen) {
        revealHeader(1200);
      }
    });

    windowEl.addEventListener('pointerleave', () => {
      isPointerOverHeader = false;
      if (settings.autoHideHeader && !isDraggingOrResizing && !isLayoutMenuOpen && !isMediaMenuOpen) {
        revealHeader(900);
      }
    });

    // Consume pointerdown/mousedown on backdrop so events never leak to YouTube cards behind,
    // then close cleanly on click (so mouseup/click are also fully absorbed by the backdrop).
    backdropEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    });

    backdropEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
    });

    backdropEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      if (isOpen) closePopup();
    });

    // Forward mouse wheel scroll to YouTube behind the backdrop when enabled
    backdropEl.addEventListener(
      'wheel',
      (e) => {
        if (settings.transparentBackdrop) {
          window.scrollBy(e.deltaX, e.deltaY);
        }
      },
      { passive: true }
    );

    // Close popovers when clicking inside popup outside menus
    windowEl.addEventListener('pointerdown', (e) => {
      if (isLayoutMenuOpen && !e.target.closest('#ytf-layout-menu') && !e.target.closest('#ytf-layout-btn')) {
        closeLayoutMenu();
      }
      if (isMediaMenuOpen && !e.target.closest('#ytf-media-menu') && !e.target.closest('#ytf-media-btn')) {
        closeMediaMenu();
      }
    });

    // Backdrop blur slider (0% - 100%)
    opacityInput.addEventListener('input', (e) => {
      const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
      settings.backdropBlur = pct;
      if (pct > 0) lastNonZeroBlur = pct;
      applyVisualSettings();
    });
    opacityInput.addEventListener('change', (e) => {
      const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
      try {
        chrome.storage.sync.set({ backdropBlur: pct });
      } catch {
        // Ignore
      }
    });

    // Drag header
    headerEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || e.target.closest('input')) return;
      closeAllMenus();
      startDrag(e);
    });

    resizeEl.addEventListener('pointerdown', (e) => {
      closeAllMenus();
      startResize(e);
    });

    // Media Pro button & popover (Speed 4x + Volume Booster 300%)
    mediaBtn.addEventListener('click', toggleMediaMenu);
    mediaBtn.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        setPopupSpeed(popupSpeed + delta);
      },
      { passive: false }
    );

    shadowRoot.getElementById('ytf-speed-dec').addEventListener('click', () => setPopupSpeed(popupSpeed - 0.25));
    shadowRoot.getElementById('ytf-speed-reset').addEventListener('click', () => setPopupSpeed(1.0));
    shadowRoot.getElementById('ytf-speed-inc').addEventListener('click', () => setPopupSpeed(popupSpeed + 0.25));

    mediaMenuEl.querySelectorAll('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => setPopupSpeed(Number(btn.dataset.speed)));
    });

    boostSliderEl.addEventListener('input', (e) => {
      setPopupBoost(Number(e.target.value), true);
    });
    boostSliderEl.addEventListener('change', (e) => {
      setPopupBoost(Number(e.target.value), false);
    });

    mediaMenuEl.querySelectorAll('[data-boost]').forEach((btn) => {
      btn.addEventListener('click', () => setPopupBoost(Number(btn.dataset.boost)));
    });

    mediaMenuEl.querySelectorAll('[data-spatial]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.spatial;
        setPopupSpatialMode(mode);
        try {
          if (mode === 'off' || checkFeature('spatialAudio').allowed) {
            chrome.storage.sync.set({ spatialMode: mode });
          }
        } catch {
          // Ignore
        }
      });
    });

    spatialDepthSliderEl.addEventListener('input', (e) => {
      if (popupSpatialMode === 'off') {
        setPopupSpatialMode('cinema', true);
      }
      setPopupSpatialDepth(Number(e.target.value), true);
    });
    spatialDepthSliderEl.addEventListener('change', (e) => {
      const val = Number(e.target.value);
      setPopupSpatialDepth(val, false);
      try {
        chrome.storage.sync.set({ spatialDepth: val, spatialMode: popupSpatialMode });
      } catch {
        // Ignore
      }
    });

    // 1-Click Clean Screenshot button
    shadowRoot.getElementById('ytf-shot-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      takePopupScreenshot(e.shiftKey);
    });

    // Layout menu buttons
    layoutBtn.addEventListener('click', toggleLayoutMenu);

    layoutMenuEl.querySelectorAll('[data-size]').forEach((btn) => {
      btn.addEventListener('click', () => applySizePreset(btn.dataset.size));
    });

    layoutMenuEl.querySelectorAll('[data-snap]').forEach((btn) => {
      btn.addEventListener('click', () => snapToPosition(btn.dataset.snap));
    });

    autoHideToggleBtn.addEventListener('click', () => {
      if (showLockedToast('autoHideHeader', 'Auto-Hide Header')) return;
      settings.autoHideHeader = !settings.autoHideHeader;
      syncHeaderAutoHideState();
      try {
        chrome.storage.sync.set({ autoHideHeader: settings.autoHideHeader });
      } catch {
        // Ignore
      }
      showToast(settings.autoHideHeader ? 'Auto-Hide Header: Aktif' : 'Header: Selalu Tampil');
    });

    shadowRoot.getElementById('ytf-reset-bounds').addEventListener('click', resetSavedBounds);

    backdropBtn.addEventListener('click', () => {
      if (Number(settings.backdropBlur) > 0) {
        lastNonZeroBlur = Number(settings.backdropBlur) || 45;
        settings.backdropBlur = 0;
        showToast('Backdrop: 0% (Transparan Penuh)');
      } else {
        settings.backdropBlur = lastNonZeroBlur || 45;
        showToast(`Backdrop Blur: ${settings.backdropBlur}%`);
      }
      applyVisualSettings();
      try {
        chrome.storage.sync.set({ backdropBlur: settings.backdropBlur });
      } catch {
        // Ignore
      }
    });

    shadowRoot.getElementById('ytf-pip-btn').addEventListener('click', triggerPiPFromPopup);
    shadowRoot.getElementById('ytf-popout-btn').addEventListener('click', openStandalonePopout);
    shadowRoot.getElementById('ytf-open-btn').addEventListener('click', openOnYouTubePage);
    shadowRoot.getElementById('ytf-error-open').addEventListener('click', openOnYouTubePage);
    shadowRoot.getElementById('ytf-close-btn').addEventListener('click', closePopup);

    iframeEl.addEventListener('load', () => {
      iframeSensorBoundDoc = null;
      attachIframeHoverSensor();
      // Sync current popup speed, boost & spatial audio into freshly loaded iframe
      setTimeout(() => {
        if (popupSpeed !== 1.0) setPopupSpeed(popupSpeed, true);
        if (popupBoost > 100) setPopupBoost(popupBoost, true);
        if (popupSpatialMode !== 'off') {
          setPopupSpatialDepth(popupSpatialDepth, true);
          setPopupSpatialMode(popupSpatialMode, true);
        }
      }, 650);
    });

    document.documentElement.appendChild(hostEl);
  }

  // Apple Fluid Drag: 1:1 pointer capture, soft edge rubber-banding (§9),
  // and velocity-projected momentum throw on release (§5 + §6)
  function startDrag(e) {
    e.preventDefault();
    if (MOT) MOT.stop(windowEl);
    if (headerEl && typeof headerEl.setPointerCapture === 'function') {
      try {
        headerEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture issues
      }
    }

    const rect = windowEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    const width = rect.width;
    const height = rect.height;
    const margin = 12;

    iframeEl.classList.add('dragging');
    isDraggingOrResizing = true;
    userMovedOrResized = true;
    clearTimeout(hideHeaderTimer);

    const history = [{ x: rect.left, y: rect.top, t: performance.now() }];

    function applyRubberAxis(raw, min, max, dim) {
      if (raw < min) {
        const over = raw - min;
        return min + (MOT ? MOT.rubberband(over, dim, 0.55) : over * 0.25);
      }
      if (raw > max) {
        const over = raw - max;
        return max + (MOT ? MOT.rubberband(over, dim, 0.55) : over * 0.25);
      }
      return raw;
    }

    function onMove(ev) {
      const maxLeft = Math.max(margin, window.innerWidth - width - margin);
      const maxTop = Math.max(margin, window.innerHeight - height - margin);
      const rawLeft = ev.clientX - offsetX;
      const rawTop = ev.clientY - offsetY;
      const nextLeft = applyRubberAxis(rawLeft, margin, maxLeft, width);
      const nextTop = applyRubberAxis(rawTop, margin, maxTop, height);

      windowEl.style.left = `${nextLeft}px`;
      windowEl.style.top = `${nextTop}px`;

      const now = performance.now();
      history.push({ x: nextLeft, y: nextTop, t: now });
      while (history.length > 6 && now - history[0].t > 90) {
        history.shift();
      }
    }

    function onUp(ev) {
      iframeEl.classList.remove('dragging');
      isDraggingOrResizing = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (headerEl && typeof headerEl.releasePointerCapture === 'function') {
        try {
          headerEl.releasePointerCapture(ev.pointerId);
        } catch {
          // Ignore
        }
      }

      const curRect = windowEl.getBoundingClientRect();
      const first = history[0];
      const last = history[history.length - 1];
      const dt = Math.max(16, (last.t - first.t) / 1000);
      const vx = (last.x - first.x) / dt;
      const vy = (last.y - first.y) / dt;
      const speed = Math.hypot(vx, vy);

      const maxLeft = Math.max(margin, window.innerWidth - width - margin);
      const maxTop = Math.max(margin, window.innerHeight - height - margin);
      const isOutOfBounds =
        curRect.left < margin || curRect.left > maxLeft || curRect.top < margin || curRect.top > maxTop;

      if (MOT && MOT.isMotionActive(motionOpts('momentum')) && (speed > 420 || isOutOfBounds)) {
        const projX = speed > 420 ? curRect.left + MOT.project(vx, 0.992) : curRect.left;
        const projY = speed > 420 ? curRect.top + MOT.project(vy, 0.992) : curRect.top;
        const targetLeft = Math.min(maxLeft, Math.max(margin, Math.round(projX)));
        const targetTop = Math.min(maxTop, Math.max(margin, Math.round(projY)));

        const kind = speed > 420 ? 'momentum' : 'snap';
        animateNode(
          windowEl,
          { left: `${targetLeft}px`, top: `${targetTop}px` },
          kind
        ).then(() => persistCurrentBounds(true));
      } else {
        applyBounds({ left: curRect.left, top: curRect.top, width, height }, false);
        persistCurrentBounds(true);
      }

      if (isAutoHideEffective() && !isPointerOverHeader) {
        revealHeader(1300);
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function startResize(e) {
    e.preventDefault();
    e.stopPropagation();
    const rect = windowEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = rect.width;
    const startH = rect.height;
    iframeEl.classList.add('dragging');
    isDraggingOrResizing = true;
    userMovedOrResized = true;
    clearTimeout(hideHeaderTimer);

    function onMove(ev) {
      const maxW = window.innerWidth - rect.left - 12;
      const maxH = window.innerHeight - rect.top - 12;
      const nextW = Math.min(maxW, Math.max(320, startW + (ev.clientX - startX)));
      const nextH = Math.min(maxH, Math.max(180, startH + (ev.clientY - startY)));
      windowEl.style.width = `${nextW}px`;
      windowEl.style.height = `${nextH}px`;
    }

    function onUp() {
      iframeEl.classList.remove('dragging');
      isDraggingOrResizing = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      persistCurrentBounds(true);
      if (settings.autoHideHeader && !isPointerOverHeader) {
        revealHeader(1300);
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function positionPopup(isShort) {
    if (userMovedOrResized && isOpen) return;

    const bucket = isShort ? 'short' : 'normal';
    if (settings.rememberBounds && checkFeature('rememberBounds').allowed && savedBounds[bucket]) {
      applyBounds(savedBounds[bucket]);
      return;
    }

    applyBounds(getDefaultBounds(isShort));
  }

  function startMonitoringPopupPlayer() {
    clearInterval(monitorInterval);
    monitorInterval = setInterval(() => {
      if (!isOpen || !currentVideo || !iframeEl) return;

      attachIframeHoverSensor();

      try {
        const doc = iframeEl.contentDocument;
        if (doc) {
          const errNode = doc.querySelector('.ytp-error, .ytp-error-content');
          const hasError = Boolean(errNode && errNode.offsetParent !== null && errNode.textContent.trim().length > 0);
          if (errorBannerEl) {
            errorBannerEl.classList.toggle('show', hasError);
          }

          const docTitle =
            doc.querySelector('h1.ytd-watch-metadata yt-formatted-string')?.textContent?.trim() ||
            doc.querySelector('.ytp-title-link')?.textContent?.trim() ||
            doc.title.replace(/\s*-\s*YouTube\s*$/, '').trim();
          if (docTitle && docTitle !== 'YouTube' && (!currentVideo.title || currentVideo.title === 'YouTube Popup')) {
            currentVideo.title = docTitle;
            if (titleEl) titleEl.textContent = docTitle;
          }

          // Track if user clicked another video inside the popup iframe
          try {
            const frameUrl = new URL(iframeEl.contentWindow.location.href);
            const frameVid = frameUrl.searchParams.get('v');
            if (frameVid && frameVid !== currentVideo.videoId) {
              currentVideo.videoId = frameVid;
              if (docTitle && docTitle !== 'YouTube') {
                currentVideo.title = docTitle;
                if (titleEl) titleEl.textContent = docTitle;
              }
            }
          } catch {
            // Ignore
          }

          const video = doc.querySelector('video');
          if (video) {
            chrome.runtime.sendMessage({
              type: 'PLAYBACK_STATE',
              state: {
                videoId: currentVideo.videoId,
                title: currentVideo.title || 'YouTube Video',
                currentTime: Math.floor(video.currentTime || 0),
                playing: !video.paused && !video.ended,
                source: 'popup',
                inPiP: Boolean(
                  doc.pictureInPictureElement ||
                  document.pictureInPictureElement ||
                  (window.__ytFloatPiP && window.__ytFloatPiP.isInAnyPiP())
                )
              }
            }).catch(() => {});
          }
        }
      } catch {
        // Ignore transient iframe load access errors
      }
    }, 1000);
  }

  function openPopup(videoInfo) {
    if (!videoInfo || !videoInfo.videoId) return;

    // Pause any active video on the main page (including hover preview videos) behind the popup
    document.querySelectorAll('video').forEach((v) => {
      if (!v.paused) {
        try {
          v.pause();
        } catch {
          // Ignore
        }
      }
    });

    ensureMounted();
    closeAllMenus();
    popupSpeed = Math.min(4, Math.max(0.25, Number(settings.defaultSpeed) || 1.0));
    popupBoost = Math.min(300, Math.max(100, Number(settings.defaultBoost) || 100));
    popupSpatialMode = String(settings.spatialMode || 'off');
    popupSpatialDepth = Math.min(100, Math.max(0, Math.round(Number(settings.spatialDepth) || 70)));
    updateMediaControlsUI();

    const wasShort = currentVideo ? currentVideo.isShort : null;
    if (wasShort !== null && wasShort !== Boolean(videoInfo.isShort)) {
      userMovedOrResized = false;
    }

    currentVideo = {
      videoId: videoInfo.videoId,
      isShort: Boolean(videoInfo.isShort),
      title: videoInfo.title || 'YouTube Popup',
      url: videoInfo.url || `https://www.youtube.com/watch?v=${videoInfo.videoId}`
    };

    positionPopup(currentVideo.isShort);
    titleEl.textContent = currentVideo.title;
    errorBannerEl.classList.remove('show');
    iframeSensorBoundDoc = null;

    const startParam = videoInfo.startTime && videoInfo.startTime > 0 ? `&t=${Math.floor(videoInfo.startTime)}s` : '';
    const watchPopupUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(
      currentVideo.videoId
    )}${startParam}&ytf_popup=1`;

    const wasAlreadyOpen = isOpen;
    popupSessionId += 1;

    iframeEl.src = watchPopupUrl;
    hostEl.style.display = 'block';
    hostEl.style.pointerEvents = 'auto';
    if (backdropEl) backdropEl.style.pointerEvents = 'auto';
    isOpen = true;
    isHeaderHidden = false;
    if (headerEl) {
      headerEl.style.opacity = '1';
      headerEl.style.transform = 'translateY(0px)';
      headerEl.style.pointerEvents = 'auto';
    }

    requestAnimationFrame(() => {
      applyVisualSettings();
      if (wasAlreadyOpen) {
        animateNode(windowEl, { scale: [0.97, 1], opacity: 1 }, 'pulse');
      } else {
        if (Number(settings.backdropBlur) > 0 && backdropEl) {
          animateNode(backdropEl, { opacity: [0, 1] }, 'header');
        }
        animateNode(windowEl, { opacity: [0, 1], scale: [0.88, 1], y: [22, 0] }, 'enter');
      }
      // Show header briefly on open, then smoothly hide if Auto-Hide is active
      revealHeader(2200);
    });

    startMonitoringPopupPlayer();
  }

  function closePopup() {
    if (!isOpen) return;
    if (window.__ytFloatPiP && window.__ytFloatPiP.isInAnyPiP()) {
      window.__ytFloatPiP.closeDocumentPiP();
    }
    persistCurrentBounds(true);
    closeAllMenus();
    isOpen = false;
    // Immediately release pointer capture while exit animation plays
    if (hostEl) hostEl.style.pointerEvents = 'none';
    if (backdropEl) backdropEl.style.pointerEvents = 'none';
    const closingSessionId = ++popupSessionId;
    clearInterval(monitorInterval);
    clearTimeout(hideHeaderTimer);
    monitorInterval = null;
    iframeSensorBoundDoc = null;

    const prevVideoId = currentVideo ? currentVideo.videoId : null;
    currentVideo = null;

    // Pause audio immediately while exit transition plays
    pausePopupVideo();

    try {
      chrome.runtime.sendMessage({
        type: 'PLAYBACK_STATE',
        state: {
          videoId: prevVideoId,
          playing: false,
          source: 'popup',
          inPiP: false
        }
      }).catch(() => {});
    } catch {
      // Ignore
    }

    if (Number(settings.backdropBlur) > 0 && backdropEl) {
      animateNode(backdropEl, { opacity: 0 }, 'exit');
    }

    animateNode(windowEl, { opacity: 0, scale: 0.92, y: 16 }, 'exit').then(() => {
      // Abort teardown if user re-opened popup during exit transition
      if (closingSessionId !== popupSessionId) return;
      if (iframeEl) {
        iframeEl.src = 'about:blank';
      }
      if (hostEl) {
        hostEl.style.display = 'none';
      }
      if (backdropEl) {
        backdropEl.style.opacity = '';
      }
    });
  }

  // Automatically close popup if YouTube navigates (e.g. Back/Forward) to prevent audio collision
  document.addEventListener('yt-navigate-start', () => {
    if (isOpen) {
      closePopup();
    }
  });

  // Keep popup clamped safely inside viewport when browser window resizes
  window.addEventListener('resize', () => {
    if (!isOpen || !windowEl) return;
    const rect = windowEl.getBoundingClientRect();
    applyBounds({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    });
  });

  // Keyboard shortcuts while popup is open (Esc, Alt+S, Space/K play-pause, M mute, arrows)
  window.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping =
      activeTag === 'INPUT' ||
      activeTag === 'TEXTAREA' ||
      Boolean(document.activeElement && document.activeElement.isContentEditable);

    if (e.key === 'Escape') {
      if (isLayoutMenuOpen || isMediaMenuOpen) {
        closeAllMenus();
      } else {
        closePopup();
      }
      return;
    }

    if (isTyping) return;

    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      takePopupScreenshot(e.shiftKey);
      return;
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      const order = ['off', 'cinema', 'music', 'voice', 'gaming', '8d'];
      const idx = order.indexOf(popupSpatialMode);
      const next = order[(idx + 1) % order.length];
      setPopupSpatialMode(next);
      return;
    }

    if (e.altKey || e.ctrlKey || e.metaKey) return;

    const video = getIframeVideo();
    if (!video) return;

    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (video.paused) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      video.muted = !video.muted;
      showToast(video.muted ? 'Audio: Mute' : 'Audio: Unmute');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const dur = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.min(dur, (video.currentTime || 0) + 5);
    }
  });

  window.__ytFloatPopup = {
    open: openPopup,
    close: closePopup,
    isOpen: () => isOpen,
    pause: pausePopupVideo,
    resumeAt: resumePopupVideoAt,
    requestPiP: triggerPiPFromPopup,
    resetBounds: resetSavedBounds,
    getState: () => {
      if (!isOpen || !currentVideo) return null;
      const video = getIframeVideo();
      return {
        videoId: currentVideo.videoId,
        title: currentVideo.title,
        currentTime: getCurrentTimeSeconds(),
        playing: Boolean(video && !video.paused && !video.ended),
        source: 'popup'
      };
    }
  };
})();
