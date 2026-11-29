#!/usr/bin/env node
// Builds the code-made knives (src/meta/knife.js) without a browser and checks the
// meshes: finite numbers, unit normals, sane size, a triangle budget, and that every
// knife has a grip and a view pose.  usage: node tools/knife-check.js
const path = require('path');
const reg = [];
globalThis._foM = { T: (zh) => zh, register: (m) => reg.push(m), data: { knives: [], knife: 'stock' } };
require(path.resolve(__dirname, '../src/meta/knife.js'));
const K = globalThis._foM.knife;
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else { fails++; console.error('FAIL ' + m); } };
ok(K.KNIVES.length >= 3 && K.KNIVES[0].id === 'stock', 'stock knife first, at least three knives');
for (const k of K.KNIVES) {
  ok(k.grip && k.grip.at.length === 2 && k.view && k.view.hand.length === 3, k.id + ': grip and view pose');
  ok(k.price >= 0 && k.zh && k.en, k.id + ': name and price');
  if (!k.build) continue;
  const b = k.build(), meshes = Object.assign({ full: b.full }, b.parts || {});
  for (const n in meshes) {
    const d = meshes[n].data(), P = d.position, N = d.normal;
    let fin = true, unit = true, mn = [9, 9, 9], mx = [-9, -9, -9];
    for (let i = 0; i < P.length; i++) { if (!isFinite(P[i]) || !isFinite(N[i])) fin = false; mn[i % 3] = Math.min(mn[i % 3], P[i]); mx[i % 3] = Math.max(mx[i % 3], P[i]); }
    for (let i = 0; i < N.length; i += 3) if (Math.abs(Math.hypot(N[i], N[i + 1], N[i + 2]) - 1) > 1e-3) unit = false;
    ok(fin, k.id + '.' + n + ': finite');
    ok(unit, k.id + '.' + n + ': unit normals');
    ok(d.tris > 10 && d.tris < 4000, k.id + '.' + n + ': ' + d.tris + ' triangles');
    ok(mx[2] - mn[2] < 0.4 && mx[0] - mn[0] < 0.05 && mx[1] - mn[1] < 0.2, k.id + '.' + n + ': size ' + [0, 1, 2].map((a) => (mx[a] - mn[a]).toFixed(3)).join(' x '));
    ok(d.pbr.length === P.length && d.color.length === P.length && d.index.length === P.length / 3, k.id + '.' + n + ': attribute sizes');
  }
  if (b.parts) ok(b.full.data().tris === Object.values(b.parts).reduce((s, m) => s + m.data().tris, 0), k.id + ': the full model is the sum of its parts');
  ok(b.tip && b.tip.length === 3, k.id + ': tip point');
}
console.log('knife models: ' + passes + ' passed, ' + fails + ' failed');
process.exit(fails ? 1 : 0);
