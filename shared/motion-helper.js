(function (root) {
  'use strict';

  const activeControls = new WeakMap();

  const PRESETS = {
    spring: {
      enter: { type: 'spring', stiffness: 360, damping: 25, mass: 0.85 },
      exit: { duration: 0.18, ease: [0.4, 0, 1, 1] },
      popover: { type: 'spring', stiffness: 460, damping: 28, mass: 0.7 },
      snap: { type: 'spring', stiffness: 340, damping: 28, mass: 0.85 },
      header: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
      pulse: { type: 'spring', stiffness: 440, damping: 22, mass: 0.7 }
    },
    smooth: {
      enter: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
      exit: { duration: 0.2, ease: [0.4, 0, 1, 1] },
      popover: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
      snap: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
      header: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
      pulse: { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
    },
    snappy: {
      enter: { type: 'spring', stiffness: 540, damping: 34, mass: 0.7 },
      exit: { duration: 0.12, ease: [0.4, 0, 1, 1] },
      popover: { type: 'spring', stiffness: 600, damping: 36, mass: 0.65 },
      snap: { type: 'spring', stiffness: 480, damping: 32, mass: 0.75 },
      header: { duration: 0.15, ease: [0.22, 1, 0.36, 1] },
      pulse: { type: 'spring', stiffness: 560, damping: 30, mass: 0.65 }
    }
  };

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
    const transition = opts.transition || getTransition(opts.preset || 'spring', opts.kind || 'enter');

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

    if (!isMotionActive(opts)) {
      list.forEach((el) => applyFinalValues(el, keyframes));
      return Promise.resolve();
    }

    const M = getMotionApi();
    const base = opts.transition || getTransition(opts.preset || 'spring', opts.kind || 'enter');
    const step = typeof opts.stagger === 'number' ? opts.stagger : 0.045;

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
    isMotionActive,
    getTransition,
    animateEl,
    animateStagger,
    stop: stopPrevious
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
