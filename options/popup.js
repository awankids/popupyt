(function () {
  'use strict';

  const ENT = window.__ytFloatEntitlements;
  const MOT = window.__ytFloatMotion;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;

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

  const TOGGLE_KEYS = [
    'dblclickEnabled',
    'altClickEnabled',
    'transparentBackdrop',
    'autoHideHeader',
    'rememberBounds',
    'motionEnabled',
    'adblockEnabled',
    'screenshotAutoDownload',
    'preferDocumentPiP',
    'pipAutoHideBar',
    'autoPopoutOnMinimize',
    'autoPipOnTabSwitch'
  ];

  const blurSlider = document.getElementById('backdropBlur');
  const blurVal = document.getElementById('backdropBlurVal');
  const delaySlider = document.getElementById('dblclickDelay');
  const delayVal = document.getElementById('dblclickDelayVal');
  const speedSlider = document.getElementById('defaultSpeed');
  const speedVal = document.getElementById('defaultSpeedVal');
  const boostSlider = document.getElementById('defaultBoost');
  const boostVal = document.getElementById('defaultBoostVal');
  const spatialModeGroup = document.getElementById('spatialModeGroup');
  const spatialDepthSlider = document.getElementById('spatialDepth');
  const spatialDepthVal = document.getElementById('spatialDepthVal');
  const pipPosGroup = document.getElementById('pipPositionGroup');
  const pipSizeGroup = document.getElementById('pipSizeGroup');
  const motionPresetGroup = document.getElementById('motionPresetGroup');
  const blockedCountEl = document.getElementById('blocked-count');

  function setSegmentedActive(container, value) {
    if (!container) return;
    container.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.val === value);
    });
  }
  const resetBoundsBtn = document.getElementById('reset-bounds');
  const resetStatsBtn = document.getElementById('reset-stats');
  const planBadgeEl = document.getElementById('plan-badge');
  const planSubEl = document.getElementById('plan-sub');
  const startTrialBtn = document.getElementById('btn-start-trial-popup');
  const openAdminBtn = document.getElementById('btn-open-admin');

  function renderEntitlementsUI() {
    if (!ENT || !adminConfig) return;
    const status = ENT.getPlanStatus(adminConfig);

    planBadgeEl.className = 'plan-badge';
    if (status.proDisabledGlobally) {
      planBadgeEl.classList.add('disabled');
      planBadgeEl.textContent = 'PRO OFF';
      planSubEl.textContent = 'Versi Pro dinonaktifkan Admin';
    } else if (status.effectivePlan === 'pro') {
      planBadgeEl.textContent = 'PRO';
      planSubEl.textContent = 'Semua fitur Pro aktif';
    } else if (status.effectivePlan === 'trial') {
      planBadgeEl.classList.add('trial');
      planBadgeEl.textContent = 'TRIAL';
      planSubEl.textContent = `Sisa ${ENT.formatRemainingTime(status.trialRemainingMs)}`;
    } else if (status.trialExpired) {
      planBadgeEl.classList.add('free');
      planBadgeEl.textContent = 'EXPIRED';
      planSubEl.textContent = 'Trial berakhir (Mode Free)';
    } else {
      planBadgeEl.classList.add('free');
      planBadgeEl.textContent = 'FREE';
      planSubEl.textContent = 'Mode Gratis aktif';
    }

    startTrialBtn.hidden = !status.canStartTrial;

    document.querySelectorAll('[data-feature-key]').forEach((el) => {
      const key = el.dataset.featureKey;
      const check = ENT.canUseFeature(adminConfig, key);
      const featCfg = adminConfig.features[key];

      el.classList.toggle('feature-locked', !check.allowed);
      el.querySelectorAll('input, button').forEach((ctrl) => {
        ctrl.disabled = !check.allowed;
      });

      const titleTarget = el.querySelector('.row-title, .row-title-sm');
      if (titleTarget) {
        let pill = titleTarget.querySelector('.pro-pill');
        const showPill = featCfg && (!featCfg.enabled || featCfg.tier === 'pro');
        if (showPill) {
          if (!pill) {
            pill = document.createElement('span');
            pill.className = 'pro-pill';
            titleTarget.appendChild(pill);
          }
          pill.className = 'pro-pill';
          if (!featCfg.enabled) {
            pill.classList.add('off');
            pill.textContent = 'OFF';
          } else if (!check.allowed) {
            pill.classList.add('locked');
            pill.textContent = '🔒 PRO';
          } else {
            pill.textContent = 'PRO';
          }
        } else if (pill) {
          pill.remove();
        }
      }
    });
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return String(num);
  }

  function loadUI() {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (res) => {
      for (const key of TOGGLE_KEYS) {
        const el = document.getElementById(key);
        if (el) el.checked = Boolean(res[key]);
      }

      const pct = Math.min(100, Math.max(0, Math.round(Number(res.backdropBlur) || 0)));
      blurSlider.value = String(pct);
      blurVal.textContent = `${pct}%`;

      const delay = Number(res.dblclickDelay) || 320;
      delaySlider.value = String(delay);
      delayVal.textContent = `${delay} ms`;

      const speed = Number(res.defaultSpeed) || 1.0;
      speedSlider.value = String(speed);
      speedVal.textContent = `${Number(speed.toFixed(2))}×`;

      const boost = Number(res.defaultBoost) || 100;
      boostSlider.value = String(boost);
      boostVal.textContent = `${boost}%`;

      setSegmentedActive(spatialModeGroup, res.spatialMode || 'off');
      const depth = Math.min(100, Math.max(10, Math.round(Number(res.spatialDepth) || 70)));
      spatialDepthSlider.value = String(depth);
      spatialDepthVal.textContent = `${depth}%`;

      setSegmentedActive(pipPosGroup, res.pipPosition || 'br');
      setSegmentedActive(pipSizeGroup, res.pipSize || 'm');
      setSegmentedActive(motionPresetGroup, res.motionPreset || 'spring');

      // Run Motion staggered entrance on popup setting groups
      if (MOT && res.motionEnabled !== false && res.motionPreset !== 'off') {
        MOT.animateStagger(
          document.querySelectorAll('.group'),
          { opacity: [0, 1], y: [10, 0], scale: [0.98, 1] },
          { enabled: true, preset: res.motionPreset || 'spring', kind: 'enter', stagger: 0.04 }
        );
      }
    });

    chrome.storage.local.get({ blockedAdsCount: 0 }, (res) => {
      blockedCountEl.textContent = formatNumber(res.blockedAdsCount);
    });
  }

  for (const key of TOGGLE_KEYS) {
    const el = document.getElementById(key);
    if (!el) continue;
    el.addEventListener('change', () => {
      chrome.storage.sync.set({ [key]: el.checked });
    });
  }

  blurSlider.addEventListener('input', () => {
    blurVal.textContent = `${blurSlider.value}%`;
  });
  blurSlider.addEventListener('change', () => {
    chrome.storage.sync.set({ backdropBlur: Number(blurSlider.value) });
  });

  delaySlider.addEventListener('input', () => {
    delayVal.textContent = `${delaySlider.value} ms`;
  });
  delaySlider.addEventListener('change', () => {
    chrome.storage.sync.set({ dblclickDelay: Number(delaySlider.value) });
  });

  speedSlider.addEventListener('input', () => {
    speedVal.textContent = `${Number(Number(speedSlider.value).toFixed(2))}×`;
  });
  speedSlider.addEventListener('change', () => {
    chrome.storage.sync.set({ defaultSpeed: Number(speedSlider.value) });
  });

  boostSlider.addEventListener('input', () => {
    boostVal.textContent = `${boostSlider.value}%`;
  });
  boostSlider.addEventListener('change', () => {
    chrome.storage.sync.set({ defaultBoost: Number(boostSlider.value) });
  });

  if (spatialModeGroup) {
    spatialModeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        setSegmentedActive(spatialModeGroup, val);
        chrome.storage.sync.set({ spatialMode: val });
      });
    });
  }

  spatialDepthSlider.addEventListener('input', () => {
    spatialDepthVal.textContent = `${spatialDepthSlider.value}%`;
  });
  spatialDepthSlider.addEventListener('change', () => {
    chrome.storage.sync.set({ spatialDepth: Number(spatialDepthSlider.value) });
  });

  if (pipPosGroup) {
    pipPosGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        setSegmentedActive(pipPosGroup, val);
        chrome.storage.sync.set({ pipPosition: val });
      });
    });
  }

  if (pipSizeGroup) {
    pipSizeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        setSegmentedActive(pipSizeGroup, val);
        chrome.storage.sync.set({ pipSize: val });
      });
    });
  }

  if (motionPresetGroup) {
    motionPresetGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.val;
        setSegmentedActive(motionPresetGroup, val);
        chrome.storage.sync.set({ motionPreset: val, motionEnabled: val !== 'off' });
        const motionToggle = document.getElementById('motionEnabled');
        if (motionToggle) motionToggle.checked = val !== 'off';
        if (MOT && val !== 'off') {
          MOT.animateEl(btn, { scale: [0.9, 1] }, { enabled: true, preset: val, kind: 'pulse' });
        }
      });
    });
  }

  resetBoundsBtn.addEventListener('click', () => {
    chrome.storage.local.set({ savedPopupBounds: { normal: null, short: null } }, () => {
      resetBoundsBtn.textContent = 'Posisi direset ✓';
      setTimeout(() => {
        resetBoundsBtn.textContent = 'Reset posisi';
      }, 1500);
    });
  });

  resetStatsBtn.addEventListener('click', () => {
    chrome.storage.local.set({ blockedAdsCount: 0 }, () => {
      blockedCountEl.textContent = '0';
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.blockedAdsCount) {
      blockedCountEl.textContent = formatNumber(changes.blockedAdsCount.newValue);
    }
    if (ENT && area === 'local' && changes[ENT.STORAGE_KEY]) {
      adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
      renderEntitlementsUI();
    }
  });

  if (openAdminBtn) {
    openAdminBtn.addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('admin/admin.html') });
    });
  }

  if (startTrialBtn && ENT) {
    startTrialBtn.addEventListener('click', () => {
      adminConfig = ENT.saveAdminConfig(ENT.startTrialInConfig(adminConfig));
      renderEntitlementsUI();
    });
  }

  if (ENT) {
    ENT.loadAdminConfig((cfg) => {
      adminConfig = cfg;
      renderEntitlementsUI();
    });
    setInterval(() => {
      if (adminConfig && adminConfig.plan === 'trial') {
        renderEntitlementsUI();
      }
    }, 1000);
  }

  loadUI();
})();
