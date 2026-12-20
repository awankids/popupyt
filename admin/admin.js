(function () {
  'use strict';

  const ENT = window.__ytFloatEntitlements;
  const MOT = window.__ytFloatMotion;
  if (!ENT) return;

  let config = ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG);
  let pinUnlocked = false;
  let saveFlashTimer = null;

  const pinOverlay = document.getElementById('pin-overlay');
  const pinForm = document.getElementById('pin-form');
  const pinInput = document.getElementById('pin-input');
  const pinError = document.getElementById('pin-error');
  const lockNowBtn = document.getElementById('btn-lock-now');

  const liveStatusBadge = document.getElementById('live-status-badge');
  const saveIndicator = document.getElementById('save-indicator');

  const proEnabledEl = document.getElementById('proEnabled');
  const trialEnabledEl = document.getElementById('trialEnabled');
  const trialDaysEl = document.getElementById('trialDurationDays');
  const trialMinsEl = document.getElementById('trialDurationMinutes');
  const trialCountdownEl = document.getElementById('trial-countdown');
  const trialMetaEl = document.getElementById('trial-meta');

  const featureSummaryEl = document.getElementById('feature-summary');
  const featureTableEl = document.getElementById('feature-table');

  const adminPinEnabledEl = document.getElementById('adminPinEnabled');
  const adminPinInputEl = document.getElementById('adminPinInput');

  function flashSaved(text = 'Tersimpan otomatis ✓') {
    saveIndicator.textContent = text;
    saveIndicator.classList.add('saved');
    clearTimeout(saveFlashTimer);
    saveFlashTimer = setTimeout(() => {
      saveIndicator.classList.remove('saved');
      saveIndicator.textContent = 'Sinkron aktif';
    }, 1500);
  }

  function persist(nextCfg, message) {
    config = ENT.saveAdminConfig(nextCfg);
    render();
    flashSaved(message || 'Tersimpan otomatis ✓');
  }

  function syncPinGate() {
    const needsLock = Boolean(config.adminPinEnabled && !pinUnlocked);
    pinOverlay.hidden = !needsLock;
    lockNowBtn.hidden = !config.adminPinEnabled;
    if (needsLock) {
      pinInput.value = '';
      pinError.textContent = '';
      setTimeout(() => pinInput.focus(), 50);
    }
  }

  function renderTopStatus() {
    const status = ENT.getPlanStatus(config);
    liveStatusBadge.className = 'live-status';

    if (status.proDisabledGlobally) {
      liveStatusBadge.classList.add('disabled');
      liveStatusBadge.textContent = 'PRO DINONAKTIFKAN';
    } else if (status.effectivePlan === 'pro') {
      liveStatusBadge.textContent = 'PRO AKTIF';
    } else if (status.effectivePlan === 'trial') {
      liveStatusBadge.classList.add('trial');
      liveStatusBadge.textContent = `TRIAL AKTIF • ${ENT.formatRemainingTime(status.trialRemainingMs)}`;
    } else if (status.trialExpired) {
      liveStatusBadge.classList.add('free');
      liveStatusBadge.textContent = 'TRIAL EXPIRED (FREE)';
    } else {
      liveStatusBadge.classList.add('free');
      liveStatusBadge.textContent = 'MODE FREE';
    }
  }

  function renderTrialBox() {
    const status = ENT.getPlanStatus(config);
    if (status.trialActive) {
      trialCountdownEl.textContent = `Sisa ${ENT.formatRemainingTime(status.trialRemainingMs)}`;
      trialCountdownEl.style.color = '#fcd34d';
      const endDate = new Date(config.trialEndsAt);
      trialMetaEl.textContent = `Berakhir pada: ${endDate.toLocaleString('id-ID')}`;
    } else if (status.trialExpired) {
      trialCountdownEl.textContent = 'Masa Trial Berakhir (Expired)';
      trialCountdownEl.style.color = '#fca5a5';
      const endDate = config.trialEndsAt ? new Date(config.trialEndsAt).toLocaleString('id-ID') : '-';
      trialMetaEl.textContent = `Berakhir pada: ${endDate}`;
    } else if (config.trialUsed) {
      trialCountdownEl.textContent = 'Trial Pernah Dipakai';
      trialCountdownEl.style.color = '#cbd5e1';
      trialMetaEl.textContent = 'Klik "Reset" agar user bisa memulai trial lagi.';
    } else {
      trialCountdownEl.textContent = 'Belum Dimulai';
      trialCountdownEl.style.color = '#94a3b8';
      const labelDur =
        config.trialDurationMinutes > 0
          ? `${config.trialDurationMinutes} menit (mode tes cepat)`
          : `${config.trialDurationDays} hari`;
      trialMetaEl.textContent = `Durasi disiapkan: ${labelDur}`;
    }
  }

  function renderFeatureTable() {
    featureTableEl.innerHTML = '';

    let openCount = 0;
    let proCount = 0;

    for (const item of ENT.FEATURE_CATALOG) {
      const featCfg = config.features[item.key];
      const check = ENT.canUseFeature(config, item.key);
      if (check.allowed) openCount += 1;
      if (featCfg.tier === 'pro') proCount += 1;

      const row = document.createElement('div');
      row.className = 'feat-row';

      let badgeClass = 'open';
      let badgeLabel = 'Terbuka';
      if (!featCfg.enabled) {
        badgeClass = 'off';
        badgeLabel = 'Nonaktif';
      } else if (!check.allowed) {
        badgeClass = 'locked';
        badgeLabel = 'Terkunci (PRO)';
      }

      row.innerHTML = `
        <div class="feat-info">
          <div class="feat-title-line">
            <span class="feat-name">${item.name}</span>
            <span class="feat-cat">${item.category}</span>
          </div>
          <div class="feat-desc">${item.description}</div>
        </div>
        <div class="tier-seg" role="group" aria-label="Tier fitur ${item.name}">
          <button type="button" class="tier-btn free ${featCfg.tier === 'free' ? 'active' : ''}" data-tier="free">FREE</button>
          <button type="button" class="tier-btn pro ${featCfg.tier === 'pro' ? 'active' : ''}" data-tier="pro">PRO</button>
        </div>
        <span class="access-badge ${badgeClass}">${badgeLabel}</span>
        <input type="checkbox" class="toggle" ${featCfg.enabled ? 'checked' : ''} title="Aktifkan / Nonaktifkan fitur ini" />
      `;

      const freeBtn = row.querySelector('[data-tier="free"]');
      const proBtn = row.querySelector('[data-tier="pro"]');
      const toggleEl = row.querySelector('.toggle');

      freeBtn.addEventListener('click', () => {
        const next = ENT.normalizeAdminConfig(config);
        next.features[item.key].tier = 'free';
        persist(next, `${item.name} → FREE`);
      });

      proBtn.addEventListener('click', () => {
        const next = ENT.normalizeAdminConfig(config);
        next.features[item.key].tier = 'pro';
        persist(next, `${item.name} → PRO`);
      });

      toggleEl.addEventListener('change', () => {
        const next = ENT.normalizeAdminConfig(config);
        next.features[item.key].enabled = toggleEl.checked;
        persist(next, `${item.name}: ${toggleEl.checked ? 'Aktif' : 'Nonaktif'}`);
      });

      featureTableEl.appendChild(row);
    }

    featureSummaryEl.textContent = `(${openCount}/${ENT.FEATURE_CATALOG.length} terbuka saat ini • ${proCount} bertier PRO)`;
  }

  function render() {
    proEnabledEl.checked = Boolean(config.proEnabled);
    trialEnabledEl.checked = Boolean(config.trialEnabled);
    trialDaysEl.value = String(config.trialDurationDays);
    trialMinsEl.value = String(config.trialDurationMinutes);
    adminPinEnabledEl.checked = Boolean(config.adminPinEnabled);
    if (document.activeElement !== adminPinInputEl) {
      adminPinInputEl.value = config.adminPin;
    }

    document.querySelectorAll('#plan-cards .plan-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.plan === config.plan);
    });

    renderTopStatus();
    renderTrialBox();
    renderFeatureTable();
    syncPinGate();
  }

  // --- Event Bindings ---
  pinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (pinInput.value.trim() === config.adminPin) {
      pinUnlocked = true;
      pinError.textContent = '';
      syncPinGate();
    } else {
      pinError.textContent = 'PIN salah. Coba lagi.';
      pinInput.select();
    }
  });

  lockNowBtn.addEventListener('click', () => {
    pinUnlocked = false;
    syncPinGate();
  });

  proEnabledEl.addEventListener('change', () => {
    persist({ ...config, proEnabled: proEnabledEl.checked }, proEnabledEl.checked ? 'Versi Pro diaktifkan' : 'Versi Pro dinonaktifkan');
  });

  document.querySelectorAll('#plan-cards .plan-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPlan = btn.dataset.plan;
      if (nextPlan === 'trial') {
        const status = ENT.getPlanStatus(config);
        if (!status.trialActive) {
          persist(ENT.startTrialInConfig(config), 'Paket diubah ke TRIAL');
          return;
        }
      }
      persist({ ...config, plan: nextPlan }, `Paket aktif: ${nextPlan.toUpperCase()}`);
    });
  });

  trialEnabledEl.addEventListener('change', () => {
    persist({ ...config, trialEnabled: trialEnabledEl.checked });
  });

  trialDaysEl.addEventListener('change', () => {
    const days = Math.max(1, Math.min(365, parseInt(trialDaysEl.value, 10) || 7));
    persist({ ...config, trialDurationDays: days, trialDurationMinutes: 0 }, `Durasi trial: ${days} hari`);
  });

  trialMinsEl.addEventListener('change', () => {
    const mins = Math.max(0, Math.min(1440, parseInt(trialMinsEl.value, 10) || 0));
    persist({ ...config, trialDurationMinutes: mins }, mins > 0 ? `Mode tes trial: ${mins} menit` : 'Kembali ke durasi hari');
  });

  document.querySelectorAll('[data-trial-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const days = Number(btn.dataset.trialDays);
      persist({ ...config, trialDurationDays: days, trialDurationMinutes: 0 }, `Durasi trial: ${days} hari`);
    });
  });

  document.querySelectorAll('[data-trial-mins]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.dataset.trialMins);
      const next = ENT.startTrialInConfig(
        { ...config, trialDurationMinutes: mins },
        mins * 60 * 1000
      );
      persist(next, `Trial tes ${mins} menit dimulai!`);
    });
  });

  document.getElementById('btn-start-trial').addEventListener('click', () => {
    persist(ENT.startTrialInConfig(config), 'Trial dimulai!');
  });

  document.getElementById('btn-extend-trial').addEventListener('click', () => {
    const baseEnd = Math.max(Date.now(), Number(config.trialEndsAt) || Date.now());
    const nextEnd = baseEnd + 7 * 24 * 60 * 60 * 1000;
    persist(
      { ...config, proEnabled: true, plan: 'trial', trialUsed: true, trialEndsAt: nextEnd },
      'Trial diperpanjang +7 hari'
    );
  });

  document.getElementById('btn-expire-trial').addEventListener('click', () => {
    persist(
      {
        ...config,
        plan: 'trial',
        trialUsed: true,
        trialStartedAt: Date.now() - 60000,
        trialEndsAt: Date.now() - 1000
      },
      'Simulasi Trial Expired aktif'
    );
  });

  document.getElementById('btn-reset-trial').addEventListener('click', () => {
    persist(
      {
        ...config,
        plan: config.plan === 'trial' ? 'free' : config.plan,
        trialUsed: false,
        trialStartedAt: null,
        trialEndsAt: null
      },
      'Status trial direset'
    );
  });

  // Feature Presets
  document.getElementById('preset-freemium').addEventListener('click', () => {
    const next = ENT.normalizeAdminConfig(config);
    for (const item of ENT.FEATURE_CATALOG) {
      next.features[item.key].enabled = true;
      next.features[item.key].tier = item.defaultTier;
    }
    persist(next, 'Preset Freemium diterapkan');
  });

  document.getElementById('preset-all-pro').addEventListener('click', () => {
    const next = ENT.normalizeAdminConfig(config);
    for (const item of ENT.FEATURE_CATALOG) {
      next.features[item.key].tier = 'pro';
    }
    persist(next, 'Semua fitur diatur ke PRO');
  });

  document.getElementById('preset-all-free').addEventListener('click', () => {
    const next = ENT.normalizeAdminConfig(config);
    for (const item of ENT.FEATURE_CATALOG) {
      next.features[item.key].tier = 'free';
    }
    persist(next, 'Semua fitur diatur ke FREE');
  });

  document.getElementById('preset-enable-all').addEventListener('click', () => {
    const next = ENT.normalizeAdminConfig(config);
    for (const item of ENT.FEATURE_CATALOG) {
      next.features[item.key].enabled = true;
    }
    persist(next, 'Semua fitur diaktifkan');
  });

  adminPinEnabledEl.addEventListener('change', () => {
    if (adminPinEnabledEl.checked) pinUnlocked = true;
    persist({ ...config, adminPinEnabled: adminPinEnabledEl.checked }, adminPinEnabledEl.checked ? 'PIN Admin diaktifkan' : 'PIN Admin dinonaktifkan');
  });

  document.getElementById('btn-save-pin').addEventListener('click', () => {
    const val = adminPinInputEl.value.trim();
    if (val.length < 3) {
      flashSaved('PIN minimal 3 karakter');
      return;
    }
    persist({ ...config, adminPin: val }, 'PIN Admin diperbarui ✓');
  });

  document.getElementById('btn-reset-all').addEventListener('click', () => {
    pinUnlocked = true;
    persist(ENT.DEFAULT_ADMIN_CONFIG, 'Pengaturan Admin direset ke default');
  });

  // Live sync if storage changes from another tab (e.g. user starts trial from extension popup)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[ENT.STORAGE_KEY]) {
      config = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
      render();
    }
  });

  // Update countdown every second while trial is running
  setInterval(() => {
    if (config.plan === 'trial') {
      renderTopStatus();
      renderTrialBox();
      // Refresh badges when trial ticks over into expired
      const status = ENT.getPlanStatus(config);
      if (status.trialExpired) {
        renderFeatureTable();
      }
    }
  }, 1000);

  ENT.loadAdminConfig((loaded) => {
    config = loaded;
    render();
    if (MOT) {
      chrome.storage.sync.get({ motionEnabled: true, motionPreset: 'spring' }, (mRes) => {
        if (mRes.motionEnabled !== false && mRes.motionPreset !== 'off') {
          MOT.animateStagger(
            document.querySelectorAll('.topbar, .card'),
            { opacity: [0, 1], y: [14, 0], scale: [0.985, 1] },
            { enabled: true, preset: mRes.motionPreset || 'spring', kind: 'enter', stagger: 0.055 }
          );
        }
      });
    }
  });
})();
