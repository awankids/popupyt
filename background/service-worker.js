'use strict';

importScripts('../shared/entitlements.js');
const ENT = self.__ytFloatEntitlements;

const DEFAULT_SETTINGS = {
  adblockEnabled: true,
  dblclickEnabled: true,
  dblclickDelay: 320,
  altClickEnabled: true,
  backdropBlur: 40,
  transparentBackdrop: true,
  autoHideHeader: true,
  rememberBounds: true,
  motionEnabled: true,
  motionPreset: 'spring',
  defaultSpeed: 1.0,
  defaultBoost: 100,
  spatialMode: 'off',
  spatialDepth: 70,
  screenshotAutoDownload: false,
  autoPipOnTabSwitch: true,
  preferDocumentPiP: true,
  pipPosition: 'br',
  pipSize: 'm',
  pipAutoHideBar: true,
  autoPopoutOnMinimize: true
};

const PIP_SIZE_PRESETS = {
  s: { width: 360, height: 204 },
  m: { width: 480, height: 270 },
  l: { width: 640, height: 360 }
};

let lastKnownScreen = {
  availLeft: 0,
  availTop: 0,
  availWidth: 1366,
  availHeight: 768
};

function computePlacementRect(position, width, height, screen) {
  const s = screen || lastKnownScreen;
  const margin = 20;
  const availLeft = typeof s.availLeft === 'number' ? s.availLeft : 0;
  const availTop = typeof s.availTop === 'number' ? s.availTop : 0;
  const availWidth = Number(s.availWidth) || 1366;
  const availHeight = Number(s.availHeight) || 768;

  const w = Math.min(Math.max(300, Math.round(width)), Math.max(300, availWidth - margin * 2));
  const h = Math.min(Math.max(180, Math.round(height)), Math.max(180, availHeight - margin * 2));

  let left = availLeft + availWidth - w - margin;
  let top = availTop + availHeight - h - margin;

  if (position === 'tl') {
    left = availLeft + margin;
    top = availTop + margin;
  } else if (position === 'tr') {
    left = availLeft + availWidth - w - margin;
    top = availTop + margin;
  } else if (position === 'bl') {
    left = availLeft + margin;
    top = availTop + availHeight - h - margin;
  } else if (position === 'center') {
    left = availLeft + Math.round((availWidth - w) / 2);
    top = availTop + Math.round((availHeight - h) / 2);
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: w,
    height: h
  };
}

async function positionActivePiPWindow(position, width, height, screen) {
  if (!position || position === 'remember') return false;
  if (screen && typeof screen.availWidth === 'number') {
    lastKnownScreen = screen;
  }

  try {
    // Only ever reposition non-normal windows (Document PiP / popup windows), never main browser
    let targetWin = null;
    try {
      const focused = await chrome.windows.getLastFocused();
      if (focused && focused.type !== 'normal') {
        targetWin = focused;
      }
    } catch {
      // Ignore
    }

    if (!targetWin) {
      const popups = await chrome.windows.getAll({ windowTypes: ['popup'] });
      if (popups && popups.length > 0) {
        targetWin = popups.find((w) => w.focused) || popups[popups.length - 1];
      }
    }

    if (!targetWin || !targetWin.id || targetWin.type === 'normal') return false;

    const targetW = width || targetWin.width || 480;
    const targetH = height || targetWin.height || 270;
    const rect = computePlacementRect(position, targetW, targetH, screen || lastKnownScreen);

    await chrome.windows.update(targetWin.id, {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    });
    return true;
  } catch {
    return false;
  }
}

// Track active YouTube playback state per tabId
const playbackByTab = new Map();
const prevWindowStates = new Map();

let popoutWindowId = null;
let popoutOriginTabId = null;
let lastPopoutOpenedAt = 0;

async function getAdminConfig() {
  const res = await chrome.storage.local.get({ [ENT.STORAGE_KEY]: ENT.DEFAULT_ADMIN_CONFIG });
  return ENT.normalizeAdminConfig(res[ENT.STORAGE_KEY]);
}

