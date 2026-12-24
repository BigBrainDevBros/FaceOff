// The operator's body: signed-distance clothing and gear in a bind pose, skinned to a small skeleton. World units (inches). Owner: models.
// Bind pose: x right, y up, facing -Z, legs straight, arms 38 degrees out from the body.
import * as THREE from 'three';
import { smin, smax, cone, ellip, rbox, polygonize, meshSoup, Soup, box, extrude, sweep, circle, spline, bakeAO, toGeometry, rgb, noise3, fbm, norm, sub, place, lathe } from './geo.js';

import { top4 } from './hand.js';

const DX = Math.sin(0.66), DY = -Math.cos(0.66);
export const LEN = { thigh: 17.1, shin: 15.8, upper: 11.2, fore: 10.4 };
const arm = (s) => { const S = [s * 7.3, 55.6, 0.2], E = [S[0] + s * DX * LEN.upper, S[1] + DY * LEN.upper, 0.2]; return [S, E, [E[0] + s * DX * LEN.fore, E[1] + DY * LEN.fore, 0.2]]; };
const leg = (s) => [[s * 3.9, 36.6, 0], [s * 3.9, 36.6 - LEN.thigh, 0], [s * 3.9, 36.6 - LEN.thigh - LEN.shin, 0]];
export const BIND = { pelvis: [0, 34, 0], waist: [0, 39, 0], chest: [0, 49, 0], neck: [0, 57, 0], head: [0, 65, -0.6], armL: arm(-1), armR: arm(1), legL: leg(-1), legR: leg(1) };
// bone order
export const B = { pelvis: 0, waist: 1, chest: 2, neck: 3, head: 4, upL: 5, elL: 6, foL: 7, upR: 8, elR: 9, foR: 10, thL: 11, knL: 12, shL: 13, ftL: 14, thR: 15, knR: 16, shR: 17, ftR: 18 }, NB = 19;
const LOOK = [
  { shirt: rgb('#53616f'), pants: rgb('#46515c'), vest: rgb('#2c3239'), hard: rgb('#424c56'), strap: rgb('#22262b'), boot: rgb('#26241f'), head: rgb('#262b31'), pouch: rgb('#343b43'), skin: rgb('#b58a6c'), patch: rgb('#7fa8d6') },
  { shirt: rgb('#8f754a'), pants: rgb('#6b604a'), vest: rgb('#54452e'), hard: rgb('#6b5a3a'), strap: rgb('#3a2f20'), boot: rgb('#4b3a26'), head: rgb('#4a3f2f'), pouch: rgb('#645236'), skin: rgb('#a87a58'), patch: rgb('#d9a441') },
];
const ss = (t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const mirrorMin = (p, f) => Math.min(f(p, 1), f([-p[0], p[1], p[2]], -1));
const folds = (p, k, s) => (fbm(p[0] * s, p[1] * s * 1.9, p[2] * s, 3) - 0.5) * k;

function clothing(p, team) {
  let v = ellip(p, [0, 51, 0.1], [7.1, 8.8, 4.7]); v = smin(v, ellip(p, [0, 42, 0.1], [6, 6.8, 4.4]), 2.5); v = smin(v, ellip(p, [0, 37, 0.5], [6.6, 5, 5]), 2.5);
  const q = [Math.abs(p[0]), p[1], p[2]], A = BIND.armR, L = BIND.legR;
  // trapezius and shoulder caps, sleeves with elbow bunching
  v = smin(v, cone(q, [1.8, 58.2, 0.4], [6.6, 55.8, 0.3], 1.9, 2.9), 2); let a = smin(cone(q, A[0], A[1], 3.15, 2.55), cone(q, A[1], A[2], 2.6, 1.95), 0.8);
  a += folds(p, 0.75, 0.34) + 0.16 * Math.sin((q[0] * DX + q[1] * DY) * 2.1 + 3 * noise3(q[0] * 0.3, q[1] * 0.3, q[2] * 0.4)); v = smin(v, a, 1.6);
  let l = smin(cone([q[0], q[1], q[2] * 0.94], [L[0][0] - 0.2, 35.4, 0.4], L[1], 4.35, 3.15), cone(q, L[1], [L[2][0], 6.2, 0.35], 3.05, 2.5), 1); l = smin(l, ellip(q, [3.9, 7.6, 0.4], [3, 1.6, 3.2]), 1.2); // trousers bloused over the boots
  l += folds(p, 1.05, 0.26) + 0.18 * Math.sin(q[1] * 1.6 + 5 * noise3(q[0] * 0.25, q[1] * 0.2, q[2] * 0.3)) * ss((24 - q[1]) / 6 + 0.4); v = smin(v, l, 1.3);
  if (team) v = smin(v, smax(cone([q[0], q[1], q[2] * 1.15], [0, 38, 0.3], [0, 34, 0.4], 6.7, 7.1), -(p[1] - 32.6), 0.8) + folds(p, 0.6, 0.4), 0.8); // longer field jacket
  return v;
}
const boots = (p) => mirrorMin(p, (q) => { let v = smin(cone(q, [3.9, 9.4, 0.5], [3.9, 3.4, 0.5], 2.35, 2.2), cone(q, [3.9, 2.4, 0.9], [4.1, 1.75, -5.2], 2.1, 1.65), 1.4); v = smin(v, ellip(q, [3.9, 1.6, 1.6], [2, 1.8, 2]), 1); v = smax(v, -(q[1] - 0.45), 0.3); return Math.min(v, rbox(q, [3.98, 1.05, -1.75], [2.15, 1.05, 5.2], 1)); });
function headSdf(p, team) {
  let v = ellip(p, [0, 65.7, -0.5], [3.05, 3.75, 3.85]); v = smin(v, ellip(p, [0, 62.3, -2.3], [2.15, 2.35, 2.35]), 1.6); v = smin(v, cone(p, [0, 65.1, -4.2], [0, 63.9, -4.75], 0.45, 0.72), 0.9); v = smin(v, cone(p, [0, 56.5, 0.4], [0, 62.5, 0], 2.75, 2.45), 1.4);
  const q = [Math.abs(p[0]), p[1], p[2]]; v = smax(v, -ellip(q, [1.35, 65.35, -4.7], [0.95, 0.6, 0.8]), 0.5); v = smin(v, ellip(q, [1.3, 66.35, -3.75], [1.3, 0.35, 0.6]), 0.6);
  if (team) { // wrapped scarf, rolled around the neck
    const r = Math.hypot(p[0], (p[2] - 0) * 1.05); v = smin(v, Math.hypot(r - 3.5, (p[1] - 59 + 0.25 * p[2]) * 0.8) - 1.35 + folds(p, 0.8, 0.6), 0.8);
  } else { const r = Math.hypot(p[0], p[2]); v = smin(v, Math.hypot(r - 2.7, p[1] - 58.4) - 0.7, 0.8); }
  return v;
}
const helmet = (p) => { const o = ellip(p, [0, 66.2, -0.1], [4.25, 5.35, 5.15]), side = Math.abs(p[0]), cut = p[2] < -2.2 ? 66.7 : p[2] < 1.4 ? 66.7 - 1.5 * ss((p[2] + 2.2) / 3) * ss((side - 1) / 2) : 65.2 - 2.4 * ss((p[2] - 1.4) / 2.2); return smax(o, cut - p[1], 0.3); };

function weightsOf(p, torso) {
  const w = new Float32Array(NB), y = p[1], side = p[0] < 0 ? 'L' : 'R', s = p[0] < 0 ? -1 : 1; let left = 1;
  const limb = (C, up, k, R0, R1) => { if (k < 1e-4) return; const u1 = norm(sub(C[2], C[1])), v = sub(p, C[1]), a = v[0] * u1[0] + v[1] * u1[1] + v[2] * u1[2], past = ss((a + 0.1) / R1), start = ss((a + R1) / R1); w[up + 2] += k * past; w[up + 1] += k * (1 - past) * start; w[up] += k * (1 - past) * (1 - start); left -= k; };
  const A = BIND['arm' + side], ax = (p[0] - A[0][0]) * s * DX + (y - A[0][1]) * DY, ay = Math.hypot(p[0] - A[0][0] - s * DX * Math.max(0, ax), y - A[0][1] - DY * Math.max(0, ax), p[2] - 0.2);
  if (!torso) limb(A, side === 'L' ? B.upL : B.upR, ss((ax + 2.2) / 4.6) * (1 - ss((ay - 3.4) / 1.8)), 0, 2.1);
  const L = BIND['leg' + side], b = side === 'L' ? B.thL : B.thR; if (y < 40 && left > 0.5 && !torso) { const k = ss((37.4 - y) / 6.5), o = 0.5 * (1 - ss(Math.abs(p[0]) / 1.6)) * k * ss((y - 28.5) / 4); const ft = ss((5.4 - y) / 2.4); w[b + 3] += k * ft; limb(L, b, (k - o) * (1 - ft), 0, 3); left = 1 - k; const ob = side === 'L' ? B.thR : B.thL; w[ob] += o * (1 - ft); if (ft) left = 1 - k; }
  if (left > 1e-4) { const e = [[B.pelvis, 34], [B.waist, 40.5], [B.chest, 48], [B.neck, 58], [B.head, 61.5]]; let i = 0; while (i < 3 && y > e[i + 1][1]) i++; const k = ss((y - e[i][1]) / (e[i + 1][1] - e[i][1])); w[e[i][0]] += left * (1 - k); w[e[i + 1][0]] += left * k; }
  return w;
}
const CACHE = [];
export function bodyGeometry(team) {
  if (CACHE[team]) return CACHE[team]; const c = LOOK[team], soft = [], hard = [], mul = (a, k) => a.map((v) => v * k);
  const blot = (p, s = 0.22) => { const n = fbm(p[0] * s, p[1] * s, p[2] * s, 3); return n; };
  const camo = (a) => (p) => { const n = blot(p), m = blot([p[0] + 40, p[1], p[2]], 0.34), k = n > 0.54 ? 0.72 : m > 0.56 ? 1.24 : 1; return mul(a, k * (0.92 + 0.16 * noise3(p[0], p[1], p[2]))); };
  const add = (list, S, bone) => { list.push({ S, bone }); };
  const shirt = camo(c.shirt), pants = camo(c.pants);
  add(soft, meshSoup(polygonize((p) => clothing(p, team), [-23, 5, -8], [23, 61, 8], 1.42), (p) => (p[1] < (team ? 33.2 : 38.2) && Math.abs(p[0]) < 9 ? pants(p) : Math.abs(p[0]) > 11 && p[1] < 41 ? mul(c.strap, 1.2) : shirt(p))));
  add(soft, meshSoup(polygonize(boots, [-7.4, -1.7, -8.6], [7.4, 12.5, 5.4], 1.15), (p) => (p[1] < 1.5 ? mul(c.boot, 0.45) : mul(c.boot, 0.9 + 0.3 * noise3(p[0], p[1] * 2, p[2])))));
  add(soft, meshSoup(polygonize((p) => headSdf(p, team), [-5.4, 56, -6.4], [5.4, 71, 5.6], 0.78), (p) => { const slit = Math.abs(p[1] - 65.45) < 0.65 && p[2] < -2.2 && Math.abs(p[0]) < 2.5; if (slit) { const ex = Math.hypot(Math.abs(p[0]) - 1.35, (p[1] - 65.35) * 1.4); return ex < 0.5 ? [0.015, 0.012, 0.01] : mul(c.skin, ex < 0.95 ? 0.35 : 0.6); } return mul(team && p[1] < 60.6 - 0.35 * p[2] ? rgb('#8d7a54') : c.head, 0.85 + 0.3 * noise3(p[0] * 1.5, p[1] * 1.5, p[2] * 1.5)); }), 'head');
  // plate carrier: shell with arm holes, plates, straps, pouches
  const vest = (p) => { const q = [Math.abs(p[0]), p[1], p[2]]; let v = rbox(p, [0, 48.8, 0], [7.35, 7, 5.35], 3.3); v = smax(v, -ellip(q, [8.4, 55.2, 0], [3.3, 5, 6]), 1); v = smin(v, rbox(p, [0, 50.2, -5.1], [5.1, 6, 0.95], 0.8), 0.5); v = smin(v, rbox(p, [0, 50.6, 5.1], [5.1, 6.3, 0.95], 0.8), 0.5); v = smin(v, Math.min(cone(q, [4.1, 55, -4.4], [4.3, 58.7, -0.4], 1.05, 1.15), cone(q, [4.3, 58.7, -0.4], [4.1, 55.4, 4.6], 1.15, 1.05)), 0.7); return v; };
  add(soft, meshSoup(polygonize(vest, [-8.6, 40.5, -7], [8.6, 61, 7], 1.25), (p) => mul(c.vest, 0.85 + 0.35 * noise3(p[0] * 0.8, p[1] * 0.8, p[2] * 0.8))), 'torso');
  const o = { b: 0.32, r: 0.4, seg: 2, wear: 0.25 }, pouch = (x, y, z, w, h, d, k = 1) => { const S = box(mul(c.pouch, k), w, h, d, [x, y, z], o); S.add(box(mul(c.strap, 1.2), w * 1.04, h * 0.32, d * 1.08, [x, y + h * 0.36, z], o)); add(soft, S, 'torso'); };
  for (let r = 0; r < 4; r++) add(soft, box(mul(c.strap, 1.4), 9.6, 0.42, 0.35, [0, 54.6 - r * 1.35, -6.05], { b: 0, r: 0 }), 'torso'); for (let r = 0; r < 6; r++) add(soft, box(mul(c.strap, 1.4), 9.6, 0.42, 0.35, [0, 55.4 - r * 1.7, 6.05], { b: 0, r: 0 }), 'torso');
  for (const x of team ? [-4.6, -1.55, 1.55, 4.6] : [-3.2, 0, 3.2]) pouch(x, 45.4, -6.6, 2.7, 5, 1.9); pouch(-7.7, 46, -0.6, 1.8, 4.4, 3.4); pouch(7.7, 46, -0.6, 1.8, 4.4, 3.4); pouch(-4, 53.2, -6.5, 1.7, 3.6, 1.2, 0.8);
  add(soft, sweep(mul(c.strap, 0.9), spline([[-4.6, 55, -6.4], [-4.9, 58, -5], [-4.6, 60.4, -2.6]], 5), circle(0.16, 4)), 'torso'); if (!team) pouch(0, 50, 7.2, 5.6, 8.4, 2.2, 0.85); else pouch(0, 48.4, 6.9, 7.4, 6, 2, 0.9);
  // belt, holster, thigh strap, dump pouch
  add(soft, lathe(mul(c.strap, 1.1), [[36.6, 6.5], [36.6, 7.05 + team * 0.75], [38.6, 6.9 + team * 0.6], [38.6, 6.3]], 18, { b: 0, sy: 0.78 }).xf(new THREE.Matrix4().makeRotationX(-Math.PI / 2))); pouch(-6.6, 36.2, 2.4, 2.2, 5, 3.6); pouch(-2.9, 37.4, 4.8, 3, 2.6, 1.6);
  add(hard, box(mul(c.strap, 1.2), 1.7, 6.4, 3, [8.3, 31.2, 0.2], { b: 0.4, r: 0.6, seg: 2 }), 'thR'); add(soft, place(lathe(mul(c.strap, 1.1), [[-0.5, 4.6], [-0.5, 4.95], [0.5, 4.95], [0.5, 4.6]], 14, { b: 0 }), [3.9, 29.4, 0.3], [Math.PI / 2, 0, 0]), 'thR');
  for (const s of [-1, 1]) { const S = extrude(mul(c.hard, 0.8), [[-0.5, -2.5, 0.8], [0.6, -2.7, 0.6], [0.6, 2.7, 0.6], [-0.5, 2.5, 0.8], [-1.2, 0]], 4.3, { b: 0.7, seg: 2, wear: 0.5 }); S.xf(new THREE.Matrix4().makeTranslation(s * 3.9, 19.3, -2.95)); add(hard, S, s < 0 ? 'knL' : 'knR'); const el = extrude(mul(c.hard, 0.8), [[-0.4, -1.7, 0.5], [0.5, -1.8, 0.4], [0.5, 1.8, 0.4], [-0.4, 1.7, 0.5]], 2.9, { b: 0.5, seg: 2, wear: 0.4 }); el.xf(new THREE.Matrix4().makeRotationY(Math.PI)).xf(new THREE.Matrix4().makeRotationZ(s * 0.66)).xf(new THREE.Matrix4().makeTranslation(BIND.armR[1][0] * s, BIND.armR[1][1], 2.55)); if (!team) add(hard, el, s < 0 ? 'elL' : 'elR'); }
  // shoulder patch in the team colour, readable at range
  for (const s of [-1, 1]) { const S = box(mul(c.patch, 0.62), 0.24, 2.5, 2.3, [0, 0, 0], { b: 0.08, r: 0.3, seg: 2, wear: 0 }); S.xf(new THREE.Matrix4().makeRotationZ(s * 0.66)).xf(new THREE.Matrix4().makeTranslation(s * (7.3 + DX * 4.4 + 2.3), 55.6 + DY * 4.4 + 1.78, 0.2)); add(soft, S, s < 0 ? 'upL' : 'upR'); }
  if (!team) { // helmet with rails, shroud, headset, ballistic glasses
    add(hard, meshSoup(polygonize(helmet, [-5.4, 61, -6.4], [5.4, 72.4, 6.2], 0.85), (p) => mul(c.hard, 0.9 + 0.25 * noise3(p[0], p[1], p[2]))), 'head'); add(hard, box(mul(c.strap, 0.9), 2, 1.9, 0.7, [0, 68.6, -4.95], { b: 0.15 }), 'head');
    for (const s of [-1, 1]) { add(hard, box(mul(c.strap, 0.9), 0.5, 0.8, 4.4, [s * 4.2, 66.5, -0.2], { b: 0.12 }), 'head'); add(hard, meshSoup(polygonize((p) => rbox(p, [s * 3.75, 64.1, 0.4], [0.95, 1.95, 1.55], 0.8), [s * 3.75 - 1.6, 61.4, -1.8], [s * 3.75 + 1.6, 66.8, 2.6], 0.62), mul(c.strap, 1.1)), 'head'); add(soft, sweep(c.strap, spline([[s * 3.6, 65, -1.6], [s * 2.9, 62.4, -2.4], [s * 0.9, 60.4, -3.7]], 5), circle(0.22, 4)), 'head'); }
    add(hard, sweep(mul(c.strap, 0.9), spline([[-3.7, 62.6, -0.6], [-3.4, 61.8, -3], [-1.6, 61.7, -4.7]], 5), circle(0.18, 4)), 'head'); const lens = extrude([0.012, 0.014, 0.018], [[-0.2, -0.95, 0.2], [0.2, -0.95, 0.2], [0.2, 0.95, 0.2], [-0.2, 0.95, 0.2]], 6.4, { b: 0.12, wear: 0 }); const n = new Soup(); n.add(lens); add(hard, sub6(n).warp(([x, y, z]) => [x * 0.98, y + 65.3, z - 5.25 + x * x * 0.2]), 'head');
  } else { // knit cap and goggles pushed up
    add(soft, meshSoup(polygonize((p) => smax(ellip(p, [0, 66.6, -0.1], [3.75, 4.3, 4.55]) - 0.12 * Math.sin(Math.atan2(p[0], p[2]) * 26), 67 - p[1] + 0.12 * p[2], 0.4), [-4.6, 65.4, -5.6], [4.6, 71.8, 5.4], 0.85), (p) => mul(rgb('#5b4a30'), p[1] < 68.1 ? 0.8 : 1)), 'head');
    for (const s of [-1, 1]) add(hard, meshSoup(polygonize((p) => rbox(p, [s * 1.65, 68.7, -4.25], [1.45, 1.05, 0.75], 0.6), [s * 1.65 - 2, 67.2, -5.6], [s * 1.65 + 2, 70.2, -3], 0.6), (p, nn) => (nn[2] < -0.75 ? [0.02, 0.025, 0.03] : c.strap)), 'head'); add(soft, place(lathe(c.strap, [[-0.4, 3.7], [-0.4, 4.05], [0.4, 4.05], [0.4, 3.7]], 20, { b: 0, sy: 1.16 }), [0, 68.6, -0.1], [Math.PI / 2, 0, 0]), 'head');
  }
  const all = [...soft, ...hard]; bakeAO(all.map((a) => a.S), 0.8, 7, 0.8);
  const merged = new Soup(), W = []; for (const a of all) { const s = a.S; for (let i = 0; i < s.p.length; i += 3) { let w; if (a.bone && a.bone !== 'head' && a.bone !== 'torso') { w = new Float32Array(NB); w[B[a.bone]] = 1; } else if (a.bone === 'head' && s.p[i + 1] > 62.2) { w = new Float32Array(NB); w[B.head] = 1; } else w = weightsOf([s.p[i], s.p[i + 1], s.p[i + 2]], a.bone === 'torso'); W.push(w); } merged.add(s); }
  const g = toGeometry(merged, 5), n = W.length, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4); W.forEach((w, i) => { const o2 = top4(w); for (let k = 0; k < 4; k++) { si[i * 4 + k] = o2[k]; sw[i * 4 + k] = o2[4 + k]; } });
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); const ns = soft.reduce((q, a) => q + a.S.p.length / 3, 0); g.addGroup(0, ns, 0); g.addGroup(ns, n - ns, 1); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 36, 0), 60);
  return (CACHE[team] = g);
}
function sub6(S) { let o = S; for (let it = 0; it < 3; it++) { const n = new Soup(); for (let i = 0; i < o.p.length; i += 9) { const P = [0, 3, 6].map((k) => o.p.slice(i + k, i + k + 3)), N = [0, 3, 6].map((k) => o.n.slice(i + k, i + k + 3)), c = o.c.slice(i, i + 3), L = [0, 1, 2].map((k) => Math.abs(P[(k + 1) % 3][0] - P[k][0])), m = L.indexOf(Math.max(...L)); if (L[m] < 1) { n.tri(...P, ...N, c); continue; } const a = m, b = (m + 1) % 3, d = (m + 2) % 3, M = P[a].map((v, k) => (v + P[b][k]) / 2), Q = norm(N[a].map((v, k) => v + N[b][k])); n.tri(P[a], M, P[d], N[a], Q, N[d], c); n.tri(M, P[b], P[d], Q, N[b], N[d], c); } o = n; } return o; }
