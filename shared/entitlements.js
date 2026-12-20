(function (root) {
  'use strict';

  const STORAGE_KEY = 'ytfAdminConfig';

  const FEATURE_CATALOG = [
    {
      key: 'dblclickPopup',
      name: 'Double-Click Popup Transparan',
      category: 'Core Popup',
      description: 'Klik 2× thumbnail / Alt+Klik untuk membuka video di popup transparan.',
      defaultTier: 'free'
    },
    {
      key: 'adblock',
      name: 'AdBlock YouTube (3-Lapis)',
      category: 'AdBlock',
      description: 'Blokir iklan jaringan (DNR), pembersih payload, dan auto-skip fallback.',
      defaultTier: 'free'
    },
    {
      key: 'autoHideHeader',
      name: 'Auto-Hide Header (True Frameless)',
      category: 'Popup Pro',
      description: 'Bar header popup otomatis menghilang saat kursor keluar agar 100% frameless.',
      defaultTier: 'pro'
    },
    {
      key: 'rememberBounds',
      name: 'Ingat Posisi, Ukuran & Snap Sudut',
      category: 'Popup Pro',
      description: 'Simpan ukuran/lokasi terakhir popup + tombol cepat S/M/L & Snap sudut.',
      defaultTier: 'pro'
    },
    {
      key: 'volumeBooster',
      name: 'Volume Booster hingga 300%',
      category: 'Media Pro',
      description: 'Tingkatkan suara video hingga 300% menggunakan Web Audio API + limiter.',
      defaultTier: 'pro'
    },
    {
      key: 'spatialAudio',
      name: 'Spatial Audio 3D (Dolby-Style HRTF)',
      category: 'Media Pro',
      description: 'Virtual Surround HRTF, Room Reverb, Dialog Clarity & Preset (Cinema, Music, Voice, Gaming, 8D).',
      defaultTier: 'pro'
    },
    {
      key: 'speed4x',
      name: 'Speed Control hingga 4×',
      category: 'Media Pro',
      description: 'Atur kecepatan pemutaran di atas 2× (hingga 4.0×) di popup & halaman watch.',
      defaultTier: 'pro'
    },
    {
      key: 'screenshot',
      name: 'Screenshot Video 1-Klik',
      category: 'Media Pro',
      description: 'Capture frame video bersih resolusi asli langsung ke clipboard / PNG.',
      defaultTier: 'pro'
    },
    {
      key: 'documentPiP',
      name: 'Document PiP Frameless & Penempatan',
      category: 'Mini Video Pro',
      description: 'Jendela Always-on-Top dengan kontrol lengkap (-10d/+10d, Speed, Booster, Snap).',
      defaultTier: 'pro'
    },
    {
      key: 'minimizePopout',
      name: 'Auto Mini-Video saat Minimize',
      category: 'Mini Video Pro',
      description: 'Otomatis memunculkan jendela mini tersinkronisasi saat Chrome di-minimize.',
      defaultTier: 'pro'
    }
  ];

  function buildDefaultFeatures() {
    const map = {};
    for (const item of FEATURE_CATALOG) {
      map[item.key] = {
        enabled: true,
        tier: item.defaultTier
      };
    }
    return map;
  }

  const DEFAULT_ADMIN_CONFIG = {
    proEnabled: true,
    plan: 'pro', // 'free' | 'trial' | 'pro'
    trialEnabled: true,
    trialDurationDays: 7,
    trialDurationMinutes: 0, // > 0 overrides days for fast testing
    trialStartedAt: null,
    trialEndsAt: null,
    trialUsed: false,
    adminPinEnabled: false,
    adminPin: '1234',
    features: buildDefaultFeatures()
  };

  function normalizeAdminConfig(raw) {
    const base = {
      ...DEFAULT_ADMIN_CONFIG,
      ...(raw && typeof raw === 'object' ? raw : {}),
      features: buildDefaultFeatures()
    };

    if (raw && raw.features && typeof raw.features === 'object') {
      for (const item of FEATURE_CATALOG) {
        const incoming = raw.features[item.key];
        if (incoming && typeof incoming === 'object') {
          base.features[item.key] = {
            enabled: incoming.enabled !== false,
            tier: incoming.tier === 'free' ? 'free' : 'pro'
          };
        }
      }
    }

    if (!['free', 'trial', 'pro'].includes(base.plan)) {
      base.plan = 'free';
    }
    base.proEnabled = base.proEnabled !== false;
    base.trialEnabled = base.trialEnabled !== false;
    base.trialDurationDays = Math.max(1, Math.min(365, Number(base.trialDurationDays) || 7));
    base.trialDurationMinutes = Math.max(0, Math.min(1440, Number(base.trialDurationMinutes) || 0));
    base.adminPinEnabled = Boolean(base.adminPinEnabled);
    base.adminPin = typeof base.adminPin === 'string' && base.adminPin.trim() ? base.adminPin.trim() : '1234';
    return base;
  }

  function getPlanStatus(config, now = Date.now()) {
    const cfg = normalizeAdminConfig(config);

    if (!cfg.proEnabled) {
      return {
        effectivePlan: 'free',
        hasProAccess: false,
        proDisabledGlobally: true,
        trialActive: false,
        trialExpired: false,
        trialRemainingMs: 0,
        canStartTrial: false
      };
    }

    if (cfg.plan === 'pro') {
      return {
        effectivePlan: 'pro',
        hasProAccess: true,
        proDisabledGlobally: false,
        trialActive: false,
        trialExpired: false,
        trialRemainingMs: 0,
        canStartTrial: false
      };
    }

    if (cfg.plan === 'trial') {
      const endsAt = Number(cfg.trialEndsAt) || 0;
      const remaining = endsAt - now;
      if (remaining > 0) {
        return {
          effectivePlan: 'trial',
          hasProAccess: true,
          proDisabledGlobally: false,
          trialActive: true,
          trialExpired: false,
          trialRemainingMs: remaining,
          canStartTrial: false
        };
      }
      return {
        effectivePlan: 'free',
        hasProAccess: false,
        proDisabledGlobally: false,
        trialActive: false,
        trialExpired: true,
        trialRemainingMs: 0,
        canStartTrial: false
      };
    }

    return {
      effectivePlan: 'free',
      hasProAccess: false,
      proDisabledGlobally: false,
      trialActive: false,
      trialExpired: Boolean(cfg.trialUsed && cfg.trialEndsAt && now >= cfg.trialEndsAt),
      trialRemainingMs: 0,
      canStartTrial: Boolean(cfg.trialEnabled && !cfg.trialUsed)
    };
  }

  function canUseFeature(config, featureKey, now = Date.now()) {
    const cfg = normalizeAdminConfig(config);
    const feat = cfg.features[featureKey];
    if (!feat) {
      return { allowed: true, reason: 'unknown', tier: 'free', enabled: true };
    }

    if (!feat.enabled) {
      return { allowed: false, reason: 'disabled_by_admin', tier: feat.tier, enabled: false };
    }

    if (feat.tier === 'free') {
      return { allowed: true, reason: 'free', tier: 'free', enabled: true };
    }

    const status = getPlanStatus(cfg, now);
    if (status.hasProAccess) {
      return { allowed: true, reason: status.effectivePlan, tier: 'pro', enabled: true };
    }

    const reason = status.proDisabledGlobally
      ? 'pro_disabled'
      : status.trialExpired
        ? 'trial_expired'
        : 'requires_pro';

    return { allowed: false, reason, tier: 'pro', enabled: true };
  }

  function formatRemainingTime(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;

    if (days > 0) return `${days}h ${hours}j ${mins}m`;
    if (hours > 0) return `${hours}j ${mins}m ${secs}d`;
    if (mins > 0) return `${mins}m ${secs}d`;
    return `${secs} detik`;
  }

  function getLockedReasonText(result, featureLabel) {
    const name = featureLabel || 'Fitur ini';
    if (!result || result.allowed) return '';
    if (result.reason === 'disabled_by_admin') {
      return `${name} dinonaktifkan oleh Admin`;
    }
    if (result.reason === 'pro_disabled') {
      return `Versi Pro sedang dinonaktifkan di Admin Panel`;
    }
    if (result.reason === 'trial_expired') {
      return `Masa Trial berakhir — aktifkan Pro untuk ${name}`;
    }
    return `🔒 Fitur Pro: ${name}`;
  }

  function loadAdminConfig(callback) {
    try {
      chrome.storage.local.get({ [STORAGE_KEY]: DEFAULT_ADMIN_CONFIG }, (res) => {
        callback(normalizeAdminConfig(res[STORAGE_KEY]));
      });
    } catch {
      callback(normalizeAdminConfig(DEFAULT_ADMIN_CONFIG));
    }
  }

  function saveAdminConfig(config, callback) {
    const normalized = normalizeAdminConfig(config);
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: normalized }, () => {
        if (typeof callback === 'function') callback(normalized);
      });
    } catch {
      if (typeof callback === 'function') callback(normalized);
    }
    return normalized;
  }

  function startTrialInConfig(config, customDurationMs) {
    const cfg = normalizeAdminConfig(config);
    const now = Date.now();
    const durationMs =
      typeof customDurationMs === 'number' && customDurationMs > 0
        ? customDurationMs
        : cfg.trialDurationMinutes > 0
          ? cfg.trialDurationMinutes * 60 * 1000
          : cfg.trialDurationDays * 24 * 60 * 60 * 1000;

    return normalizeAdminConfig({
      ...cfg,
      proEnabled: true,
      plan: 'trial',
      trialUsed: true,
      trialStartedAt: now,
      trialEndsAt: now + durationMs
    });
  }

  root.__ytFloatEntitlements = {
    STORAGE_KEY,
    FEATURE_CATALOG,
    DEFAULT_ADMIN_CONFIG,
    normalizeAdminConfig,
    getPlanStatus,
    canUseFeature,
    formatRemainingTime,
    getLockedReasonText,
    loadAdminConfig,
    saveAdminConfig,
    startTrialInConfig
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