async function syncAdblockRuleset(userEnabled) {
  try {
    const adminCfg = await getAdminConfig();
    const adblockAllowed = ENT.canUseFeature(adminCfg, 'adblock').allowed;
    const shouldEnable = Boolean(userEnabled) && adblockAllowed;

    if (shouldEnable) {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: ['adblock_ruleset']
      });
    } else {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        disableRulesetIds: ['adblock_ruleset']
      });
    }
  } catch (err) {
    console.warn('[YT Float] Failed to update DNR ruleset:', err);
  }
}

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.sync.get(null);
  const merged = { ...DEFAULT_SETTINGS, ...current };
  await chrome.storage.sync.set(merged);

  const local = await chrome.storage.local.get({
    blockedAdsCount: 0,
    [ENT.STORAGE_KEY]: null
  });
  if (typeof local.blockedAdsCount !== 'number') {
    await chrome.storage.local.set({ blockedAdsCount: 0 });
  }
  if (!local[ENT.STORAGE_KEY]) {
    await chrome.storage.local.set({
      [ENT.STORAGE_KEY]: ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG)
    });
  }

  await syncAdblockRuleset(merged.adblockEnabled);
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'sync' && changes.adblockEnabled) {
    await syncAdblockRuleset(Boolean(changes.adblockEnabled.newValue));
  }
  if (area === 'local' && changes[ENT.STORAGE_KEY]) {
    const settings = await getSettings();
    await syncAdblockRuleset(settings.adblockEnabled);
  }
});

async function persistPlaybackCache() {
  try {
    const arr = Array.from(playbackByTab.entries());
    await chrome.storage.session.set({ playbackCache: arr });
  } catch {
    // Ignore if session storage unavailable
  }
}

async function restorePlaybackCacheIfEmpty() {
  if (playbackByTab.size > 0) return;
  try {
    const res = await chrome.storage.session.get({ playbackCache: [] });
    if (Array.isArray(res.playbackCache)) {
      for (const [tabId, data] of res.playbackCache) {
        playbackByTab.set(tabId, data);
      }
    }
  } catch {
    // Ignore
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (playbackByTab.delete(tabId)) {
    persistPlaybackCache();
  }
});

chrome.windows.onRemoved.addListener((windowId) => {
  prevWindowStates.delete(windowId);
  if (windowId === popoutWindowId) {
    popoutWindowId = null;
    popoutOriginTabId = null;
  }
});

async function openMiniPopoutWindow({
  videoId,
  currentTime = 0,
  title = 'YouTube Mini Video',
  originTabId = null,
  position = null,
  size = null,
  screen = null
}) {
  if (!videoId) return null;
  if (screen && typeof screen.availWidth === 'number') {
    lastKnownScreen = screen;
  }

  const now = Date.now();
  if (now - lastPopoutOpenedAt < 1500 && popoutWindowId !== null) {
    return null;
  }
  lastPopoutOpenedAt = now;

  const params = new URLSearchParams({
    v: videoId,
    t: String(Math.max(0, Math.floor(currentTime || 0))),
    title: title || 'YouTube Mini Video'
  });
  if (originTabId !== null) {
    params.set('tabId', String(originTabId));
  }

  const popoutUrl = chrome.runtime.getURL(`popout/popout.html?${params.toString()}`);

  const settings = await getSettings();
  const targetSize = size || settings.pipSize;
  const targetPos = position || settings.pipPosition;
  const preset = PIP_SIZE_PRESETS[targetSize] || PIP_SIZE_PRESETS.m;
  // Add standard OS titlebar (~34px) so inner video viewport stays exact 16:9 frameless
  const popoutWidth = preset.width + 16;
  const popoutHeight = preset.height + 38;
  const placement =
    targetPos && targetPos !== 'remember'
      ? computePlacementRect(targetPos, popoutWidth, popoutHeight, screen || lastKnownScreen)
      : { width: popoutWidth, height: popoutHeight };

  // If a popout window is already open, reuse, update URL, AND move/resize to requested placement
  if (popoutWindowId !== null) {
    try {
      const existingWin = await chrome.windows.get(popoutWindowId, { populate: true });
      if (existingWin && existingWin.tabs && existingWin.tabs[0]) {
        await chrome.tabs.update(existingWin.tabs[0].id, { url: popoutUrl });
        const updateOpts = { focused: true, state: 'normal', width: placement.width, height: placement.height };
        if (typeof placement.left === 'number' && typeof placement.top === 'number') {
          updateOpts.left = placement.left;
          updateOpts.top = placement.top;
        }
        await chrome.windows.update(popoutWindowId, updateOpts);
        popoutOriginTabId = originTabId;
        return existingWin;
      }
    } catch {
      popoutWindowId = null;
    }
  }

  const createOpts = {
    url: popoutUrl,
    type: 'popup',
    width: placement.width,
    height: placement.height,
    focused: true
  };
  if (typeof placement.left === 'number' && typeof placement.top === 'number') {
    createOpts.left = placement.left;
    createOpts.top = placement.top;
  }

  const win = await chrome.windows.create(createOpts);

  if (win && win.id) {
    popoutWindowId = win.id;
    popoutOriginTabId = originTabId;
  }
  return win;
}

