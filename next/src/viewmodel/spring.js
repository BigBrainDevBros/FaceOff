// Small animation maths: monotone cubic tracks (smooth, no overshoot, no stops at pass-through keys) and springs. Owner: models.
import * as THREE from 'three';
import { lerpPose } from './hand.js';
export const smooth = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
// pchip on arrays: T = key times, V(i) = value of key i (array of n numbers)
const slope = (h0, h1, d0, d1) => (d0 * d1 <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1));
export function track(T, V, t, n, out = new Array(n)) {
  const m = T.length; if (t <= T[0] || m === 1) { for (let k = 0; k < n; k++) out[k] = V(0)[k]; return out; } if (t >= T[m - 1]) { for (let k = 0; k < n; k++) out[k] = V(m - 1)[k]; return out; }
  let i = 0; while (i < m - 2 && T[i + 1] <= t) i++;
  const h = T[i + 1] - T[i] || 1e-6, u = (t - T[i]) / h, a = V(i), b = V(i + 1), p = i > 0 ? V(i - 1) : null, q = i + 2 < m ? V(i + 2) : null, u2 = u * u, u3 = u2 * u;
  for (let k = 0; k < n; k++) { const d = (b[k] - a[k]) / h, m0 = p ? slope(T[i] - T[i - 1] || 1e-6, h, (a[k] - p[k]) / (T[i] - T[i - 1] || 1e-6), d) : 0, m1 = q ? slope(h, T[i + 2] - T[i + 1] || 1e-6, d, (q[k] - b[k]) / (T[i + 2] - T[i + 1] || 1e-6)) : 0; out[k] = (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * h * m1; }
  return out;
}
// keys [[t, ...values]]
export const keys = (K, t, n, out) => track(K.map((k) => k[0]), (i) => K[i].slice(1), t, n, out);
const _q = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
export function trackQuat(T, Q, t, out) { // Q(i) -> Quaternion
  let prev = null; const m = T.length; for (let i = 0; i < m; i++) { const q = Q(i), r = (_q[i] ||= [0, 0, 0, 0]), s = prev && prev[0] * q.x + prev[1] * q.y + prev[2] * q.z + prev[3] * q.w < 0 ? -1 : 1; r[0] = q.x * s; r[1] = q.y * s; r[2] = q.z * s; r[3] = q.w * s; prev = r; }
  const v = track(T, (i) => _q[i], t, 4); return out.set(v[0], v[1], v[2], v[3]).normalize();
}
// hand keys [[t, anchor, ...]]: anchor(key, i) -> { p, q, pose } evaluated live, joined by one smooth curve
const HP = [0, 0, 0], HA = [], HT = [], HC = [];
export function handTrack(K, t, anchor, out) {
  let i = 0; const n = K.length; while (i < n - 2 && K[i + 1][0] <= t) i++;
  const lo = Math.max(0, i - 1), hi = Math.min(n - 1, i + 2); HT.length = 0; for (let j = lo; j <= hi; j++) { HT.push(K[j][0]); const a = (HC[j - lo] = anchor(K[j], j - lo)), r = (HA[j - lo] ||= [0, 0, 0]); r[0] = a.p.x; r[1] = a.p.y; r[2] = a.p.z; }
  track(HT, (j) => HA[j], t, 3, HP); out.p.set(HP[0], HP[1], HP[2]); trackQuat(HT, (j) => HC[j].q, t, out.q);
  const u = smooth((t - K[i][0]) / (K[Math.min(n - 1, i + 1)][0] - K[i][0] || 1)), A = HC[i - lo].pose, B = HC[Math.min(hi, i + 1) - lo].pose; out.pose = A === B ? A : lerpPose(A, B, u); return out;
}
// vector spring: x'' = -w^2 x - 2 z w x'; stable for any dt (sub-stepped)
export class Spring { constructor(n, freq, damp) { this.x = new Float64Array(n); this.v = new Float64Array(n); this.g = new Float64Array(n); this.w = freq * 2 * Math.PI; this.z = damp; }
  step(dt) { let left = Math.min(dt, 0.1); while (left > 1e-6) { const h = Math.min(left, 0.004); left -= h; for (let i = 0; i < this.x.length; i++) { this.v[i] += (-this.w * this.w * (this.x[i] - this.g[i]) - 2 * this.z * this.w * this.v[i]) * h; this.x[i] += this.v[i] * h; } } return this.x; }
  reset() { this.x.fill(0); this.v.fill(0); this.g.fill(0); return this; } }
// orientation from the direction of the fingers (-Z) and of the back of the hand (+Y)
export function basis(fwd, back, out = new THREE.Quaternion()) { const z = new THREE.Vector3(...fwd).normalize().negate(), y = new THREE.Vector3(...back); y.addScaledVector(z, -y.dot(z)).normalize(); return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z)); }
// elbow for a two-bone limb: root a, end b, lengths l1, l2, pole direction
export function elbow(a, b, l1, l2, pole, out = new THREE.Vector3()) { const d = out.clone().subVectors(b, a), L = Math.min(d.length(), (l1 + l2) * 0.999) || 1e-4; d.normalize(); const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(); return out.copy(a).addScaledVector(d, x).addScaledVector(p, h); }
