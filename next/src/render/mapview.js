// Turns a map definition into merged, dressed and lit geometry. buildMapView keeps the result, so the menu backdrop
// and every match on the same map share one build.
import * as THREE from 'three';
import { Geo, toBuffer } from './geometry.js';
import { PROPS, FITTED, setBase, hipRoof } from './models.js';
import { createMaterials } from './materials.js';
import { createBake } from './bake.js';
import { lookOf } from './look.js';

const FAR = new Set(['house', 'tower', 'crane', 'cypress', 'pylon', 'poplar', 'fir']);

// point-in-solid test over the brushes that are drawn as plain faces
function solidTest(list) {
  const C = 160, cells = new Map(); for (const b of list) for (let i = Math.floor(b.min[0] / C); i <= Math.floor(b.max[0] / C); i++) for (let k = Math.floor(b.min[2] / C); k <= Math.floor(b.max[2] / C); k++) { const q = i * 4096 + k; if (!cells.has(q)) cells.set(q, []); cells.get(q).push(b); }
  return (x, y, z) => { const l = cells.get(Math.floor(x / C) * 4096 + Math.floor(z / C)); if (l) for (const b of l) { if (x <= b.min[0] || x >= b.max[0] || y <= b.min[1] || y >= b.max[1] || z <= b.min[2] || z >= b.max[2]) continue; if (b.type === 'ramp') { const a = b.dir[1] === 'x' ? 0 : 2, v = a ? z : x, t = b.dir[0] === '+' ? (v - b.min[a]) / (b.max[a] - b.min[a]) : (b.max[a] - v) / (b.max[a] - b.min[a]); if (y >= b.min[1] + t * (b.max[1] - b.min[1])) continue; } if (b.type === 'convex' && b.planes.some((p) => p[0] * x + p[1] * y + p[2] * z >= p[3])) continue; return true; } return false; };
}

// leaning sides of a heap or a boulder; soft heaps get rounded light, rocks keep their edges and carry `cap` (snow) on top
function heap(g, b) {
  const n = b.verts.length / 2, F = (i) => b.verts[(i % n) * 2], T = (i) => b.verts[(i % n) * 2 + 1], cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, mid = (a, c, k) => a.map((v, j) => v + (c[j] - v) * k), up = b.cap ? 0.62 : 1;
  const nor = (p) => { const x = p[0] - cx, z = p[2] - cz, l = Math.hypot(x, z) || 1; return [x / l, 0.75, z / l]; }, soft = (q) => (b.soft ? { n: q.map(nor) } : {});
  for (let i = 0; i < n; i++) { const a = F(i), c = F(i + 1), d = T(i + 1), e = T(i), h = 3; let k0 = 0;
    for (let s = 1; s <= h; s++) { const k = (s / h) * up, q = [mid(c, d, k0), mid(a, e, k0), mid(a, e, k), mid(c, d, k)]; g.poly(b.look, q, { tint: b.tint, dirt: s === 1 ? [0.6, 0.6, 0.15, 0.15] : 0.1, ...soft(q) }); k0 = k; }
    if (b.cap) { const q = [mid(c, d, up - 0.12 * (i % 2)), mid(a, e, up - 0.12 * ((i + 1) % 2)), e, d]; g.poly('snow', q, { tint: b.cap, n: q.map(nor) }); }
    g.poly(b.cap ? 'snow' : b.look, [d, e, [cx, b.max[1], cz]], { tint: b.cap || b.tint, shade: 1.05, n: [[0, 1, 0], [0, 1, 0], [0, 1, 0]] }); }
}

