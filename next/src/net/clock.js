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
