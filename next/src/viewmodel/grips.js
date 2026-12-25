// Where the hands go on every weapon. Finger curls are solved against simple proxy boxes, so nothing floats or clips. Owner: models.
import * as THREE from 'three';
import { solveGrip, RELAX } from './hand.js';
import { basis } from './spring.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), Xq = (a) => new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a);
// wrist position so that the palm centre (local 0, -0.02, -0.055) lands on `at`
const wrist = (at, q, left, palm = [0.0, -0.02, -0.055]) => V(...at).sub(V(left ? -palm[0] : palm[0], palm[1], palm[2]).applyQuaternion(q));
const G = { // pistol grips: half width, lean, centre z, half depth, centre y, half height; receiver box; trigger point
  ak47: { w: 0.0138, lean: 0.33, z: 0.019, d: 0.0195, y: -0.05, h: 0.05, rec: [0.0165, 0.025, -0.05], tr: [0.004, -0.0145, -0.0505] },
  m4a4: { w: 0.0143, lean: 0.33, z: 0.022, d: 0.02, y: -0.05, h: 0.05, rec: [0.013, 0.03, -0.05], tr: [0.004, -0.0125, -0.046] },
  awp: { w: 0.0205, lean: 0.36, z: 0.017, d: 0.02, y: -0.056, h: 0.055, rec: [0.021, 0.026, -0.05], tr: [0.004, -0.0145, -0.0465] },
  deagle: { w: 0.0168, lean: 0.17, z: 0.0215, d: 0.0235, y: -0.05, h: 0.05, rec: [0.014, 0.03, -0.05], tr: [0.004, -0.0125, -0.041] },
  glock: { w: 0.0148, lean: 0.27, z: 0.0225, d: 0.0205, y: -0.048, h: 0.048, rec: [0.0131, 0.03, -0.05], tr: [0.004, -0.0125, -0.0405] },
  usp: { w: 0.0155, lean: 0.27, z: 0.0225, d: 0.0205, y: -0.048, h: 0.048, rec: [0.0131, 0.03, -0.05], tr: [0.004, -0.0125, -0.0405] },
  mp9: { w: 0.015, lean: 0.14, z: 0.0165, d: 0.0205, y: -0.046, h: 0.048, rec: [0.017, 0.034, -0.03], tr: [0.004, -0.0125, -0.043] },
  p250: { w: 0.0151, lean: 0.27, z: 0.0225, d: 0.0205, y: -0.046, h: 0.046, rec: [0.0136, 0.026, -0.05], tr: [0.004, -0.0125, -0.0385] },
  mac10: { w: 0.0146, lean: 0.1, z: 0.0085, d: 0.0265, y: -0.045, h: 0.043, rec: [0.018, 0.034, -0.03], tr: [0.004, -0.0125, -0.047] },
  ump45: { w: 0.0155, lean: 0.24, z: 0.019, d: 0.021, y: -0.048, h: 0.048, rec: [0.0186, 0.035, -0.05], tr: [0.004, -0.0125, -0.047] },
  p90: { w: 0.0208, lean: 0.2, z: 0.021, d: 0.022, y: -0.05, h: 0.048, rec: [0.0208, 0.034, -0.05], tr: [0.004, -0.0125, -0.045] },
  nova: { w: 0.0148, lean: 0.3, z: 0.025, d: 0.021, y: -0.05, h: 0.05, rec: [0.0168, 0.034, -0.05], tr: [0.004, -0.0135, -0.0505] },
  galil: { w: 0.0143, lean: 0.33, z: 0.021, d: 0.0195, y: -0.05, h: 0.05, rec: [0.0163, 0.024, -0.05], tr: [0.004, -0.0145, -0.05] },
  famas: { w: 0.0148, lean: 0.32, z: 0.022, d: 0.0205, y: -0.05, h: 0.05, rec: [0.0198, 0.035, -0.05], tr: [0.004, -0.0135, -0.0505] },
  ssg08: { w: 0.0168, lean: 0.32, z: 0.022, d: 0.022, y: -0.05, h: 0.05, rec: [0.0183, 0.027, -0.05], tr: [0.004, -0.0135, -0.046] },
};
const PISTOL = ['deagle', 'glock', 'usp', 'p250'];
G.m4a1s = G.m4a4;
function pistolGrip(id) {
  const g = G[id], lean = g.lean, tilt = Xq(-lean), q = basis([-0.24, -Math.sin(lean) - 0.04, -Math.cos(lean)], [1, 0, 0.24]);
  const grip = { c: [0, g.y, g.z], h: [g.w, g.h, g.d], r: 0.0115, q: tilt }, prox = [grip, { c: [0, g.rec[1], g.rec[2]], h: [g.rec[0], g.rec[1], 0.16], r: 0.004 }, { c: [0, -0.0315, -0.05], h: [0.0065, 0.0022, 0.036], r: 0.002 }];
  const s = solveGrip({ p: wrist([g.w + 0.02, -0.047, g.z + 0.002], q, false), q, prox, seat: V(-1, 0, -0.1), trigger: g.tr, thumb: [0.3, 0.18, 0.1], thumbMax: [0.55, 0.6], splay: [0.06, 0.02, -0.03, -0.08] });
  return { s, prox, tilt, g };
}
const boxOf = (c, h, r, q) => ({ c, h, r, q });
// the 2026 guns: which hand shape goes on which box. sup = palm under, cup = from the left, over = palm down
const UNDER = { fwd: [0.6, 0.5, -0.62], back: [-0.6, -0.75, -0.1] }, DOWN = [[0.82, 0.12, -0.56], [-0.2, 0.92, -0.2]];
const NEW = {
  mac10: { left: ['sup', [0, 0.043, -0.243], [0.0218, 0.0218, 0.045], 0.02], mag: ['cup', [0, -0.142, 0.012], [0.01, 0.05, 0.018], 0.003], over: ['over', [0, 0.076, -0.085], [0.0125, 0.0105, 0.0135], 0.004, ...DOWN] },
  ump45: { left: ['cup', [0, -0.03, -0.196], [0.0144, 0.038, 0.016], 0.012], mag: ['cup', [0, -0.112, -0.117], [0.0126, 0.06, 0.018], 0.003], over: ['over', [-0.028, 0.062, -0.173], [0.013, 0.0105, 0.0135], 0.004, ...DOWN] },
  p90: { left: ['cup', [0, -0.024, -0.093], [0.0208, 0.034, 0.0165], 0.012, { q: Xq(-0.3) }], mag: ['over', [0, 0.0845, -0.01], [0.0162, 0.0105, 0.05], 0.004, [0.62, 0.05, -0.78], [-0.15, 0.97, -0.05]], over: ['over', [-0.027, 0.052, -0.112], [0.0115, 0.0105, 0.0135], 0.004, ...DOWN] },
  nova: { left: ['sup', [0, 0.028, -0.345], [0.0238, 0.0226, 0.075], 0.02], mag: ['cup', [0, 0.026, -0.098], [0.0104, 0.0104, 0.03], 0.01, UNDER], side: ['cup', [-0.0295, 0.042, -0.064], [0.0112, 0.028, 0.0112], 0.01] },
  galil: { left: ['sup', [0, 0.034, -0.31], [0.0232, 0.022, 0.09], 0.012], mag: ['cup', [0, -0.09, -0.15], [0.0119, 0.08, 0.03], 0.004, { q: Xq(0.26) }], over: ['over', [0.0275, 0.076, -0.122], [0.0115, 0.013, 0.0125], 0.004, [0.86, 0.02, -0.5], [-0.1, 0.96, -0.15]] },
  famas: { left: ['sup', [0, 0.043, -0.19], [0.025, 0.028, 0.07], 0.014], mag: ['cup', [0, -0.085, 0.124], [0.0116, 0.06, 0.029], 0.004, { q: Xq(0.05) }], over: ['over', [0, 0.075, -0.074], [0.0125, 0.0105, 0.0135], 0.004, [0.92, -0.06, -0.38], [0.02, 0.98, -0.1]] },
  ssg08: { left: ['sup', [0, 0.041, -0.29], [0.0184, 0.0155, 0.1], 0.01], mag: ['cup', [0, -0.044, -0.134], [0.0113, 0.034, 0.033], 0.003, UNDER] },
};
export const CACHE = new Map();
// -> { right, left (support), mag, over (slide or charging handle), bolt, release, pin } each { p, q, pose } in weapon space
export function gripsFor(id) {
  if (CACHE.has(id)) return CACHE.get(id); const o = {}; CACHE.set(id, o);
  if (G[id]) { const r = pistolGrip(id); o.right = r.s; o.point = { ...r.s, pose: { f: [[0.12, 0.22, 0.12, 0.02], ...r.s.pose.f.slice(1)], t: r.s.pose.t } };
    if (PISTOL.includes(id)) {
      const g = G[id], q = basis([0.42, -0.36, -0.83], [-0.9, 0.12, -0.42]), prox = [boxOf([0.004, g.y + 0.002, g.z - 0.012], [g.w + 0.0175, g.h - 0.012, g.d + 0.019], 0.02, r.tilt), r.prox[1], r.prox[2]];
      o.left = solveGrip({ p: wrist([-g.w - 0.045, -0.052, g.z + 0.004], q, true), q, left: true, prox, seat: V(1, 0, 0), thumb: [0.05, 0.12, 0], thumbMax: [0.25, 0.2], open: 0.15, splay: [0.05, 0.02, -0.03, -0.07] });
    } }
  const sup = (at, half, r, fwd = [0.76, -0.12, -0.64], back = [-0.62, -0.78, -0.1]) => { const q = basis(fwd, back); return solveGrip({ p: wrist([at[0] - 0.034, at[1] - half[1] - 0.022, at[2]], q, true, [0, -0.02, -0.066]), q, left: true, prox: [boxOf(at, half, r)], seat: V(...back).negate().normalize(), thumb: [0.3, 0.3, 0.1], thumbMax: [0.75, 0.75], splay: [0.09, 0.02, -0.045, -0.12] }); };
  if (id === 'ak47') o.left = sup([0, 0.0345, -0.312], [0.0222, 0.0222, 0.09], 0.018);
  if (id === 'm4a4') o.left = sup([0, 0.046, -0.262], [0.0265, 0.0275, 0.1], 0.012);
  if (id === 'm4a1s') o.left = sup([0, 0.048, -0.262], [0.026, 0.0265, 0.09], 0.024);
  if (id === 'awp') o.left = sup([0, 0.026, -0.29], [0.021, 0.03, 0.12], 0.01);
  const cup = (at, half, r, o2 = {}) => { const q = basis(o2.fwd || [0.42, 0.12, -0.9], o2.back || [-0.93, -0.12, -0.42]); return solveGrip({ p: wrist([at[0] - half[0] - 0.03, at[1], at[2] + 0.004], q, true), q, left: true, prox: [boxOf(at, half, r, o2.q)], seat: V(1, 0, -0.12).normalize(), thumb: o2.thumb || [0.22, 0.35, 0], thumbMax: [0.45, 0.4] }); };
  if (id === 'mp9') { o.left = cup([0, -0.024, -0.143], [0.0142, 0.044, 0.0175], 0.012, { q: Xq(0.08) }); o.mag = cup([0, -0.105, -0.09], [0.0112, 0.06, 0.016], 0.003); }
  if (id === 'ak47') o.mag = cup([0, -0.098, -0.158], [0.0118, 0.09, 0.0315], 0.004, { q: Xq(0.36) });
  if (id === 'm4a4' || id === 'm4a1s') o.mag = cup([0, -0.098, -0.122], [0.0112, 0.07, 0.0305], 0.004, { q: Xq(0.18) });
  if (id === 'awp') o.mag = cup([0, -0.038, -0.135], [0.0145, 0.03, 0.04], 0.003, { fwd: [0.6, 0.5, -0.62], back: [-0.6, -0.75, -0.1] });
  if (PISTOL.includes(id)) { const q = basis([0.55, 0.6, -0.58], [-0.72, -0.6, -0.35]); o.mag = solveGrip({ p: wrist([0.0, -0.135, 0.05], q, true, [0, -0.02, -0.07]), q, left: true, prox: [boxOf([0, -0.1, 0.038], [0.0155, 0.045, 0.026], 0.005, Xq(-0.24))], seat: V(0.72, 0.6, 0.3).normalize(), thumb: [0.15, 0.3, 0], thumbMax: [0.45, 0.4] }); }
  // palm-down pull: slides and charging handles
  const over = (at, half, r, fwd, back, seat = [0.1, -1, 0]) => { const q = basis(fwd, back); return solveGrip({ p: wrist([at[0] - 0.01, at[1] + half[1] + 0.045, at[2] + 0.012], q, true, [0, -0.02, -0.075]), q, left: true, prox: [boxOf(at, half, r)], seat: V(...seat).normalize(), thumb: [0.5, 0.1, 0], thumbMax: [0.7, 0.6], open: 0.25 }); };
  if (PISTOL.includes(id)) o.over = over([0, 0.036, 0.034], [0.0145, 0.02, 0.04], 0.004, [0.82, 0.12, -0.56], [-0.2, 0.92, -0.2]);
  if (id === 'ak47') o.over = over([0.02, 0.05, -0.115], [0.014, 0.012, 0.012], 0.004, [0.86, 0.02, -0.5], [-0.1, 0.96, -0.15]);
  if (id === 'mp9') o.over = over([0, 0.061, 0.084], [0.017, 0.007, 0.012], 0.004, [0.82, 0.12, -0.56], [-0.2, 0.92, -0.2]);
  const N8 = NEW[id]; if (N8) for (const k in N8) { const [how, ...a] = N8[k]; o[k] = { sup, cup, over }[how](...a); }
  if (id === 'm4a4' || id === 'm4a1s') { const q = basis([0.35, 0.22, -0.9], [-0.95, 0.1, -0.36]); o.release = solveGrip({ p: wrist([-0.05, 0.012, -0.062], q, true, [0.005, -0.02, -0.075]), q, left: true, prox: [boxOf([0, 0.02, -0.06], [0.0155, 0.05, 0.12], 0.004)], seat: V(1, 0, 0), thumb: [0.15, 0.2, 0], thumbMax: [0.4, 0.3], open: 0.15, maxCurl: [0.5, 0.6, 0.4] }); }
  if (id === 'awp' || id === 'ssg08') { // right hand on the bolt knob
    const q = basis([-0.35, -0.12, -0.92], [0.55, 0.83, 0.1]); o.bolt = solveGrip({ p: wrist([0.0635, 0.052, 0.052], q, false, [-0.012, -0.03, -0.088]), q, prox: [boxOf([0.0635, 0.019, 0.048], [0.0118, 0.0118, 0.0118], 0.0117)], thumb: [0.45, 0.0, 0], thumbMax: [0.8, 0.8], open: 0.35 });
  }
  if (id === 'knife') { const q = basis([-0.12, -1, -0.12], [1, -0.12, 0.05]); o.right = solveGrip({ p: wrist([0.034, 0.004, 0.012], q, false, [-0.002, -0.02, -0.06]), q, prox: [boxOf([0, -0.001, 0.01], [0.0112, 0.0148, 0.055], 0.009)], seat: V(-1, 0, 0), thumb: [0.35, 0.05, 0.1], thumbMax: [0.7, 0.7], splay: [0.06, 0.02, -0.02, -0.06] }); }
  const N = { he: [0.0315, -0.002, 0.034], flash: [0.0195, 0, 0.05], smoke: [0.029, 0, 0.06], fire: [0.0305, -0.03, 0.05] }[id];
  if (N) { const q = basis([-0.3, 0.05, -0.95], [0.95, 0, -0.3]); o.right = solveGrip({ p: wrist([N[0] + 0.02, N[1], 0.012], q, false), q, prox: [boxOf([0, N[1], 0], [N[0], N[2], N[0]], N[0] * 0.98)], seat: V(-1, 0, 0.1).normalize(), thumb: [0.3, 0.3, 0], thumbMax: [0.7, 0.7] });
    const y = { he: 0.045, flash: 0.064, smoke: 0.072, fire: 0.1 }[id], ql = basis([0.86, 0.1, -0.5], [-0.35, 0.75, -0.5]); o.pin = solveGrip({ p: wrist([-0.024, y, 0.0], ql, true, [-0.02, -0.028, -0.125]), q: ql, left: true, prox: [boxOf([-0.022, y, 0], [0.005, 0.01, 0.004], 0.003)], thumb: [0.55, -0.1, 0], thumbMax: [0.7, 0.6], open: 0.3 }); }
  if (!o.right) o.right = { p: V(0.03, -0.05, 0.08), q: basis([-0.24, -0.3, -1], [1, 0, 0.2]), pose: RELAX };
  return o;
}