export function buildGeometry(map) {
  const near = new Geo(), far = new Geo(), drawn = map.brushes.filter((b) => !b.clip), solid = solidTest(drawn.filter((b) => !b.hide && !b.model)), any = solidTest(drawn);
  const cull = (pts, n) => { let cx = 0, cy = 0, cz = 0; for (const p of pts) { cx += p[0] / pts.length; cy += p[1] / pts.length; cz += p[2] / pts.length; } for (const [k, p] of [[0, pts[0]], ...pts.map((p) => [0.94, p])]) { const x = cx + (p[0] - cx) * k + n[0] * 0.5, y = cy + (p[1] - cy) * k + n[1] * 0.5, z = cz + (p[2] - cz) * k + n[2] * 0.5; if (!solid(x, y, z)) return false; } return true; };
  for (const b of drawn) {
    if (b.hide) continue; const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, o = { tint: b.tint, bevel: b.bevel, cell: 48, cull };
    if (b.model && FITTED[b.model]) { near.at([(x0 + x1) / 2, y0, (z0 + z1) / 2], 0); setBase(THREE, near.m.clone()); FITTED[b.model](near, x1 - x0, y1 - y0, z1 - z0, b); near.home(); continue; }
    if (b.type === 'ramp') {
      const ax = b.dir[1] === 'x', up = b.dir[0] === '+', L = ax ? x1 - x0 : z1 - z0, S = Math.hypot(L, y1 - y0) / L, n = Math.max(1, Math.round(L / 40)), wd = ax ? z1 - z0 : x1 - x0, m = Math.max(1, Math.round(wd / 60)), roof = b.look === 'roof', sc = 1 / (roof ? 150 : 120);
      const P = (t, w, y) => { const a = up ? t * L : L - t * L; return ax ? [x0 + a, y, z0 + w * wd] : [x0 + w * wd, y, z0 + a]; }, Y = (t) => y0 + (y1 - y0) * t, flip = ax === up; // keeps every face outward
      const put = (q, uv) => near.poly(b.look, flip ? q : q.slice().reverse(), { tint: b.tint, uv: uv && (flip ? uv : uv.slice().reverse()) });
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const t0 = i / n, t1 = (i + 1) / n, w0 = j / m, w1 = (j + 1) / m; put([P(t0, w1, Y(t0)), P(t1, w1, Y(t1)), P(t1, w0, Y(t1)), P(t0, w0, Y(t0))], [[w1 * wd * sc, t0 * L * S * sc], [w1 * wd * sc, t1 * L * S * sc], [w0 * wd * sc, t1 * L * S * sc], [w0 * wd * sc, t0 * L * S * sc]]); }
      for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; put([P(t0, 0, y0), P(t0, 0, Y(t0) + 0.01), P(t1, 0, Y(t1)), P(t1, 0, y0)]); put([P(t0, 1, y0), P(t1, 1, y0), P(t1, 1, Y(t1)), P(t0, 1, Y(t0) + 0.01)]); }
      put([P(1, 0, y0), P(1, 0, y1), P(1, 1, y1), P(1, 1, y0)]); if (roof) put([P(0, 0, y0 + 0.2), P(1, 0, y0 + 0.2), P(1, 1, y0 + 0.2), P(0, 1, y0 + 0.2)]); continue;
    }
    if (b.slope) { heap(near, b); continue; }
    if (b.type === 'convex') { const pts = []; for (let i = 0; i < b.verts.length; i += 2) pts.push(b.verts[i]); const c = [(x0 + x1) / 2, (z0 + z1) / 2], e = (b.bevel || 0), I = pts.map((p) => { const d = Math.hypot(p[0] - c[0], p[2] - c[1]); return [p[0] - (p[0] - c[0]) * e / d, y1, p[2] - (p[2] - c[1]) * e / d]; });
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], ip = I[i], iq = I[(i + 1) % pts.length]; near.poly(b.look, [[q[0], y0, q[2]], [p[0], y0, p[2]], [p[0], y1 - e, p[2]], [q[0], y1 - e, q[2]]], { tint: b.tint, dirt: [0.6, 0.6, 0.1, 0.1] }); if (e) near.poly(b.look, [[q[0], y1 - e, q[2]], [p[0], y1 - e, p[2]], ip, iq], { tint: b.tint, shade: 1.1 }); near.poly(b.mat === 'concrete' && b.look === 'stone' && y1 > 20 ? 'asphalt' : b.look, [iq, ip, [c[0], y1, c[1]]], { tint: b.look === 'stone' ? '#5a4a38' : b.tint }); if (b.look === 'stone') { const k = 0.82, J = (v) => [c[0] + (v[0] - c[0]) * k, y1 + 0.2, c[1] + (v[2] - c[1]) * k], ap = [ip[0], y1 + 0.2, ip[2]], aq = [iq[0], y1 + 0.2, iq[2]]; near.poly(b.look, [aq, ap, J(ip), J(iq)], { tint: b.tint }); } } continue; }
    const wall = y1 - y0 > 90 && y0 < 70; near.box(b.look, x0, y0, z0, x1, y1, z1, { ...o, dirtTop: wall ? 64 : 0, skip: y0 < 0 ? '-y' : '' });
  }
  const lamps = [], glow = (pos, color, power, range, dir) => lamps.push({ pos, color, power, range, dir });
  for (const p of map.props) { const f = PROPS[p.kind]; if (!f) { console.warn('unknown prop', p.kind); continue; } const g = FAR.has(p.kind) ? far : near; if (p.kind === 'stairs') g.home(); else g.at(p.pos, p.yaw, p.scale || 1); f(g, p); g.home();
    if (p.kind === 'hanglamp') glow([p.pos[0], p.pos[1] - 42, p.pos[2]], [1, 0.8, 0.55], 3.2, 380); if (p.kind === 'walllamp') glow([p.pos[0] + Math.sin(p.yaw) * 14, p.pos[1] - 3, p.pos[2] + Math.cos(p.yaw) * 14], [1, 0.74, 0.46], 3.2, 270);
    if (p.lit) glow([p.pos[0] + Math.sin(p.yaw) * 8, p.pos[1] + p.h / 2, p.pos[2] + Math.cos(p.yaw) * 8], [0.8, 0.88, 1], 2.6, 460, [Math.sin(p.yaw), 0, Math.cos(p.yaw)]); }
  // soft dark line where things stand on the ground
  const c = near.batch('contact');
  for (const b of drawn) { if (b.hide || b.max[1] - b.min[1] < 16 || b.min[1] < 0 || b.type === 'ramp') continue; const [x0, y0, z0] = b.min, [x1, , z1] = b.max, big = !b.model, w = big ? 26 : 15, a = big ? 0.42 : 0.62, y = y0 + 0.25;
    if (b.type === 'convex') { const pts = b.verts.filter((_, i) => i % 2 === 0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], k = 1 + (w * 2) / (x1 - x0), O = (v) => [cx + (v[0] - cx) * k, y, cz + (v[2] - cz) * k]; near.poly('contact', [[p[0], y, p[2]], [q[0], y, q[2]], O(q), O(p)], { dirt: [a, a, 0, 0] }); } continue; }
    if (!big && any((x0 + x1) / 2, y0 - 2, (z0 + z1) / 2)) near.poly('contact', [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], { dirt: 0.9 });
    for (const [ax, sg] of [[0, 1], [0, -1], [2, 1], [2, -1]]) { const u0 = ax ? x0 : z0, u1 = ax ? x1 : z1, at = ax ? (sg > 0 ? z1 : z0) : (sg > 0 ? x1 : x0), n = Math.max(1, Math.ceil((u1 - u0) / 24)), P = (u, d) => (ax ? [u, y, at + sg * d] : [at + sg * d, y, u]);
      for (let i = 0; i < n; i++) { const s = u0 + ((u1 - u0) * i) / n, e = u0 + ((u1 - u0) * (i + 1)) / n, m = P((s + e) / 2, w * 0.6); if (!any(m[0], y0 - 2, m[2]) || any(m[0], y0 + 6, m[2])) continue; const q = [P(s, 0), P(e, 0), P(e, w), P(s, w)], fl = ax ? sg > 0 : sg < 0; near.poly('contact', fl ? q.slice().reverse() : q, { dirt: fl ? [0, 0, a, a] : [a, a, 0, 0] }); }
      if (!big) for (const [u, du] of [[u0, -1], [u1, 1]]) { if (ax) continue; const p = P(u, 0), q = P(u, w), m = P(u + du * w * 0.5, w * 0.5); if (!any(m[0], y0 - 2, m[2]) || any(m[0], y0 + 6, m[2])) continue; const r = P(u + du * w * 0.72, w * 0.72), s = P(u + du * w, 0), t = [[p, s, r], [p, r, q]]; for (const T of t) { const up = (T[1][2] - T[0][2]) * (T[2][0] - T[0][0]) - (T[1][0] - T[0][0]) * (T[2][2] - T[0][2]) > 0; near.poly('contact', up ? T : [T[0], T[2], T[1]], { dirt: [a, 0, 0] }); } } }
  }
  return { near, far, lamps, any, solid, contact: c };
}

