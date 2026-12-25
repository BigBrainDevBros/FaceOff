// Collision world against slow, independent checks. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict'; import { performance } from 'node:perf_hooks';
import { createWorld, brushPlanes } from '../src/sim/world.js'; import { createRng } from '../src/sim/rng.js'; import { MAPS } from '../src/maps/index.js'; import { box, overlaps, randomMap } from './world.kit.mjs';

const faces = (b) => { const p = brushPlanes(b); return p.planes.slice(0, p.real); };

// (a hull keeps 1/64 off every face, which at sharp corners adds up to a little more: hence the 0.06 below)
test('hull sweeps stop at the surface: nothing entered, nothing invented', () => {
  let hits = 0;
  for (let s = 1; s <= 12; s++) {
    const map = randomMap(s), W = createWorld(map), F = map.brushes.map(faces), r = createRng(s * 7), R = (a, b) => a + r.next() * (b - a);
    for (let i = 0; i < 160; i++) {
      const from = [R(-380, 380), R(1, 120), R(-380, 380)], half = i % 4 ? 16 : 2, H = i % 4 ? (i % 2 ? 72 : 54) : 4; if (!W.fits(from, half, H)) { assert.ok(F.some((f) => overlaps(f, from, half, H)), 'fits() said no without a reason'); continue; }
      const to = from.map((v) => v + R(-200, 200)), h = W.hull(from, to, half, H); assert.equal(h.startSolid, false);
      for (const [k, f] of F.entries()) assert.ok(!overlaps(f, h.pos, half, H, 0.01), `seed ${s} try ${i}: inside brush ${k}`);
      if (h.n) { hits++; const l = Math.hypot(...to.map((v, k) => v - from[k])), on = h.pos.map((v, k) => v + (to[k] - from[k]) / l * 0.15); assert.ok(overlaps(faces(h.brush), on, half, H, -0.06), `seed ${s} try ${i}: stopped by nothing (${h.brush.type}, n ${h.n.map((v) => v.toFixed(2))})`); }
      for (let k = 1; k < 8; k++) { const q = from.map((v, j) => v + (h.pos[j] - v) * k / 8); assert.ok(W.fits(q, half, H), 'passed through something on the way'); }
    }
  }
  assert.ok(hits > 500, `only ${hits} hits`);
});

test('rays agree with testing every brush, exitDist gives the thickness', () => {
  for (let s = 20; s < 28; s++) {
    const map = randomMap(s, 60), W = createWorld(map), F = map.brushes.map(faces), r = createRng(s), R = (a, b) => a + r.next() * (b - a);
    for (let i = 0; i < 400; i++) {
      const o = [R(-460, 460), R(1, 200), R(-460, 460)], d = [R(-1, 1), R(-1, 1), R(-1, 1)]; if (i % 5 === 0) d[i % 3] = 0; if (i % 25 === 0) d[(i + 1) % 3] = 0; const l = Math.hypot(...d); for (let k = 0; k < 3; k++) d[k] /= l;
      let best = Infinity, out = 0; for (const f of F) { let a = -Infinity, b = Infinity; for (const q of f) { const x = q[0] * o[0] + q[1] * o[1] + q[2] * o[2] - q[3], n = q[0] * d[0] + q[1] * d[1] + q[2] * d[2]; if (Math.abs(n) < 1e-12) { if (x > 0) b = -Infinity; } else if (n < 0) a = Math.max(a, -x / n); else b = Math.min(b, -x / n); } if (a <= b && a >= 0 && a < best) { best = a; out = b - a; } }
      const h = W.ray(o, d, 800); if (best > 800) assert.equal(h, null); else { assert.ok(h && Math.abs(h.dist - best) < 1e-6, `${h && h.dist} != ${best}`); assert.ok(Math.abs(Math.hypot(...h.n) - 1) < 1e-6 && h.mat && h.brush); if (out > 0.1) assert.ok(Math.abs(W.exitDist(h.brush, h.pos, d) - out) < 0.02, 'thickness'); }
      const e = o.map((v, k) => v + d[k] * 300); assert.equal(W.visible(o, e), best > 300 - 0.01);
    }
  }
});

test('brush flags: clip stops hulls only, glass lets sight through but not bullets', () => {
  const W = createWorld({ brushes: [box([-50, 0, -10], [50, 100, 0], { clip: true }), box([-50, 0, -30], [50, 100, -20], { mat: 'glass' }), box([-50, 0, -60], [50, 100, -50], { noshoot: true }), box([-50, 0, -90], [50, 100, -80], { nohull: true })] });
  const h = W.hull([0, 0, 50], [0, 0, -200], 16, 72); assert.ok(Math.abs(h.pos[2] - 16) < 0.05); assert.equal(h.n[2], 1);
  assert.ok(Math.abs(W.hull([0, 40, 50], [0, 40, -200], 2, 4, { shot: true }).pos[2] - -18) < 0.05, 'grenades ignore clip');
  const r = W.ray([0, 50, 50], [0, 0, -1], 500); assert.equal(r.mat, 'glass'); assert.equal(W.visible([0, 50, 50], [0, 50, -70]), true); assert.equal(W.visible([0, 50, 50], [0, 50, -100]), false);
  assert.equal(W.hull([0, 0, -70], [0, 0, -200], 16, 72, { shot: false }).n, null);
});

test('a hull inside a wall can leave and is not let further in; unstick frees it', () => {
  const W = createWorld({ brushes: [box([-500, -32, -500], [500, 0, 500]), box([-50, 0, -50], [50, 100, 50])] }), p = [60, 0, 0];
  const out = W.hull(p, [90, 0, 0], 16, 72), deeper = W.hull(p, [30, 0, 0], 16, 72); assert.ok(out.startSolid && out.frac === 1); assert.ok(deeper.startSolid && deeper.frac === 0);
  assert.ok(W.unstick(p, 16, 72)); assert.ok(W.fits(p, 16, 72)); assert.ok(p[0] > 65.9 && p[0] < 67);
});

test('queries are fast on the real map', (t) => {
  for (const map of Object.values(MAPS)) {
    const t0 = performance.now(), W = createWorld(map), build = performance.now() - t0, r = createRng(3), R = (a, b) => a + r.next() * (b - a), N = 20000, b = map.bounds, P = Array.from({ length: 400 }, () => [R(b.min[0], b.max[0]), R(1, 150), R(b.min[2], b.max[2])]), T = {};
    let a = performance.now(); for (let i = 0; i < N; i++) { const o = P[i % 400], q = P[(i * 7 + 1) % 400], d = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], l = Math.hypot(...d) || 1; W.ray(o, [d[0] / l, d[1] / l, d[2] / l], 4096); } const ray = (performance.now() - a) / N * 1000;
    a = performance.now(); for (let i = 0; i < N; i++) { const o = P[i % 400]; W.sweep(T, o[0], o[1], o[2], R(-5, 5), -4, R(-5, 5), 16, 72); } const hull = (performance.now() - a) / N * 1000;
    t.diagnostic(`${map.id}: ${map.brushes.length} brushes, build ${build.toFixed(1)} ms, ray ${ray.toFixed(2)} us, hull step ${hull.toFixed(2)} us`); assert.ok(ray < 60 && hull < 60);
  }
});
