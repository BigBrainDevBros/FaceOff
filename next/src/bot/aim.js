// Mouse-like aiming: a slightly under-damped spring towards the goal angle (so it overshoots), with a turn speed limit
// and a slowly wandering error. Nothing here snaps.
import { clamp } from '../shared.js';
export const wrap = (a) => { a %= 2 * Math.PI; return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };
export const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[2] - to[2]);
export const pitchTo = (from, to) => Math.atan2(to[1] - from[1], Math.hypot(to[0] - from[0], to[2] - from[2]) || 1e-6);

export function createAim(rng) {
  const A = {
    yaw: 0, pitch: 0, vy: 0, vp: 0, ox: 0, oy: 0, gx: 0, gy: 0, nextNoise: 0,
    set(yaw, pitch = 0) { A.yaw = yaw; A.pitch = pitch; A.vy = A.vp = 0; },
    // normal-ish random in about -2..2
    gauss: () => (rng.next() + rng.next() + rng.next() - 1.5) * 2,
    // wandering error, in units at the target; returns nothing, read A.ox (side) and A.oy (up)
    noise(now, sigma, dt) {
      if (now >= A.nextNoise) { A.nextNoise = now + 0.12 + rng.next() * 0.22; A.gx = A.gauss(); A.gy = A.gauss() * 0.7; }
      const k = Math.min(1, dt * 11); A.ox += (A.gx * sigma - A.ox) * k; A.oy += (A.gy * sigma - A.oy) * k;
    },
    move(yaw, pitch, omega, zeta, maxTurn, dt) {
      const k = omega * omega, c = 2 * zeta * omega;
      A.vy += (wrap(yaw - A.yaw) * k - A.vy * c) * dt; A.vp += ((pitch - A.pitch) * k - A.vp * c) * dt;
      const s = Math.hypot(A.vy, A.vp); if (s > maxTurn) { A.vy *= maxTurn / s; A.vp *= maxTurn / s; }
      A.yaw = wrap(A.yaw + A.vy * dt); A.pitch = clamp(A.pitch + A.vp * dt, -1.5, 1.5);
    },
  };
  return A;
}