async function handlePotentialMinimize() {
  const settings = await getSettings();
  if (!settings.autoPopoutOnMinimize) return;

  const adminCfg = await getAdminConfig();
  if (!ENT.canUseFeature(adminCfg, 'minimizePopout').allowed) return;

  await restorePlaybackCacheIfEmpty();
  if (playbackByTab.size === 0) return;

  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });

  for (const win of windows) {
    const prevState = prevWindowStates.get(win.id);
    prevWindowStates.set(win.id, win.state);

    // Trigger when a normal window transitions into 'minimized'
    if (win.state === 'minimized' && prevState !== 'minimized') {
      // Find a playing YouTube tab inside this minimized window
      let candidate = null;
      for (const entry of playbackByTab.values()) {
        if (entry.windowId === win.id && entry.playing && entry.videoId && !entry.inPiP) {
          if (!candidate || entry.updatedAt > candidate.updatedAt) {
            candidate = entry;
          }
        }
      }

      if (!candidate) continue;

      // Double-check live playback state and pause the original tab
      try {
        const live = await chrome.tabs.sendMessage(candidate.tabId, {
          type: 'GET_ACTIVE_VIDEO_AND_PAUSE'
        });
        if (live && live.ok && live.videoId && live.playing && !live.inPiP) {
          candidate.playing = false;
          playbackByTab.set(candidate.tabId, candidate);
          await persistPlaybackCache();

          await openMiniPopoutWindow({
            videoId: live.videoId,
            currentTime: live.currentTime || candidate.currentTime || 0,
            title: live.title || candidate.title,
            originTabId: candidate.tabId
          });
        }
      } catch {
        // Fallback to cached playback state if tab did not respond in time
        await openMiniPopoutWindow({
          videoId: candidate.videoId,
          currentTime: candidate.currentTime || 0,
          title: candidate.title,
          originTabId: candidate.tabId
        });
      }
    }
  }
}

// Track window state transitions reliably across Windows/macOS/Linux
chrome.windows.onBoundsChanged.addListener(() => {
  handlePotentialMinimize();
});

chrome.windows.onFocusChanged.addListener(() => {
  handlePotentialMinimize();
});

