// Building blocks shared by every weapon model: colours, a kit that collects parts, and small makers for rails, magazines, screws. Owner: models.
// Metres, muzzle towards -Z, pistol grip at the origin. `lod: 1` skips bevels and everything inside fine().
import * as THREE from 'three';
import { extrude, box, lathe, sweep, spline, place, rgb, Soup } from './geo.js';

export const C = { blued: rgb('#404347'), park: rgb('#494c50'), dark: rgb('#1b1c1e'), black: rgb('#26282b'), poly: rgb('#2d2f32'), rub: rgb('#1e1f20'), wood: rgb('#94603a'), bake: rgb('#5a2f1c'), alu: rgb('#46494d'), silver: rgb('#b9bcc0'), nickel: rgb('#8f9397'), brass: rgb('#c79a4a'), copper: rgb('#b06a42'), green: rgb('#5a6444'), tan: rgb('#8d7a5b'), olive: rgb('#4c5136'), grey: rgb('#7b8086'), red: rgb('#a3342a'), white: rgb('#d8d6cc'), glass: rgb('#1d2f45'), amber: rgb('#7a4a1c') };

export class Kit {
  constructor(lod) { this.lod = lod; this.parts = new Map(); this.part('body'); this.seg = (n) => (lod ? Math.max(5, Math.round(n * 0.45)) : n); this.b = lod ? 0 : 1; }
  part(name, pivot = [0, 0, 0]) { if (!this.parts.has(name)) this.parts.set(name, { pivot, mats: {} }); this.cur = this.parts.get(name); return this; }
  add(mat, s) { (this.cur.mats[mat] ||= new Soup()).add(s); return this; }
  fine(f) { if (!this.lod) f(); } // details that only the first person sees
}
export const E = (k, m, col, prof, w, o = {}) => k.add(m, extrude(col, prof, w, { seg: k.lod ? 1 : 4, ...o, b: k.lod ? 0 : o.b ?? 0.0009 }));
export const B = (k, m, col, w, h, l, c, o = {}) => k.add(m, box(col, w, h, l, c, { seg: k.lod ? 1 : 4, ...o, b: k.lod ? 0 : o.b ?? 0.0008 }));
export const L = (k, m, col, prof, seg, o = {}) => k.add(m, lathe(col, prof, k.seg(seg), { ...o, b: k.lod ? 0 : o.b ?? 0.0006 }));
// cylinder along x (pins, rivets, knobs)
export const pinX = (k, m, col, r, x0, x1, y, z, seg = 10) => k.add(m, place(lathe(col, [[x0, 0], [x0, r], [x1, r], [x1, 0]], k.seg(seg), { b: k.lod ? 0 : 0.0004 }), [0, y, z], [0, Math.PI / 2, 0]));
export const pinY = (k, m, col, r, y0, y1, x, z, seg = 10) => k.add(m, place(lathe(col, [[y0, 0], [y0, r], [y1, r], [y1, 0]], k.seg(seg), { b: k.lod ? 0 : 0.0004 }), [x, 0, z], [-Math.PI / 2, 0, 0]));
// flat strip bent along a side-view path, for trigger guards and levers
export const strip = (k, m, col, path, w, t, x = 0, n = 14) => k.add(m, sweep(col, spline(path.map((p) => [x, p[1], p[0]]), k.lod ? 6 : n), [[-w / 2, -t / 2], [w / 2, -t / 2], [w / 2, t / 2], [-w / 2, t / 2]], { up: [1, 0, 0], smooth: false }));
// accessory rail along z at height y (top) with cross slots; turned by `roll` around (0, cy)
export function rail(k, col, z0, z1, y, cy = 0, roll = 0, w = 0.0205, fine = 1) {
  const S = new Soup(), T = (s) => (roll || cy ? s.xf(new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeRotationZ(roll))) : s), l = Math.abs(z1 - z0);
  S.add(box(col, w * 0.74, 0.004, l, [0, y - 0.0035, (z0 + z1) / 2], { b: 0 }));
  if (k.lod) S.add(box(col, w, 0.004, l, [0, y - 0.001, (z0 + z1) / 2], { b: 0 }));
  else for (let z = Math.min(z0, z1) + 0.0035; z < Math.max(z0, z1) - 0.002; z += 0.01) S.add(extrude(col, [[z - 0.0026, y - 0.003], [z + 0.0026, y - 0.003], [z + 0.0026, y + 0.0012], [z - 0.0026, y + 0.0012]], w, { b: fine ? 0.0006 : 0 }));
  k.add('steel', T(S));
}
// curved box magazine: centre line from (z, y), first heading `a0`, bending by `bend` over length len; dz = depth, w = width
export function magazine(k, mat, col, { z, y, a0, bend, len, dz, w, ribs = 0, b = 0.002, plate = 0.006, n = 10, plateCol = col }) {
  const F = [], K = [], Q = []; let p = [z, y]; const st = k.lod ? 4 : n;
  for (let i = 0; i <= st; i++) { const a = a0 + bend * i / st, t = [-Math.sin(a), -Math.cos(a)], s = [-Math.cos(a), Math.sin(a)]; F.push([p[0] + s[0] * dz / 2, p[1] + s[1] * dz / 2]); K.push([p[0] - s[0] * dz / 2, p[1] - s[1] * dz / 2]); Q.push({ p: p.slice(), t, s }); p = [p[0] + t[0] * len / st, p[1] + t[1] * len / st]; }
  E(k, mat, col, [...F, ...K.slice().reverse()], w, { b, r: 0 });
  k.fine(() => { for (let r = 0; r < ribs; r++) { const o = ((r + 0.5) / ribs - 0.5) * dz * 0.86, h = dz * 0.028, pts = (d) => Q.slice(1, -1).map((q) => [q.p[0] + q.s[0] * (o + d), q.p[1] + q.s[1] * (o + d)]); E(k, mat, col, [...pts(h), ...pts(-h).reverse()], w + 0.0024, { b: 0.0011 }); } });
  const e = Q[Q.length - 1], g = (u, v) => [e.p[0] + e.s[0] * u + e.t[0] * v, e.p[1] + e.s[1] * u + e.t[1] * v], h = dz / 2 + 0.003; E(k, mat, plateCol, [g(h, -0.001), g(-h, -0.001), g(-h, plate), g(h, plate)], w + 0.004, { b: 0.0012 });
  return { end: e.p, path: Q };
}
export const screw = (k, x, y, z, r = 0.0028) => k.fine(() => { pinX(k, 'steel', C.nickel.map((v) => v * 0.35), r, x > 0 ? x - 0.001 : x - 0.0008, x > 0 ? x + 0.0008 : x + 0.001, y, z, 10); });
// pistol grip side ridges
export const ribsY = (k, m, col, z0, y0, dz, dy, n, len, w, tilt = 0) => k.fine(() => { for (let i = 0; i < n; i++) { const z = z0 + dz * i, y = y0 + dy * i, c = Math.cos(tilt) * len / 2, s = Math.sin(tilt) * len / 2, h = 0.0011; E(k, m, col, [[z - c - s * 0.02, y - s - h], [z + c, y + s - h], [z + c, y + s + h], [z - c, y - s + h]], w, { b: 0.0007, wear: 0.25 }); } });
export const sph = (r, n) => { const pos = [], nor = [], idx = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const a = Math.PI * i / n, b = 2 * Math.PI * j / n, v = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; nor.push(...v); pos.push(...v.map((q) => q * r)); } for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, b = a + n + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); } return { pos, nor, idx }; };
