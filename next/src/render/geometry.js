// Geometry batches: everything static is merged into one mesh per surface family.
import * as THREE from 'three';

// texture size in world units per surface family (one repeat)
export const TEXEL = { stucco: 170, brick: 96, stone: 110, conc: 120, flag: 140, sett: 128, asphalt: 90, wood: 92, planks: 92, paint: 120, plate: 48, roof: 150, tile: 64, glass: 200, leaf: 1, fabric: 60, sign: 1, glow: 64, dirt: 150, sand: 120, snow: 190, grate: 48 };
const hexCache = new Map();
export function gamma(hex) { // '#rrggbb' -> 0..255 triple; the shader squares it back to linear
  let c = hexCache.get(hex); if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b].map((v) => Math.sqrt(v) * 255); hexCache.set(hex, c); } return c;
}
export const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const V = [0, 0, 0], N = [0, 0, 0];
export class Batch {
  constructor(look) { this.look = look; this.scale = 1 / (TEXEL[look] || 100); this.pos = []; this.nor = []; this.uv = []; this.col = []; this.smp = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
}
export class Geo {
  constructor() { this.batches = new Map(); this.m = new THREE.Matrix4(); this.id = true; this.shade = 1; }
  batch(look) { let b = this.batches.get(look); if (!b) this.batches.set(look, (b = new Batch(look))); return b; }
  at(pos, yaw = 0, scale = 1) { this.m.makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale)).setPosition(pos[0], pos[1], pos[2]); this.id = false; return this; }
  home() { this.m.identity(); this.id = true; return this; }
  tf(p, w, out) { const e = this.m.elements, x = p[0], y = p[1], z = p[2]; if (this.id) { out[0] = x; out[1] = y; out[2] = z; } else { out[0] = e[0] * x + e[4] * y + e[8] * z + (w ? e[12] : 0); out[1] = e[1] * x + e[5] * y + e[9] * z + (w ? e[13] : 0); out[2] = e[2] * x + e[6] * y + e[10] * z + (w ? e[14] : 0); } return out; }
  // polygon with 3 or 4 corners, counter-clockwise seen from outside. o: tint, uv, n (normals per corner), dirt (number or per corner), turn, shade
  poly(look, pts, o = {}) {
    const b = this.batch(look), base = b.count, k = pts.length, P = pts.map((p) => this.tf(p, 1, [0, 0, 0]));
    let nx = 0, ny = 0, nz = 0;
    { const a = P[0], c = P[k === 4 ? 2 : 1], d = P[1], e = P[k - 1]; const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = e[0] - d[0], vy = e[1] - d[1], vz = e[2] - d[2];
      const wx = k === 4 ? vx : e[0] - a[0], wy = k === 4 ? vy : e[1] - a[1], wz = k === 4 ? vz : e[2] - a[2]; nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    const cx = P.reduce((s, p) => s + p[0], 0) / k, cy = P.reduce((s, p) => s + p[1], 0) / k, cz = P.reduce((s, p) => s + p[2], 0) / k;
    const c = gamma(o.tint || '#ffffff'), sh = Math.sqrt((o.shade || 1) * this.shade), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    for (let i = 0; i < k; i++) {
      const p = P[i]; let n = N; if (o.n) { this.tf(o.n[i], 0, V); const l = Math.hypot(...V) || 1; n[0] = V[0] / l; n[1] = V[1] / l; n[2] = V[2] / l; } else { n[0] = nx; n[1] = ny; n[2] = nz; }
      b.pos.push(p[0], p[1], p[2]); b.nor.push(n[0], n[1], n[2]);
      let u, v; if (o.uv) { u = o.uv[i][0]; v = o.uv[i][1]; } else { if (ay >= ax && ay >= az) { u = p[0]; v = -p[2]; } else if (ax >= az) { u = nx > 0 ? -p[2] : p[2]; v = p[1]; } else { u = nz > 0 ? p[0] : -p[0]; v = p[1]; } if (o.turn) { const t = u; u = v; v = -t; } u *= b.scale; v *= b.scale; }
      b.uv.push(u, v); const d = Array.isArray(o.dirt) ? o.dirt[i] : o.dirt || 0;
      b.col.push(Math.min(255, c[0] * sh), Math.min(255, c[1] * sh), Math.min(255, c[2] * sh), d * 255);
      // light sample point: a little off the surface and towards the middle of the polygon
      let dx = cx - p[0], dy = cy - p[1], dz = cz - p[2]; if (o.inset) { this.tf(o.inset[i], 0, V); dx = V[0]; dy = V[1]; dz = V[2]; } const l = Math.hypot(dx, dy, dz) || 1, q = Math.min(4, l * 0.5) / l; b.smp.push(p[0] + nx * 3 + dx * q, p[1] + ny * 3 + dy * q, p[2] + nz * 3 + dz * q);
    }
    b.idx.push(base, base + 1, base + 2); if (k === 4) b.idx.push(base, base + 2, base + 3);
    return this;
  }
  // Box from two corners. o: tint, bevel, skip ('-z' or list), cell (split size), cull(center,n) -> true hides a cell, dirtTop (height over which dirt fades), turn
  box(look, x0, y0, z0, x1, y1, z1, o = {}) {
    const lo = [x0, y0, z0], hi = [x1, y1, z1], b = Math.min(o.bevel || 0, (x1 - x0) / 2.2, (y1 - y0) / 2.2, (z1 - z0) / 2.2), skip = o.skip || '', cell = o.cell || 1e9;
    for (let ax = 0; ax < 3; ax++) for (const sg of [1, -1]) {
      if (skip.includes((sg > 0 ? '+' : '-') + 'xyz'[ax])) continue;
      const u = (ax + 1) % 3, v = (ax + 2) % 3, a0 = lo[u] + b, a1 = hi[u] - b, c0 = lo[v] + b, c1 = hi[v] - b, nu = Math.max(1, Math.ceil((a1 - a0) / cell)), nv = Math.max(1, Math.ceil((c1 - c0) / cell)), w = sg > 0 ? hi[ax] : lo[ax];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const p = (s, t) => { const q = [0, 0, 0]; q[ax] = w; q[u] = a0 + ((a1 - a0) * s) / nu; q[v] = c0 + ((c1 - c0) * t) / nv; return q; };
        const pts = sg > 0 ? [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)] : [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)];
        if (o.cull) { const n = [0, 0, 0]; n[ax] = sg; if (o.cull(pts, n)) continue; }
        const dirt = o.dirtTop && ax !== 1 ? pts.map((q) => Math.max(0, 1 - (q[1] - y0) / o.dirtTop)) : o.dirt;
        // split faces: only corners on the outer edge move inwards, so neighbours share one light value
        const inset = nu * nv > 1 ? pts.map((q) => { const d = [0, 0, 0]; d[u] = q[u] <= a0 ? 9 : q[u] >= a1 ? -9 : 0; d[v] = q[v] <= c0 ? 9 : q[v] >= c1 ? -9 : 0; return d; }) : null;
        this.poly(look, pts, { ...o, dirt, inset });
      }
    }
    if (b > 0) {
      const edge = { ...o, shade: (o.shade || 1) * (o.edge || 1.12), dirt: 0 };
      for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, v = (ax + 2) % 3; for (const su of [0, 1]) for (const sv of [0, 1]) {
        const n = [0, 0, 0]; n[u] = su ? 1 : -1; n[v] = sv ? 1 : -1; if (skip.includes((su ? '+' : '-') + 'xyz'[u]) || skip.includes((sv ? '+' : '-') + 'xyz'[v])) continue;
        const eu = su ? hi[u] : lo[u], ev = sv ? hi[v] : lo[v], iu = su ? eu - b : eu + b, iv = sv ? ev - b : ev + b, mk = (t, x, y) => { const q = [0, 0, 0]; q[ax] = t; q[u] = x; q[v] = y; return q; }, t0 = lo[ax] + b, t1 = hi[ax] - b;
        if (o.cull) { const m = mk((t0 + t1) / 2, eu, ev); if (o.cull([m, m, m, m], n)) continue; }
        const q = [mk(t0, eu, iv), mk(t0, iu, ev), mk(t1, iu, ev), mk(t1, eu, iv)]; this.poly(look, su === sv ? q : q.slice().reverse(), edge);
      } }
      for (const sx of [0, 1]) for (const sy of [0, 1]) for (const sz of [0, 1]) { const f = (ax, s) => (s ? hi[ax] : lo[ax]), g = (ax, s) => (s ? hi[ax] - b : lo[ax] + b), X = [f(0, sx), g(1, sy), g(2, sz)], Y = [g(0, sx), f(1, sy), g(2, sz)], Z = [g(0, sx), g(1, sy), f(2, sz)]; this.poly(look, (sx + sy + sz) % 2 ? [X, Y, Z] : [X, Z, Y], edge); }
    }
    return this;
  }
  // Round shape around the local y axis from [radius, height] pairs
  lathe(look, prof, seg = 12, o = {}) {
    const c = [o.x || 0, o.y || 0, o.z || 0];
    for (let i = 0; i < seg; i++) { const a0 = (i / seg) * 2 * Math.PI, a1 = ((i + 1) / seg) * 2 * Math.PI, C0 = Math.cos(a0), S0 = Math.sin(a0), C1 = Math.cos(a1), S1 = Math.sin(a1);
      for (let j = 0; j + 1 < prof.length; j++) { const [r0, h0] = prof[j], [r1, h1] = prof[j + 1], l = Math.hypot(r1 - r0, h1 - h0) || 1, nr = (h1 - h0) / l, ny = -(r1 - r0) / l;
        const P = (r, C, S, h) => [c[0] + C * r, c[1] + h, c[2] + S * r], n = (C, S) => [C * nr, ny, S * nr];
        if (r0 < 0.01) this.poly(look, [P(0, C0, S0, h0), P(r1, C0, S0, h1), P(r1, C1, S1, h1)], { ...o, n: [n(C0, S0), n(C0, S0), n(C1, S1)] });
        else if (r1 < 0.01) this.poly(look, [P(r0, C0, S0, h0), P(0, C0, S0, h1), P(r0, C1, S1, h0)], { ...o, n: [n(C0, S0), n(C0, S0), n(C1, S1)] });
        else this.poly(look, [P(r0, C0, S0, h0), P(r1, C0, S0, h1), P(r1, C1, S1, h1), P(r0, C1, S1, h0)], { ...o, n: [n(C0, S0), n(C0, S0), n(C1, S1), n(C1, S1)] }); } }
    return this;
  }
  // Tube along points
  tube(look, pts, r, seg = 6, o = {}) {
    const ring = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), s = new THREE.Vector3(0, 1, 0); if (Math.abs(d.y) > 0.9) s.set(1, 0, 0); const u = s.clone().cross(d).normalize(), v = d.clone().cross(u); return Array.from({ length: seg }, (_, k) => { const t = (k / seg) * 2 * Math.PI, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t)); return { p: [p[0] + n.x * r, p[1] + n.y * r, p[2] + n.z * r], n: [n.x, n.y, n.z] }; }); });
    for (let i = 0; i + 1 < ring.length; i++) for (let k = 0; k < seg; k++) { const a = ring[i][k], b = ring[i][(k + 1) % seg], c = ring[i + 1][(k + 1) % seg], d = ring[i + 1][k]; this.poly(look, [a.p, b.p, c.p, d.p], { ...o, n: [a.n, b.n, c.n, d.n] }); }
    return this;
  }
}
// Corners that agree in place, normal, texture, colour and light sample become one vertex.
export function weld(b) {
  const seen = new Map(), to = [], out = { look: b.look, pos: [], nor: [], uv: [], col: [], smp: [], idx: [] }, n = b.pos.length / 3; let k = 0;
  const F = [['pos', 3, 64], ['nor', 3, 127], ['uv', 2, 2048], ['col', 4, 1], ['smp', 3, 16]];
  for (let i = 0; i < n; i++) { let key = ''; for (const [f, w, q] of F) for (let j = 0; j < w; j++) key += Math.round(b[f][i * w + j] * q) + ','; let v = seen.get(key); if (v === undefined) { seen.set(key, (v = k++)); for (const [f, w] of F) for (let j = 0; j < w; j++) out[f].push(b[f][i * w + j]); } to.push(v); }
  for (let i = 0; i < b.idx.length; i += 3) { const p = to[b.idx[i]], q = to[b.idx[i + 1]], r = to[b.idx[i + 2]]; if (p !== q && q !== r && r !== p) out.idx.push(p, q, r); }
  return out;
}
// Cuts a batch into squares of `size` seen from above, so what is behind the camera or behind a wall costs nothing.
// Batches under `least` triangles stay whole: a draw call would cost more than it saves.
export function tiles(b, size, least) {
  if (b.idx.length / 3 < least) return [b];
  const cells = new Map(); for (let i = 0; i < b.idx.length; i += 3) { const at = (a) => Math.floor((b.pos[b.idx[i] * 3 + a] + b.pos[b.idx[i + 1] * 3 + a] + b.pos[b.idx[i + 2] * 3 + a]) / 3 / size + 0.5), q = at(0) * 1000 + at(2); let c = cells.get(q); if (!c) cells.set(q, (c = [])); c.push(b.idx[i], b.idx[i + 1], b.idx[i + 2]); }
  // crumbs join the fullest neighbour
  for (const [q, c] of [...cells].sort((x, y) => x[1].length - y[1].length)) { if (c.length / 3 >= least / 6 || cells.size === 1) continue; let best = null; for (const d of [1, -1, 1000, -1000, 1001, -1001, 999, -999]) { const o = cells.get(q + d); if (o && (!best || o.length > best.length)) best = o; } if (best) { for (const v of c) best.push(v); cells.delete(q); } }
  return [...cells.values()].map((idx) => { const o = { look: b.look, pos: [], nor: [], uv: [], col: [], smp: [], idx: [] }, to = new Map(); for (const v of idx) { let k = to.get(v); if (k === undefined) { to.set(v, (k = o.pos.length / 3)); for (let j = 0; j < 3; j++) { o.pos.push(b.pos[v * 3 + j]); o.nor.push(b.nor[v * 3 + j]); o.smp.push(b.smp[v * 3 + j]); } o.uv.push(b.uv[v * 2], b.uv[v * 2 + 1]); for (let j = 0; j < 4; j++) o.col.push(b.col[v * 4 + j]); } o.idx.push(k); } return o; });
}
export function toBuffer(b) {
  const g = new THREE.BufferGeometry(), n = b.pos.length / 3, light = new Uint8Array(n * 4).fill(150);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3));
  const nr = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nr[i * 4 + k] = Math.round(b.nor[i * 3 + k] * 127);
  g.setAttribute('normal', new THREE.BufferAttribute(nr, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(b.col), 4, true)); g.setAttribute('aLight', new THREE.BufferAttribute(light, 4, true));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
Geo.prototype.save = function (x, y, z, fn) { const m = this.m.clone(); this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)); this.id = false; fn(); this.m.copy(m); return this; };
