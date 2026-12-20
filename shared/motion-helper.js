(function (root) {
  'use strict';

  const activeControls = new WeakMap();

  // Apple WWDC "Designing Fluid Interfaces" spring & timing curves:
  // - Default UI uses critically damped springs (bounce: 0, response 0.32–0.4s)
  // - Momentum / flick gestures add subtle bounce (~0.16–0.2) only when velocity preceded it
  const PRESETS = {
    spring: {
      enter: { type: 'spring', bounce: 0, duration: 0.38 },
      exit: { duration: 0.18, ease: [0.32, 0, 0.67, 0] },
      popover: { type: 'spring', bounce: 0, duration: 0.3 },
      snap: { type: 'spring', bounce: 0, duration: 0.4 },
      momentum: { type: 'spring', bounce: 0.16, duration: 0.42 },
      header: { type: 'spring', bounce: 0, duration: 0.3 },
      pulse: { type: 'spring', bounce: 0.18, duration: 0.34 }
    },
    smooth: {
      enter: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
      exit: { duration: 0.19, ease: [0.32, 0, 0.67, 0] },
      popover: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
      snap: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
      momentum: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
      header: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
      pulse: { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
    },
    snappy: {
      enter: { type: 'spring', bounce: 0, duration: 0.26 },
      exit: { duration: 0.12, ease: [0.32, 0, 0.67, 0] },
      popover: { type: 'spring', bounce: 0, duration: 0.22 },
      snap: { type: 'spring', bounce: 0, duration: 0.28 },
      momentum: { type: 'spring', bounce: 0.14, duration: 0.32 },
      header: { type: 'spring', bounce: 0, duration: 0.2 },
      pulse: { type: 'spring', bounce: 0.15, duration: 0.24 }
    }
  };

  function prefersReducedMotion() {
    try {
      return Boolean(
        root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch {
      return false;
    }
  }

  // Apple WWDC exponential momentum projection (px/s -> projected offset px)
  function project(initialVelocity, decelerationRate = 0.994) {
    return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
  }

  // Apple WWDC progressive rubber-banding at soft boundaries
  function rubberband(overshoot, dimension, constant = 0.55) {
    const dim = Math.max(1, Math.abs(dimension));
    return (overshoot * dim * constant) / (dim + constant * Math.abs(overshoot));
  }

  function getMotionApi() {
    return root.Motion && typeof root.Motion.animate === 'function' ? root.Motion : null;
  }

  function applyFinalValues(el, keyframes) {
    if (!el || !keyframes) return;
    const transforms = [];
    for (const [prop, val] of Object.entries(keyframes)) {
      const finalVal = Array.isArray(val) ? val[val.length - 1] : val;
      if (prop === 'x') {
        transforms.push(`translateX(${typeof finalVal === 'number' ? `${finalVal}px` : finalVal})`);
      } else if (prop === 'y') {
        transforms.push(`translateY(${typeof finalVal === 'number' ? `${finalVal}px` : finalVal})`);
      } else if (prop === 'scale') {
        transforms.push(`scale(${finalVal})`);
      } else if (prop === 'opacity') {
        el.style.opacity = String(finalVal);
      } else if (typeof finalVal === 'number' && ['left', 'top', 'width', 'height'].includes(prop)) {
        el.style[prop] = `${finalVal}px`;
      } else {
        el.style[prop] = String(finalVal);
      }
    }
    if (transforms.length > 0) {
      el.style.transform = transforms.join(' ');
    }
  }

  function stopPrevious(el) {
    const prev = activeControls.get(el);
    if (prev && typeof prev.stop === 'function') {
      try {
        prev.stop();
      } catch {
        // Ignore
      }
    }
    activeControls.delete(el);
  }

  function isMotionActive(opts = {}) {
    if (opts.enabled === false) return false;
    if (opts.preset === 'off') return false;
    return Boolean(getMotionApi());
  }

  function getTransition(presetName = 'spring', kind = 'enter') {
    const bucket = PRESETS[presetName] || PRESETS.spring;
    return bucket[kind] || bucket.enter;
  }

  function animateEl(el, keyframes, opts = {}) {
    if (!el) return Promise.resolve();
    stopPrevious(el);

    if (!isMotionActive(opts)) {
      applyFinalValues(el, keyframes);
      return Promise.resolve();
    }

    const M = getMotionApi();

    // Respect OS prefers-reduced-motion: replace spatial springs with crisp opacity cross-fade
    if (prefersReducedMotion()) {
      const reducedKeyframes = {};
      for (const [prop, val] of Object.entries(keyframes)) {
        if (prop === 'opacity') {
          reducedKeyframes.opacity = val;
        } else {
          applyFinalValues(el, { [prop]: val });
        }
      }
      if (!('opacity' in reducedKeyframes)) {
        return Promise.resolve();
      }
      try {
        const controls = M.animate(el, reducedKeyframes, { duration: 0.16, ease: 'easeOut' });
        activeControls.set(el, controls);
        return controls && controls.finished ? controls.finished.catch(() => {}) : Promise.resolve();
      } catch {
        applyFinalValues(el, keyframes);
        return Promise.resolve();
      }
    }

    const baseTransition = opts.transition || getTransition(opts.preset || 'spring', opts.kind || 'enter');
    const transition = opts.velocity !== undefined
      ? { ...baseTransition, velocity: opts.velocity }
      : baseTransition;

    try {
      const controls = M.animate(el, keyframes, transition);
      activeControls.set(el, controls);
      if (controls && controls.finished && typeof controls.finished.then === 'function') {
        return controls.finished.catch(() => {});
      }
      if (controls && typeof controls.then === 'function') {
        return controls.catch(() => {});
      }
    } catch {
      applyFinalValues(el, keyframes);
    }
    return Promise.resolve();
  }

  function animateStagger(elements, keyframes, opts = {}) {
    const list = Array.from(elements || []).filter(Boolean);
    if (list.length === 0) return Promise.resolve();

    if (!isMotionActive(opts) || prefersReducedMotion()) {
      list.forEach((el) => applyFinalValues(el, keyframes));
      return Promise.resolve();
    }

    const M = getMotionApi();
    const base = opts.transition || getTransition(opts.preset || 'spring', opts.kind || 'enter');
    const step = typeof opts.stagger === 'number' ? opts.stagger : 0.04;

    try {
      const delayOpt = typeof M.stagger === 'function' ? M.stagger(step) : 0;
      const controls = M.animate(list, keyframes, { ...base, delay: delayOpt });
      if (controls && controls.finished && typeof controls.finished.then === 'function') {
        return controls.finished.catch(() => {});
      }
      if (controls && typeof controls.then === 'function') {
        return controls.catch(() => {});
      }
    } catch {
      list.forEach((el) => applyFinalValues(el, keyframes));
    }
    return Promise.resolve();
  }

  root.__ytFloatMotion = {
    PRESETS,
    prefersReducedMotion,
    project,
    rubberband,
    isMotionActive,
    getTransition,
    animateEl,
    animateStagger,
    stop: stopPrevious
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