// Keyboard command: Alt+Shift+P opens Mini Pop-out for current playing YouTube video
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'open-mini-popout') return;

  await restorePlaybackCacheIfEmpty();

  // First try the active tab
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab && activeTab.id && activeTab.url && activeTab.url.includes('youtube.com')) {
    try {
      const res = await chrome.tabs.sendMessage(activeTab.id, { type: 'GET_ACTIVE_VIDEO_AND_PAUSE' });
      if (res && res.ok && res.videoId) {
        await openMiniPopoutWindow({
          videoId: res.videoId,
          currentTime: res.currentTime || 0,
          title: res.title,
          originTabId: activeTab.id
        });
        return;
      }
    } catch {
      // Fall through to cached playing tab
    }
  }

  // Otherwise pick most recently playing YouTube tab
  let best = null;
  for (const entry of playbackByTab.values()) {
    if (entry.videoId && (!best || entry.updatedAt > best.updatedAt)) {
      best = entry;
    }
  }
  if (best) {
    try {
      const res = await chrome.tabs.sendMessage(best.tabId, { type: 'GET_ACTIVE_VIDEO_AND_PAUSE' });
      if (res && res.ok && res.videoId) {
        await openMiniPopoutWindow({
          videoId: res.videoId,
          currentTime: res.currentTime || 0,
          title: res.title,
          originTabId: best.tabId
        });
        return;
      }
    } catch {
      await openMiniPopoutWindow({
        videoId: best.videoId,
        currentTime: best.currentTime || 0,
        title: best.title,
        originTabId: best.tabId
      });
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'PLAYBACK_STATE' && sender.tab && sender.tab.id) {
    const tabId = sender.tab.id;
    const windowId = sender.tab.windowId;
    const state = msg.state || {};

    if (!state.videoId) {
      playbackByTab.delete(tabId);
    } else {
      playbackByTab.set(tabId, {
        tabId,
        windowId,
        videoId: state.videoId,
        title: state.title || 'YouTube Video',
        currentTime: Number(state.currentTime) || 0,
        playing: Boolean(state.playing),
        inPiP: Boolean(state.inPiP),
        source: state.source || 'page',
        updatedAt: Date.now()
      });
    }

    // Seed initial window state so minimize transition is accurately detected
    if (windowId && !prevWindowStates.has(windowId)) {
      chrome.windows.get(windowId).then((w) => {
        if (w) prevWindowStates.set(windowId, w.state);
      }).catch(() => {});
    }

    persistPlaybackCache();
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'POSITION_PIP_WINDOW') {
    positionActivePiPWindow(msg.position, msg.width, msg.height, msg.screen)
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'OPEN_POPOUT_WINDOW') {
    openMiniPopoutWindow({
      videoId: msg.videoId,
      currentTime: msg.currentTime || 0,
      title: msg.title || 'YouTube Mini Video',
      originTabId: sender.tab ? sender.tab.id : null,
      position: msg.position || null,
      size: msg.size || null,
      screen: msg.screen || null
    }).then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'RETURN_TO_TAB') {
    (async () => {
      const tabId = msg.tabId ? Number(msg.tabId) : popoutOriginTabId;
      let targetWindowId = null;
      if (tabId) {
        try {
          const tab = await chrome.tabs.get(tabId);
          if (tab && tab.windowId) {
            targetWindowId = tab.windowId;
            await chrome.windows.update(tab.windowId, { state: 'normal', focused: true });
            await chrome.tabs.update(tabId, { active: true });
            await chrome.tabs.sendMessage(tabId, {
              type: 'RESUME_VIDEO_AT',
              videoId: msg.videoId,
              title: msg.title || 'YouTube Video',
              currentTime: msg.currentTime || 0
            }).catch(() => {});
          }
        } catch {
          // Tab might have been closed
        }
      }
      const winToClose = popoutWindowId || (sender.tab ? sender.tab.windowId : null);
      if (winToClose && winToClose !== targetWindowId) {
        chrome.windows.remove(winToClose).catch(() => {});
      }
      popoutWindowId = null;
      popoutOriginTabId = null;
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'AD_BLOCKED') {
    const delta = Math.max(1, Number(msg.count) || 1);
    chrome.storage.local.get({ blockedAdsCount: 0 }, (res) => {
      const next = (Number(res.blockedAdsCount) || 0) + delta;
      chrome.storage.local.set({ blockedAdsCount: next });
    });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
