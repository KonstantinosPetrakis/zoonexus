export interface PromoClockBridge {
  enterSteppedMode: () => void;
  advanceMs: (dtMs: number) => void;
  syncCssAnimations: () => void;
  getNowMs: () => number;
}

declare global {
  interface Window {
    __PROMO_CLOCK__?: PromoClockBridge;
  }
}

/**
 * Injected via Playwright `page.addInitScript` before any bundle loads.
 * Starts in realtime passthrough so asset preloading runs at full speed,
 * then locks `performance.now`, `Date.now`, timers, and CSS animations
 * onto a deterministic per-frame clock during capture.
 */
export const VIRTUAL_CLOCK_INIT_SCRIPT = `(() => {
  const realPerfNow = performance.now.bind(performance);
  const realDateNow = Date.now.bind(Date);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);

  let stepped = false;
  let virtualPerfMs = 0;
  let epochOffsetMs = realDateNow() - realPerfNow();
  let nextTimerId = 100000;
  const timers = new Map();
  const animStartBase = new WeakMap();

  performance.now = () => (stepped ? virtualPerfMs : realPerfNow());
  Date.now = () => (stepped ? Math.round(epochOffsetMs + virtualPerfMs) : realDateNow());

  window.setTimeout = (handler, delay = 0, ...args) => {
    if (!stepped) return realSetTimeout(handler, delay, ...args);
    const id = nextTimerId++;
    timers.set(id, {
      handler,
      args,
      triggerAt: virtualPerfMs + Math.max(0, Number(delay) || 0),
      intervalMs: null,
    });
    return id;
  };

  window.clearTimeout = (id) => {
    if (timers.has(id)) {
      timers.delete(id);
      return;
    }
    realClearTimeout(id);
  };

  window.setInterval = (handler, delay = 0, ...args) => {
    if (!stepped) return realSetInterval(handler, delay, ...args);
    const id = nextTimerId++;
    const intervalMs = Math.max(1, Number(delay) || 1);
    timers.set(id, {
      handler,
      args,
      triggerAt: virtualPerfMs + intervalMs,
      intervalMs,
    });
    return id;
  };

  window.clearInterval = (id) => {
    if (timers.has(id)) {
      timers.delete(id);
      return;
    }
    realClearInterval(id);
  };

  function flushTimers() {
    for (const [id, entry] of Array.from(timers.entries())) {
      if (entry.triggerAt > virtualPerfMs) continue;
      if (entry.intervalMs !== null) {
        entry.triggerAt = virtualPerfMs + entry.intervalMs;
      } else {
        timers.delete(id);
      }
      if (typeof entry.handler === 'function') {
        entry.handler(...entry.args);
      }
    }
  }

  function syncCssAnimations() {
    if (typeof document.getAnimations !== 'function') return;
    for (const anim of document.getAnimations()) {
      let base = animStartBase.get(anim);
      if (base === undefined) {
        base = virtualPerfMs;
        animStartBase.set(anim, base);
        anim.pause();
      }
      const effectTiming = anim.effect?.getComputedTiming();
      const playbackRate = anim.playbackRate || 1;
      const elapsed = Math.max(0, (virtualPerfMs - base) * playbackRate);
      const activeDuration =
        typeof effectTiming?.activeDuration === 'number' && Number.isFinite(effectTiming.activeDuration)
          ? effectTiming.activeDuration
          : Infinity;
      anim.currentTime = Math.min(elapsed, activeDuration);
    }
  }

  window.__PROMO_CLOCK__ = {
    enterSteppedMode() {
      if (stepped) return;
      const nowPerf = realPerfNow();
      epochOffsetMs = realDateNow() - nowPerf;
      virtualPerfMs = nowPerf;
      stepped = true;
    },
    advanceMs(dtMs) {
      if (!stepped) return;
      virtualPerfMs += dtMs;
      flushTimers();
      syncCssAnimations();
    },
    syncCssAnimations,
    getNowMs() {
      return stepped ? virtualPerfMs : realPerfNow();
    },
  };
})();`;

export function syncSteppedAnimations(): void {
  window.__PROMO_CLOCK__?.syncCssAnimations();
}