export function buildMapView(map, renderer) {
  const cache = renderer.views || (renderer.views = new Map()); let v = cache.get(map); if (!v) { v = create(map, renderer); cache.set(map, v); }
  v.show(); return v;
}
function create(map, R) {
  const t0 = performance.now(), mats = createMaterials(R, map), geo = buildGeometry(map), /* materials first: they lay out the sign atlas */ group = new THREE.Group(), meshes = []; group.name = 'map'; let tris = 0;
  for (const [g, isFar] of [[geo.near, false], [geo.far, true]]) for (const [look, b] of g.batches) {
    if (!b.count) continue; const contact = look === 'contact', geom = toBuffer(b), mesh = new THREE.Mesh(geom, contact ? mats.contact : mats.M[look] || mats.M.stone); mesh.name = look; mesh.matrixAutoUpdate = false; tris += b.idx.length / 3;
    if (contact) mesh.renderOrder = 1; else { const L = geom.attributes.aLight.array; if (isFar) for (let i = 0; i < L.length; i += 4) { L[i] = 74; L[i + 1] = 72; L[i + 2] = 68; L[i + 3] = 215; } else { meshes.push({ mesh, batch: b, look }); if (look !== 'glow' && look !== 'sign') { mesh.layers.enable(2); if (look !== 'leaf') mesh.layers.enable(3); mesh.castShadow = look !== 'glass' || true; } } mesh.receiveShadow = !isFar && look !== 'glow'; }
    group.add(mesh); if (contact || isFar) b.smp = null; b.pos = b.nor = b.uv = b.col = b.idx.length ? null : null;
  }
  for (const m of meshes) Object.defineProperty(m.batch, 'count', { value: m.mesh.geometry.attributes.position.count });
  const buildMs = performance.now() - t0, k = map.sun.intensity / Math.PI, col = new THREE.Color(map.sun.color); let bake = null, users = 0, dead = false;
  const view = { group, map, ready: false, stats: { buildMs: Math.round(buildMs), triangles: tris, meshes: group.children.length, bakeMs: 0 }, get probe() { return bake && bake.probe.sample ? bake.probe : null; }, lamps: geo.lamps,
    setLow(low) { mats.setLow(low); },
    show() { users++; if (!dead && !group.parent) { R.scene.add(group); R.mapShown(view); } }, update() {}, onEvent() {},
    // called by the renderer once per frame until the light is ready
    prepare(n) { if (view.ready || !view.loaded) return; const t = performance.now(); if (!bake) { bake = createBake(R.gl, R.scene, map, meshes, geo.lamps, geo.solid, [col.r * k, col.g * k, col.b * k], lookOf(map).env); view.stats.vertices = bake.vertices; } if (bake.step(n)) { view.ready = true; } view.stats.bakeMs = Math.round(view.stats.bakeMs + performance.now() - t); },
    dispose() { users = Math.max(0, users - 1); if (!users) { R.scene.remove(group); R.mapShown(null); } },
    destroy() { dead = true; R.scene.remove(group); for (const m of group.children) m.geometry.dispose(); mats.dispose(); } };
  group.visible = false; mats.ready.then(() => { view.loaded = true; group.visible = true; R.shadowsDirty(); });
  return view;
}
export { hipRoof };
