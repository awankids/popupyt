(function () {
  'use strict';

  if (window.__ytFloatMediaPro) return;

  const ENT = window.__ytFloatEntitlements;
  let adminConfig = ENT ? ENT.normalizeAdminConfig(ENT.DEFAULT_ADMIN_CONFIG) : null;

  const SPATIAL_PRESETS = {
    off: {
      label: 'Off',
      shortLabel: '🎧',
      subBass: 0,
      voice: 0,
      air: 0,
      center: 0,
      frontWide: 0,
      surround: 0,
      reverb: 0,
      orbit: 0,
      widthX: 1.5
    },
    cinema: {
      label: 'Cinema (Dolby)',
      shortLabel: '🎧 Cinema',
      subBass: 4.5,
      voice: 2.5,
      air: 2.0,
      center: 0.56,
      frontWide: 0.62,
      surround: 0.44,
      reverb: 0.22,
      orbit: 0,
      widthX: 1.85
    },
    music: {
      label: 'Music Concert',
      shortLabel: '🎧 Music',
      subBass: 3.0,
      voice: 0.6,
      air: 3.0,
      center: 0.42,
      frontWide: 0.72,
      surround: 0.34,
      reverb: 0.18,
      orbit: 0,
      widthX: 2.0
    },
    voice: {
      label: 'Voice / Podcast',
      shortLabel: '🎧 Voice',
      subBass: -3.0,
      voice: 5.5,
      air: 1.5,
      center: 0.88,
      frontWide: 0.28,
      surround: 0.08,
      reverb: 0.05,
      orbit: 0,
      widthX: 1.2
    },
    gaming: {
      label: 'Gaming 3D',
      shortLabel: '🎧 3D',
      subBass: 2.5,
      voice: 3.0,
      air: 4.5,
      center: 0.44,
      frontWide: 0.76,
      surround: 0.56,
      reverb: 0.09,
      orbit: 0,
      widthX: 2.2
    },
    '8d': {
      label: '8D Orbit 360°',
      shortLabel: '🎧 8D',
      subBass: 3.0,
      voice: 1.0,
      air: 2.5,
      center: 0,
      frontWide: 0,
      surround: 0,
      reverb: 0.24,
      orbit: 0.92,
      widthX: 2.4
    }
  };

  const SPATIAL_ORDER = ['off', 'cinema', 'music', 'voice', 'gaming', '8d'];

  const DEFAULT_MEDIA_SETTINGS = {
    defaultSpeed: 1.0,
    defaultBoost: 100,
    spatialMode: 'off',
    spatialDepth: 70,
    screenshotAutoDownload: false
  };

  let mediaSettings = { ...DEFAULT_MEDIA_SETTINGS };
  let currentSpeed = 1.0;
  let currentBoost = 100;
  let currentSpatialMode = 'off';
  let currentSpatialDepth = 70;

  function checkEntitlement(featureKey) {
    if (!ENT) return { allowed: true };
    return ENT.canUseFeature(adminConfig, featureKey);
  }

  // WeakMap ensures createMediaElementSource is called at most once per <video>
  const audioNodesMap = new WeakMap();
  let externalActiveVideo = null;
  let activeAudioGraph = null;
  let orbitRafId = null;
  let orbitAngle = 0;
  let orbitLastTs = 0;
  let osdTimer = null;

  function clampSpeed(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 1.0;
    return Math.round(Math.min(4.0, Math.max(0.25, n)) * 100) / 100;
  }

  function clampBoost(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 100;
    return Math.round(Math.min(300, Math.max(100, n)));
  }

  function clampDepth(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 70;
    return Math.round(Math.min(100, Math.max(0, n)));
  }

  function normalizeSpatialMode(mode) {
    const m = String(mode || 'off').toLowerCase();
    return Object.prototype.hasOwnProperty.call(SPATIAL_PRESETS, m) ? m : 'off';
  }

  function formatSpeed(rate) {
    const clean = Number(rate.toFixed(2));
    return `${clean}×`;
  }

  function loadSettings() {
    try {
      chrome.storage.sync.get(DEFAULT_MEDIA_SETTINGS, (res) => {
        mediaSettings = { ...DEFAULT_MEDIA_SETTINGS, ...res };
        currentSpeed = clampSpeed(mediaSettings.defaultSpeed);
        currentBoost = clampBoost(mediaSettings.defaultBoost);
        currentSpatialMode = normalizeSpatialMode(mediaSettings.spatialMode);
        currentSpatialDepth = clampDepth(mediaSettings.spatialDepth);
        enforceEntitlementsOnCurrentState();
        applyToActiveVideo();
      });

      if (ENT) {
        ENT.loadAdminConfig((cfg) => {
          adminConfig = cfg;
          enforceEntitlementsOnCurrentState();
        });
      }

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync') {
          if (changes.defaultSpeed) {
            mediaSettings.defaultSpeed = clampSpeed(changes.defaultSpeed.newValue);
            setSpeed(mediaSettings.defaultSpeed, false);
          }
          if (changes.defaultBoost) {
            mediaSettings.defaultBoost = clampBoost(changes.defaultBoost.newValue);
            setBoost(mediaSettings.defaultBoost, false);
          }
          if (changes.spatialMode) {
            mediaSettings.spatialMode = normalizeSpatialMode(changes.spatialMode.newValue);
            setSpatialMode(mediaSettings.spatialMode, false);
          }
          if (changes.spatialDepth) {
            mediaSettings.spatialDepth = clampDepth(changes.spatialDepth.newValue);
            setSpatialDepth(mediaSettings.spatialDepth, false);
          }
          if (changes.screenshotAutoDownload) {
            mediaSettings.screenshotAutoDownload = Boolean(changes.screenshotAutoDownload.newValue);
          }
        } else if (ENT && area === 'local' && changes[ENT.STORAGE_KEY]) {
          adminConfig = ENT.normalizeAdminConfig(changes[ENT.STORAGE_KEY].newValue);
          enforceEntitlementsOnCurrentState();
        }
      });
    } catch {
      // Fallback to defaults
    }
  }

  function enforceEntitlementsOnCurrentState() {
    if (!checkEntitlement('speed4x').allowed && currentSpeed > 2.0) {
      setSpeed(2.0, false);
    }
    if (!checkEntitlement('volumeBooster').allowed && currentBoost > 100) {
      setBoost(100, false);
    }
    if (!checkEntitlement('spatialAudio').allowed && currentSpatialMode !== 'off') {
      setSpatialMode('off', false);
    }
  }

  function getActiveVideo() {
    if (externalActiveVideo && externalActiveVideo.isConnected) {
      return externalActiveVideo;
    }
    const videos = Array.from(document.querySelectorAll('video'));
    const playing = videos.find((v) => !v.paused && !v.ended && v.readyState >= 1);
    if (playing) return playing;
    return document.querySelector('#movie_player video.html5-main-video') || videos[0] || null;
  }

  function setExternalVideo(videoEl) {
    externalActiveVideo = videoEl || null;
  }

  function showOsd(text) {
    const player = document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    if (!player) return;

    let osd = player.querySelector('.ytf-media-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.className = 'ytf-media-osd';
      osd.style.cssText = [
        'position:absolute',
        'top:16%',
        'left:50%',
        'transform:translateX(-50%)',
        'padding:7px 14px',
        'border-radius:999px',
        'background:rgba(12,14,22,0.86)',
        'backdrop-filter:blur(10px)',
        'color:#fff',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'font-size:13px',
        'font-weight:600',
        'letter-spacing:0.01em',
        'z-index:99999',
        'pointer-events:none',
        'opacity:0',
        'transition:opacity 0.16s ease'
      ].join(';');
      player.appendChild(osd);
    }

    osd.textContent = text;
    osd.style.opacity = '1';
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.style.opacity = '0';
    }, 1600);
  }

  // --- Procedural Warm Cinema Stereo Impulse Response ---
  function createCinemaRoomImpulse(ctx, durationSec = 1.35, decay = 3.4) {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, sampleRate);

    // Deterministic lightweight PRNG for consistent warm acoustics
    let seed = 133742;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return (seed / 4294967296) * 2 - 1;
    };

    // Subtle early reflections (cinema walls)
    const earlyTaps = [
      { ms: 11, l: 0.42, r: 0.18 },
      { ms: 19, l: 0.22, r: 0.44 },
      { ms: 29, l: 0.3, r: 0.26 },
      { ms: 41, l: 0.18, r: 0.28 }
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lpState = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // One-pole lowpass smoothing so tail feels warm, never harsh/metallic
        const white = rand();
        lpState = lpState * 0.68 + white * 0.32;
        data[i] = lpState * env * 0.48;
      }

      for (const tap of earlyTaps) {
        const idx = Math.floor((tap.ms / 1000) * sampleRate);
        if (idx < length) {
          data[idx] += ch === 0 ? tap.l : tap.r;
        }
      }
    }

    return impulse;
  }

  function createHrtfPanner(ctx, x, y, z) {
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1;
    panner.maxDistance = 20;
    panner.rolloffFactor = 0.6;
    panner.positionX.setValueAtTime(x, ctx.currentTime);
    panner.positionY.setValueAtTime(y, ctx.currentTime);
    panner.positionZ.setValueAtTime(z, ctx.currentTime);
    return panner;
  }

  // --- Full Multi-Stage Web Audio DSP Graph (Booster + Dolby-Style Spatial HRTF) ---
  function ensureAudioGraph(video) {
    if (!video) return null;
    if (audioNodesMap.has(video)) {
      activeAudioGraph = audioNodesMap.get(video);
      return activeAudioGraph;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(video);

      // Master output bus: spatialBus/dry -> boostGain -> protective limiter -> destination
      const mixBus = ctx.createGain();
      mixBus.gain.setValueAtTime(1.0, ctx.currentTime);

      const boostGain = ctx.createGain();
      boostGain.gain.setValueAtTime(currentBoost / 100, ctx.currentTime);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-5, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.15, ctx.currentTime);

      mixBus.connect(boostGain);
      boostGain.connect(compressor);
      compressor.connect(ctx.destination);

      // 1. Direct Stereo Dry Path (100% lossless bypass when spatialMode === 'off')
      const dryGain = ctx.createGain();
      dryGain.gain.setValueAtTime(1.0, ctx.currentTime);
      source.connect(dryGain);
      dryGain.connect(mixBus);

      // 2. Dolby-Style 3-Band Tone Shaping Stage
      const eqSubBass = ctx.createBiquadFilter();
      eqSubBass.type = 'lowshelf';
      eqSubBass.frequency.setValueAtTime(65, ctx.currentTime);
      eqSubBass.gain.setValueAtTime(0, ctx.currentTime);

      const eqVoice = ctx.createBiquadFilter();
      eqVoice.type = 'peaking';
      eqVoice.frequency.setValueAtTime(2800, ctx.currentTime);
      eqVoice.Q.setValueAtTime(1.1, ctx.currentTime);
      eqVoice.gain.setValueAtTime(0, ctx.currentTime);

      const eqAir = ctx.createBiquadFilter();
      eqAir.type = 'highshelf';
      eqAir.frequency.setValueAtTime(11000, ctx.currentTime);
      eqAir.gain.setValueAtTime(0, ctx.currentTime);

      source.connect(eqSubBass);
      eqSubBass.connect(eqVoice);
      eqVoice.connect(eqAir);

      // Spatial Wet Master
      const spatialMaster = ctx.createGain();
      spatialMaster.gain.setValueAtTime(0, ctx.currentTime);
      spatialMaster.connect(mixBus);

      // 3. Channel Splitter for Mid/Side Virtual Surround Matrix
      const splitter = ctx.createChannelSplitter(2);
      eqAir.connect(splitter);

      // Center Dialog Channel: (L + R) * 0.5 -> Front Center HRTF
      const centerSum = ctx.createGain();
      centerSum.gain.setValueAtTime(0.5, ctx.currentTime);
      splitter.connect(centerSum, 0);
      splitter.connect(centerSum, 1);

      const centerGain = ctx.createGain();
      centerGain.gain.setValueAtTime(0, ctx.currentTime);
      const pannerCenter = createHrtfPanner(ctx, 0, 0.12, -1.5);
      centerSum.connect(centerGain);
      centerGain.connect(pannerCenter);
      pannerCenter.connect(spatialMaster);

      // Wide Front Left & Right HRTF Speakers
      const frontLeftGain = ctx.createGain();
      const frontRightGain = ctx.createGain();
      frontLeftGain.gain.setValueAtTime(0, ctx.currentTime);
      frontRightGain.gain.setValueAtTime(0, ctx.currentTime);
      const pannerFL = createHrtfPanner(ctx, -1.8, 0.08, -0.75);
      const pannerFR = createHrtfPanner(ctx, 1.8, 0.08, -0.75);

      splitter.connect(frontLeftGain, 0);
      frontLeftGain.connect(pannerFL);
      pannerFL.connect(spatialMaster);

      splitter.connect(frontRightGain, 1);
      frontRightGain.connect(pannerFR);
      pannerFR.connect(spatialMaster);

      // Rear Surround Side Diffuser: (L - R) -> Delay 11ms -> LPF 7.5kHz -> Rear-Left HRTF
      //                              (R - L) -> Delay 15ms -> LPF 7.5kHz -> Rear-Right HRTF
      const invR = ctx.createGain();
      invR.gain.setValueAtTime(-1, ctx.currentTime);
      splitter.connect(invR, 1);

      const invL = ctx.createGain();
      invL.gain.setValueAtTime(-1, ctx.currentTime);
      splitter.connect(invL, 0);

      const diffL = ctx.createGain();
      diffL.gain.setValueAtTime(0.5, ctx.currentTime);
      splitter.connect(diffL, 0);
      invR.connect(diffL);

      const diffR = ctx.createGain();
      diffR.gain.setValueAtTime(0.5, ctx.currentTime);
      splitter.connect(diffR, 1);
      invL.connect(diffR);

      const delaySL = ctx.createDelay(0.05);
      delaySL.delayTime.setValueAtTime(0.011, ctx.currentTime);
      const delaySR = ctx.createDelay(0.05);
      delaySR.delayTime.setValueAtTime(0.015, ctx.currentTime);

      const surroundLpfL = ctx.createBiquadFilter();
      surroundLpfL.type = 'lowpass';
      surroundLpfL.frequency.setValueAtTime(7500, ctx.currentTime);

      const surroundLpfR = ctx.createBiquadFilter();
      surroundLpfR.type = 'lowpass';
      surroundLpfR.frequency.setValueAtTime(7500, ctx.currentTime);

      const surroundGainL = ctx.createGain();
      const surroundGainR = ctx.createGain();
      surroundGainL.gain.setValueAtTime(0, ctx.currentTime);
      surroundGainR.gain.setValueAtTime(0, ctx.currentTime);

      const pannerSL = createHrtfPanner(ctx, -2.0, 0.35, 1.15);
      const pannerSR = createHrtfPanner(ctx, 2.0, 0.35, 1.15);

      diffL.connect(delaySL);
      delaySL.connect(surroundLpfL);
      surroundLpfL.connect(surroundGainL);
      surroundGainL.connect(pannerSL);
      pannerSL.connect(spatialMaster);

      diffR.connect(delaySR);
      delaySR.connect(surroundLpfR);
      surroundLpfR.connect(surroundGainR);
      surroundGainR.connect(pannerSR);
      pannerSR.connect(spatialMaster);

      // 4. Cinema Room Acoustics Convolver (High-passed at 220Hz so bass stays tight)
      const reverbHpf = ctx.createBiquadFilter();
      reverbHpf.type = 'highpass';
      reverbHpf.frequency.setValueAtTime(220, ctx.currentTime);

      const convolver = ctx.createConvolver();
      convolver.buffer = createCinemaRoomImpulse(ctx, 1.35, 3.4);

      const reverbGain = ctx.createGain();
      reverbGain.gain.setValueAtTime(0, ctx.currentTime);

      eqAir.connect(reverbHpf);
      reverbHpf.connect(convolver);
      convolver.connect(reverbGain);
      reverbGain.connect(spatialMaster);

      // 5. 8D 360° Orbit HRTF Panner
      const orbitGain = ctx.createGain();
      orbitGain.gain.setValueAtTime(0, ctx.currentTime);
      const pannerOrbit = createHrtfPanner(ctx, 0, 0.15, -2.2);
      eqAir.connect(orbitGain);
      orbitGain.connect(pannerOrbit);
      pannerOrbit.connect(spatialMaster);

      const graph = {
        ctx,
        source,
        dryGain,
        spatialMaster,
        boostGain,
        compressor,
        eqSubBass,
        eqVoice,
        eqAir,
        centerGain,
        frontLeftGain,
        frontRightGain,
        pannerFL,
        pannerFR,
        surroundGainL,
        surroundGainR,
        reverbGain,
        orbitGain,
        pannerOrbit
      };

      audioNodesMap.set(video, graph);
      activeAudioGraph = graph;
      return graph;
    } catch {
      return null;
    }
  }

  function startOrbitLoop() {
    if (orbitRafId !== null) return;
    orbitLastTs = performance.now();

    function step(ts) {
      if (currentSpatialMode !== '8d' || !activeAudioGraph) {
        orbitRafId = null;
        return;
      }
      const dt = Math.min(0.1, (ts - orbitLastTs) / 1000);
      orbitLastTs = ts;
      orbitAngle = (orbitAngle + dt * 0.45) % (Math.PI * 2);

      const radius = 1.6 + (currentSpatialDepth / 100) * 1.1;
      const x = Math.sin(orbitAngle) * radius;
      const z = -Math.cos(orbitAngle) * radius;
      const y = Math.sin(orbitAngle * 2) * 0.35;

      try {
        const { ctx, pannerOrbit } = activeAudioGraph;
        pannerOrbit.positionX.setTargetAtTime(x, ctx.currentTime, 0.04);
        pannerOrbit.positionY.setTargetAtTime(y, ctx.currentTime, 0.04);
        pannerOrbit.positionZ.setTargetAtTime(z, ctx.currentTime, 0.04);
      } catch {
        // Ignore
      }

      orbitRafId = requestAnimationFrame(step);
    }

    orbitRafId = requestAnimationFrame(step);
  }

  function stopOrbitLoop() {
    if (orbitRafId !== null) {
      cancelAnimationFrame(orbitRafId);
      orbitRafId = null;
    }
  }

  function applySpatialParameters(graph) {
    if (!graph) return;
    const { ctx } = graph;
    const now = ctx.currentTime;
    const tau = 0.04;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const preset = SPATIAL_PRESETS[currentSpatialMode] || SPATIAL_PRESETS.off;
    const depth = currentSpatialMode === 'off' ? 0 : clampDepth(currentSpatialDepth) / 100;

    // Smooth wet/dry crossfade
    const dryLevel = currentSpatialMode === 'off' ? 1.0 : Math.max(0.12, 1.0 - depth * 0.88);
    const wetLevel = currentSpatialMode === 'off' ? 0.0 : depth;

    graph.dryGain.gain.setTargetAtTime(dryLevel, now, tau);
    graph.spatialMaster.gain.setTargetAtTime(wetLevel, now, tau);

    // 3-Band EQ scaled by depth
    graph.eqSubBass.gain.setTargetAtTime(preset.subBass * depth, now, tau);
    graph.eqVoice.gain.setTargetAtTime(preset.voice * depth, now, tau);
    graph.eqAir.gain.setTargetAtTime(preset.air * depth, now, tau);

    // Virtual Speaker Gains & Width
    graph.centerGain.gain.setTargetAtTime(preset.center, now, tau);
    graph.frontLeftGain.gain.setTargetAtTime(preset.frontWide, now, tau);
    graph.frontRightGain.gain.setTargetAtTime(preset.frontWide, now, tau);
    graph.pannerFL.positionX.setTargetAtTime(-preset.widthX, now, tau);
    graph.pannerFR.positionX.setTargetAtTime(preset.widthX, now, tau);

    graph.surroundGainL.gain.setTargetAtTime(preset.surround, now, tau);
    graph.surroundGainR.gain.setTargetAtTime(preset.surround, now, tau);
    graph.reverbGain.gain.setTargetAtTime(preset.reverb, now, tau);
    graph.orbitGain.gain.setTargetAtTime(preset.orbit, now, tau);

    if (currentSpatialMode === '8d' && depth > 0) {
      startOrbitLoop();
    } else {
      stopOrbitLoop();
    }
  }

  function setSpatialMode(mode, showFeedback = true) {
    let target = normalizeSpatialMode(mode);
    let locked = false;

    if (target !== 'off') {
      const check = checkEntitlement('spatialAudio');
      if (!check.allowed) {
        target = 'off';
        locked = true;
        if (showFeedback && ENT) {
          showOsd(ENT.getLockedReasonText(check, 'Spatial Audio 3D'));
        }
      }
    }

    currentSpatialMode = target;
    const video = getActiveVideo();

    if (video && (currentSpatialMode !== 'off' || audioNodesMap.has(video))) {
      const graph = ensureAudioGraph(video);
      if (graph) {
        applySpatialParameters(graph);
      }
    } else if (currentSpatialMode === 'off') {
      stopOrbitLoop();
    }

    updateInjectedControls();
    if (showFeedback && !locked) {
      const label = SPATIAL_PRESETS[currentSpatialMode]?.label || 'Off';
      showOsd(`Spatial Audio: ${label}${currentSpatialMode !== 'off' ? ` (${currentSpatialDepth}%)` : ''}`);
    }
    return currentSpatialMode;
  }

  function setSpatialDepth(percent, showFeedback = true) {
    currentSpatialDepth = clampDepth(percent);
    const video = getActiveVideo();

    if (video && currentSpatialMode !== 'off') {
      const graph = ensureAudioGraph(video);
      if (graph) {
        applySpatialParameters(graph);
      }
    }

    updateInjectedControls();
    if (showFeedback && currentSpatialMode !== 'off') {
      showOsd(`Spatial Depth: ${currentSpatialDepth}%`);
    }
    return currentSpatialDepth;
  }

  // --- Volume Booster (100% - 300%) ---
  function setBoost(percent, showFeedback = true) {
    let target = clampBoost(percent);
    let locked = false;

    if (target > 100) {
      const check = checkEntitlement('volumeBooster');
      if (!check.allowed) {
        target = 100;
        locked = true;
        if (showFeedback && ENT) {
          showOsd(ENT.getLockedReasonText(check, 'Volume Booster 300%'));
        }
      }
    }

    currentBoost = target;
    const video = getActiveVideo();

    if (video && (currentBoost > 100 || audioNodesMap.has(video))) {
      const graph = ensureAudioGraph(video);
      if (graph) {
        if (graph.ctx.state === 'suspended') {
          graph.ctx.resume().catch(() => {});
        }
        graph.boostGain.gain.setTargetAtTime(currentBoost / 100, graph.ctx.currentTime, 0.03);
      }
    }

    updateInjectedControls();
    if (showFeedback && !locked) {
      showOsd(`Boost Audio: ${currentBoost}%`);
    }
    return currentBoost;
  }

  // --- Precision Speed Control (0.25x - 4.0x) ---
  function setSpeed(rate, showFeedback = true) {
    let target = clampSpeed(rate);
    let hitSpeedLock = false;
    if (target > 2.0) {
      const check = checkEntitlement('speed4x');
      if (!check.allowed) {
        target = 2.0;
        hitSpeedLock = true;
        if (showFeedback && ENT) {
          showOsd(ENT.getLockedReasonText(check, 'Speed hingga 4×'));
        }
      }
    }
    currentSpeed = target;
    const video = getActiveVideo();
    if (video) {
      try {
        video.playbackRate = currentSpeed;
      } catch {
        // Ignore unsupported rates
      }
    }

    updateInjectedControls();
    if (showFeedback && !hitSpeedLock) {
      showOsd(`Kecepatan: ${formatSpeed(currentSpeed)}`);
    }
    return currentSpeed;
  }

  function applyToActiveVideo() {
    const video = getActiveVideo();
    if (!video) return;
    if (Math.abs((video.playbackRate || 1) - currentSpeed) > 0.01) {
      try {
        video.playbackRate = currentSpeed;
      } catch {
        // Ignore
      }
    }
    if (currentBoost > 100) {
      setBoost(currentBoost, false);
    }
    if (currentSpatialMode !== 'off') {
      setSpatialMode(currentSpatialMode, false);
    }
    updateInjectedControls();
  }

  // --- Clean 1-Click Video Screenshot ---
  function formatTimestamp(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}h${pad(m)}m${pad(r)}s` : `${pad(m)}m${pad(r)}s`;
  }

  function sanitizeFilename(name) {
    return (name || 'youtube-frame')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 60);
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function captureScreenshot(options = {}) {
    const check = checkEntitlement('screenshot');
    if (!check.allowed) {
      const msg = ENT ? ENT.getLockedReasonText(check, 'Screenshot 1-Klik') : 'Fitur Pro: Screenshot 1-Klik';
      if (!options.silentOsd) showOsd(msg);
      return { ok: false, message: msg };
    }

    const video = options.video || getActiveVideo();
    if (!video || !video.videoWidth || !video.videoHeight) {
      return { ok: false, message: 'Video belum siap untuk di-screenshot' };
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, message: 'Gagal membuat canvas screenshot' };
    }

    try {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    } catch {
      return { ok: false, message: 'Frame video dilindungi DRM / tidak dapat di-capture' };
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      return { ok: false, message: 'Gagal menghasilkan gambar PNG' };
    }

    const rawTitle =
      options.title ||
      document.querySelector('h1.ytd-watch-metadata yt-formatted-string')?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube\s*$/, '').trim() ||
      'youtube';
    const filename = `${sanitizeFilename(rawTitle)}_${formatTimestamp(video.currentTime)}.png`;
    const resolution = `${canvas.width}×${canvas.height}`;
    const forceDownload = Boolean(options.forceDownload || mediaSettings.screenshotAutoDownload);

    let copiedToClipboard = false;
    if (!options.forceDownload && navigator.clipboard && typeof window.ClipboardItem === 'function') {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        copiedToClipboard = true;
      } catch {
        copiedToClipboard = false;
      }
    }

    if (forceDownload || !copiedToClipboard) {
      triggerDownloadBlob(blob, filename);
    }

    let message = '';
    if (copiedToClipboard && forceDownload) {
      message = `Screenshot ${resolution} tersalin & diunduh!`;
    } else if (copiedToClipboard) {
      message = `Screenshot ${resolution} tersalin ke clipboard!`;
    } else {
      message = `Screenshot ${resolution} diunduh (PNG)`;
    }

    if (!options.silentOsd) {
      showOsd(message);
    }
    return { ok: true, message, resolution, filename, copiedToClipboard };
  }

  // --- In-Player Controls for Regular YouTube Watch Page & Popout Window ---
  function isInsideSameOriginPopup() {
    try {
      return (
        window.self !== window.top &&
        window.top.location.hostname.endsWith('youtube.com') &&
        Boolean(
          window.__ytFloatFrameMode ||
          document.documentElement.classList.contains('ytf-frame-mode') ||
          new URLSearchParams(window.location.search).get('ytf_popup') === '1'
        )
      );
    } catch {
      return false;
    }
  }

  function updateInjectedControls() {
    const speedBtn = document.querySelector('.ytf-mp-speed-btn');
    if (speedBtn) {
      speedBtn.textContent = formatSpeed(currentSpeed);
      speedBtn.style.color = currentSpeed !== 1 ? '#ff6b6b' : '';
    }

    const boostBtn = document.querySelector('.ytf-mp-boost-btn');
    if (boostBtn) {
      boostBtn.textContent = currentBoost > 100 ? `${currentBoost}%` : '🔊+';
      boostBtn.style.color = currentBoost > 100 ? '#ff6b6b' : '';
    }

    const spatialBtn = document.querySelector('.ytf-mp-spatial-btn');
    if (spatialBtn) {
      const preset = SPATIAL_PRESETS[currentSpatialMode] || SPATIAL_PRESETS.off;
      spatialBtn.textContent = preset.shortLabel;
      spatialBtn.style.color = currentSpatialMode !== 'off' ? '#60a5fa' : '';
    }
  }

  function injectWatchPlayerControls() {
    if (isInsideSameOriginPopup()) return;

    const controls = document.querySelector('.ytp-right-controls');
    if (!controls || controls.querySelector('.ytf-mp-wrap')) return;

    const wrap = document.createElement('div');
    wrap.className = 'ytf-mp-wrap';
    wrap.style.cssText = 'display:inline-flex;align-items:center;height:100%;vertical-align:top;gap:2px;margin-right:2px;';

    // Speed Button
    const speedBtn = document.createElement('button');
    speedBtn.className = 'ytp-button ytf-mp-speed-btn';
    speedBtn.title = 'Kecepatan Video (Klik = preset, Scroll = ±0.25×, Shortcut: [ ] \\)';
    speedBtn.style.cssText =
      'width:auto;min-width:34px;padding:0 5px;font-size:12px;font-weight:700;text-align:center;line-height:normal;';
    speedBtn.textContent = formatSpeed(currentSpeed);

    const SPEED_CYCLE = [1, 1.25, 1.5, 2, 2.5, 3, 4, 0.5];
    speedBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = SPEED_CYCLE.findIndex((s) => Math.abs(s - currentSpeed) < 0.05);
      const next = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
      setSpeed(next, true);
    });
    speedBtn.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        setSpeed(currentSpeed + delta, true);
      },
      { passive: false }
    );

    // Spatial Audio 3D Button
    const spatialBtn = document.createElement('button');
    spatialBtn.className = 'ytp-button ytf-mp-spatial-btn';
    spatialBtn.title = 'Spatial Audio 3D ala Dolby (Klik = ganti preset, Shortcut: Alt+D)';
    spatialBtn.style.cssText =
      'width:auto;min-width:32px;padding:0 5px;font-size:11.5px;font-weight:700;text-align:center;line-height:normal;';
    spatialBtn.textContent = (SPATIAL_PRESETS[currentSpatialMode] || SPATIAL_PRESETS.off).shortLabel;
    spatialBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = SPATIAL_ORDER.indexOf(currentSpatialMode);
      const next = SPATIAL_ORDER[(idx + 1) % SPATIAL_ORDER.length];
      setSpatialMode(next, true);
    });

    // Boost Button
    const boostBtn = document.createElement('button');
    boostBtn.className = 'ytp-button ytf-mp-boost-btn';
    boostBtn.title = 'Volume Booster hingga 300% (Klik = preset, Scroll = ±20%)';
    boostBtn.style.cssText =
      'width:auto;min-width:34px;padding:0 5px;font-size:11.5px;font-weight:700;text-align:center;line-height:normal;';
    boostBtn.textContent = currentBoost > 100 ? `${currentBoost}%` : '🔊+';

    const BOOST_CYCLE = [100, 150, 200, 250, 300];
    boostBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = BOOST_CYCLE.findIndex((b) => Math.abs(b - currentBoost) < 15);
      const next = BOOST_CYCLE[(idx + 1) % BOOST_CYCLE.length];
      setBoost(next, true);
    });
    boostBtn.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? 20 : -20;
        setBoost(currentBoost + delta, true);
      },
      { passive: false }
    );

    // Screenshot Button
    const shotBtn = document.createElement('button');
    shotBtn.className = 'ytp-button ytf-mp-shot-btn';
    shotBtn.title = 'Screenshot Frame Bersih 1-Klik (Shift+Klik = Unduh PNG, Shortcut: Alt+S)';
    shotBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:36px;';
    shotBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/>
      </svg>
    `;
    shotBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      captureScreenshot({ forceDownload: e.shiftKey });
    });

    wrap.appendChild(speedBtn);
    wrap.appendChild(spatialBtn);
    wrap.appendChild(boostBtn);
    wrap.appendChild(shotBtn);
    controls.insertBefore(wrap, controls.firstChild);
    updateInjectedControls();
  }

  // Keyboard shortcuts: [ (-0.25x), ] (+0.25x), \ (1.0x), Alt+S (Screenshot), Alt+D (Spatial Audio)
  window.addEventListener('keydown', (e) => {
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.isContentEditable)
    ) {
      return;
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
      const video = getActiveVideo();
      if (video) {
        e.preventDefault();
        captureScreenshot({ forceDownload: e.shiftKey });
      }
      return;
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'd') {
      const video = getActiveVideo();
      if (video) {
        e.preventDefault();
        const idx = SPATIAL_ORDER.indexOf(currentSpatialMode);
        const next = SPATIAL_ORDER[(idx + 1) % SPATIAL_ORDER.length];
        setSpatialMode(next, true);
      }
      return;
    }

    if (e.altKey || e.ctrlKey || e.metaKey) return;

    if (e.key === '[') {
      const video = getActiveVideo();
      if (video) {
        e.preventDefault();
        setSpeed(currentSpeed - 0.25, true);
      }
    } else if (e.key === ']') {
      const video = getActiveVideo();
      if (video) {
        e.preventDefault();
        setSpeed(currentSpeed + 0.25, true);
      }
    } else if (e.key === '\\') {
      const video = getActiveVideo();
      if (video) {
        e.preventDefault();
        setSpeed(1.0, true);
      }
    }
  });

  function init() {
    loadSettings();
    injectWatchPlayerControls();

    const observer = new MutationObserver(() => {
      injectWatchPlayerControls();
    });

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    document.addEventListener('yt-navigate-finish', () => {
      setTimeout(() => {
        applyToActiveVideo();
        injectWatchPlayerControls();
      }, 450);
    });

    document.addEventListener(
      'loadedmetadata',
      (e) => {
        if (e.target instanceof HTMLVideoElement) {
          applyToActiveVideo();
        }
      },
      true
    );
  }

  window.__ytFloatMediaPro = {
    SPATIAL_PRESETS,
    SPATIAL_ORDER,
    setExternalVideo,
    getSpeed: () => currentSpeed,
    setSpeed,
    getBoost: () => currentBoost,
    setBoost,
    getSpatialMode: () => currentSpatialMode,
    setSpatialMode,
    getSpatialDepth: () => currentSpatialDepth,
    setSpatialDepth,
    captureScreenshot,
    getStatus: () => ({
      speed: currentSpeed,
      boost: currentBoost,
      spatialMode: currentSpatialMode,
      spatialDepth: currentSpatialDepth
    })
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
