// Time sources for sessions and input.

/** Wall time covered by the tick that is being sampled (performance.now() milliseconds). `last`: no later tick in this frame. The session writes it, the input reads it. */
export const tickWindow = { start: 0, end: 0, last: true };

/** Calls fn about every `ms` even while the tab is in the background: timers in a worker are not slowed down there. */
export function createTicker(fn, ms) {
  let worker = null, timer = 0;
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
    worker = new Worker(url); URL.revokeObjectURL(url); worker.onmessage = fn; worker.onerror = () => { worker = null; if (!timer) timer = setInterval(fn, ms); };
  } catch { timer = setInterval(fn, ms); }
  return { stop() { if (worker) worker.terminate(); worker = null; clearInterval(timer); } };
}

/**
 * Round-trip time from noisy samples: the best sample of every 100 ms, and of the last 16 of those the middle one. A page that hung for a moment
 * handles all waiting packets at once; those samples say nothing about the line and must not move the value.
 */
export function createRtt(start = 0) {
  const slots = []; let slot = -1, low = 0;
  const R = {
    value: start, floor: start,
    add(ms, now) {
      if (!(ms >= 0 && ms < 5000)) return; const k = Math.floor(now / 100); if (k !== slot) { slot = k; slots.push(ms); if (slots.length > 16) slots.shift(); } else if (ms < slots[slots.length - 1]) slots[slots.length - 1] = ms;
      const s = slots.slice().sort((a, b) => a - b); R.value = s[s.length >> 1]; low = low ? Math.min(low * 1.002, s[0]) : s[0]; R.floor = low; // the floor forgets slowly, so a change of route is noticed
    },
  };
  return R;
}
