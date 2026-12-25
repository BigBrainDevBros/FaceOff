// The drawn map: a budget for its triangles, sound numbers, tiles that lose nothing, and agreement with what stops a bullet.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MAPS } from '../src/maps/index.js'; import { createWorld } from '../src/sim/world.js'; import { buildGeometry, meshesOf } from '../src/render/mapgeo.js';

const SKIP = new Set(['contact', 'leaf', 'sign']), S = 48; // shadows, leaves and lettering stop nothing
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function random(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// distance to the first front face along a ray, over a grid of columns
function tracer(batches) {
  const cells = new Map();
  for (const [look, b] of batches) if (!SKIP.has(look)) for (let i = 0; i < b.idx.length; i += 3) {
    const v = [0, 1, 2].map((j) => b.pos.slice(b.idx[i + j] * 3, b.idx[i + j] * 3 + 3)), t = [v[0], sub(v[1], v[0]), sub(v[2], v[0])], lo = (a) => Math.floor(Math.min(v[0][a], v[1][a], v[2][a]) / S), hi = (a) => Math.floor(Math.max(v[0][a], v[1][a], v[2][a]) / S);
    for (let x = lo(0); x <= hi(0); x++) for (let z = lo(2); z <= hi(2); z++) { const k = x * 10007 + z, c = cells.get(k); if (c) c.push(t); else cells.set(k, [t]); }
  }
  return (o, d, far) => {
    let best = far, x = Math.floor(o[0] / S), z = Math.floor(o[2] / S), t = 0; const sx = d[0] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1, dx = Math.abs(S / d[0]), dz = Math.abs(S / d[2]); let tx = ((x + (sx > 0)) * S - o[0]) / d[0], tz = ((z + (sz > 0)) * S - o[2]) / d[2];
    while (t <= best) {
      for (const [a, e1, e2] of cells.get(x * 10007 + z) || []) { const p = cross(d, e2), det = dot(e1, p); if (det < 1e-9) continue; const s = sub(o, a), u = dot(s, p) / det; if (u < 0 || u > 1) continue; const q = cross(s, e1), w = dot(d, q) / det; if (w < 0 || u + w > 1) continue; const r = dot(e2, q) / det; if (r > 0.01 && r < best) best = r; }
      if (tx < tz) { t = tx; tx += dx; x += sx; } else { t = tz; tz += dz; z += sz; }
    }
    return best;
  };
}

for (const map of Object.values(MAPS)) {
  const geo = buildGeometry(map), batches = [...geo.near.batches, ...geo.far.batches], tris = (list) => list.reduce((n, b) => n + b.idx.length / 3, 0), all = tris(batches.map((b) => b[1]));
  test(`${map.id}: triangles stay within the budget and hold sound numbers`, () => {
    assert.ok(all < 165000, `${all} triangles`);
    for (const [look, b] of batches) if (look !== 'sign') { assert.ok(b.pos.every(Number.isFinite), look); assert.ok(b.idx.every((i) => i < b.pos.length / 3), look); }
  });
  test(`${map.id}: tiles keep every triangle and stay few`, () => {
    const list = meshesOf(geo); const area = (bs) => bs.reduce((n, b) => { for (let i = 0; i < b.idx.length; i += 3) { const v = [0, 1, 2].map((j) => b.pos.slice(b.idx[i + j] * 3, b.idx[i + j] * 3 + 3)); n += Math.hypot(...cross(sub(v[1], v[0]), sub(v[2], v[0]))) / 2; } return n; }, 0);
    const some = (l) => l.filter(([look]) => look !== 'sign').map((x) => x[1]), a = area(some(batches)), b = area(some(list.map((m) => [m.look, m.batch]))); assert.ok(Math.abs(a - b) < a * 1e-6, `${a} against ${b}`); assert.ok(all - tris(list.map((m) => m.batch)) < 200, 'only slivers without area go'); assert.ok(list.length < 260, `${list.length} meshes`);
  });
  test(`${map.id}: what you see is what stops a bullet`, () => {
    const W = createWorld(map), mesh = tracer(geo.near.batches), rnd = random(7), N = map.nav.nodes, FAR = 1800, by = new Map(); let n = 0, open = 0, air = 0;
    for (let i = 0; i < 30000; i++) {
      const a = N[Math.floor(rnd() * N.length)], yaw = rnd() * 6.2832, p = (rnd() - 0.5) * 0.5, d = [Math.cos(yaw) * Math.cos(p), Math.sin(p), Math.sin(yaw) * Math.cos(p)], o = [a[0], a[1] + 24 + rnd() * 46, a[2]];
      const h = W.ray(o, d, FAR), hit = h ? h.dist : FAR, seen = mesh(o, d, FAR); n++; if (seen < hit - 7) open++; // drawn, but a bullet flies on
      if (h) { const out = seen > hit + W.exitDist(h.brush, h.pos, d) + 1, k = h.brush.model || h.brush.look, e = by.get(k) || [0, 0]; e[0]++; if (out) { e[1]++; air++; } by.set(k, e); } // stopped by a thing whose picture the eye looks past
    }
    assert.ok(open / n < 0.05, `drawn but not solid: ${(open / n * 100).toFixed(1)}%`); assert.ok(air / n < 0.02, `solid but not drawn: ${(air / n * 100).toFixed(1)}%`);
    for (const [k, [m, e]] of by) if (m > 400) assert.ok(e / m < 0.25, `${k}: ${e} of ${m} hits are in plain air`);
  });
}
