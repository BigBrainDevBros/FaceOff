// Navigation helpers for map authors and tests. Pure; not used at run time.
// `node tools/navgen.mjs yard` rebuilds src/maps/yard.nav.js after the map changed.
const STEP = 18, HALF = 16, TALL = 72;

// height of the brush top under a hull centred at x,z (or -Infinity when it does not touch)
function topAt(b, x, z, half) {
  if (x + half <= b.min[0] || x - half >= b.max[0] || z + half <= b.min[2] || z - half >= b.max[2]) return -Infinity;
  if (b.type === 'ramp') {
    const ax = b.dir[1] === 'x' ? 0 : 2, up = b.dir[0] === '+', c = ax ? z : x, e = up ? Math.min(b.max[ax], c + half) : Math.max(b.min[ax], c - half);
    const k = (up ? e - b.min[ax] : b.max[ax] - e) / (b.max[ax] - b.min[ax]);
    return b.min[1] + (b.max[1] - b.min[1]) * k;
  }
  if (b.type === 'convex') for (const p of b.planes) if (Math.abs(p[1]) < 0.01 && p[0] * x + p[2] * z - half * (Math.abs(p[0]) + Math.abs(p[2])) >= p[3]) return -Infinity;
  return b.max[1];
}
export function createWalker(map) {
  const cells = new Map(), C = 128;
  for (const b of map.brushes) for (let i = Math.floor((b.min[0] - 20) / C); i <= Math.floor((b.max[0] + 20) / C); i++) for (let j = Math.floor((b.min[2] - 20) / C); j <= Math.floor((b.max[2] + 20) / C); j++) { const k = i * 1000 + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(b); }
  // floor under the feet when coming from height y, null when a standing player does not fit
  const floor = (x, z, y, step = STEP) => {
    const list = cells.get(Math.floor(x / C) * 1000 + Math.floor(z / C)) || []; let f = -Infinity;
    for (const b of list) { const t = topAt(b, x, z, HALF - 0.05); if (t <= y + step + 0.01 && t > f) f = t; }
    if (f === -Infinity) return null;
    for (const b of list) { const t = topAt(b, x, z, HALF - 0.05); if (t > f + 0.01 && b.min[1] < f + TALL && t > -Infinity) return null; }
    return f;
  };
  // walk a straight line; returns the end height or null when blocked. drop: largest allowed fall
  const walk = (a, b, drop = STEP) => {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.ceil(L / 4)); let y = a[1];
    for (let i = 0; i <= n; i++) { const f = floor(a[0] + ((b[0] - a[0]) * i) / n, a[2] + ((b[2] - a[2]) * i) / n, y); if (f === null || f < y - drop) return null; y = f; }
    return y;
  };
  return { floor, walk };
}
// every reachable standing spot on a grid: Map key -> { x, y, z, dist }
export function flood(map, start, g = 32) {
  const W = createWalker(map), out = new Map(), key = (x, y, z) => `${x},${Math.round(y / 24)},${z}`, D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const sx = Math.round(start[0] / g) * g, sz = Math.round(start[2] / g) * g, heap = [{ x: sx, y: start[1], z: sz, dist: 0 }];
  const push = (n) => { let i = heap.push(n) - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p].dist <= n.dist) break; heap[i] = heap[p]; i = p; } heap[i] = n; };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].dist < heap[c].dist) c++; if (heap[c].dist >= l.dist) break; heap[i] = heap[c]; i = c; } heap[i] = l; } return r; };
  while (heap.length) {
    const c = pop(), k = key(c.x, c.y, c.z); if (out.has(k)) continue; out.set(k, c);
    for (const [dx, dz] of D) { const y = W.walk([c.x, c.y, c.z], [c.x + dx * g, 0, c.z + dz * g], 70); if (y === null) continue; if (!out.has(key(c.x + dx * g, y, c.z + dz * g))) push({ x: c.x + dx * g, y, z: c.z + dz * g, dist: c.dist + g * Math.hypot(dx, dz) }); }
  }
  return out;
}
// seeds first (doors, corners), then fill open floor; links by walking the straight line and dropping redundant ones
export function buildNav(map, seeds, spacing = 146) {
  const W = createWalker(map), spots = [...flood(map, map.spawns[0][0].pos).values()], nodes = [];
  const near = (p, r) => nodes.some((n) => Math.abs(n[1] - p[1]) < 40 && Math.hypot(n[0] - p[0], n[2] - p[2]) < r);
  for (const s of seeds) { const f = W.floor(s[0], s[2], s[1]); if (f === null) throw new Error('nav seed in solid: ' + s); nodes.push([s[0], Math.round(f * 10) / 10, s[2]]); }
  const free = (s) => { for (let r = 16; r <= 96; r += 16) for (let a = 0; a < 8; a++) if (W.walk([s.x, s.y, s.z], [s.x + Math.cos(a * Math.PI / 4) * r, 0, s.z + Math.sin(a * Math.PI / 4) * r]) === null) return r; return 112; };
  for (const s of spots.map((s) => ({ ...s, c: free(s) })).sort((a, b) => b.c - a.c || a.dist - b.dist)) if (s.c > 16 && !near([s.x, s.y, s.z], spacing)) nodes.push([s.x, Math.round(s.y * 10) / 10, s.z]);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), links = [];
  const ok = nodes.map((a) => nodes.map((b) => { if (a === b || d(a, b) > 380) return false; const y = W.walk(a, b), back = W.walk(b, a); return y !== null && back !== null && Math.abs(y - b[1]) < 4 && Math.abs(back - a[1]) < 4; }));
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (ok[i][j]) {
    const L = d(nodes[i], nodes[j]); if (!nodes.some((c, k) => k !== i && k !== j && ok[i][k] && ok[k][j] && d(nodes[i], c) < L && d(c, nodes[j]) < L && d(nodes[i], c) + d(c, nodes[j]) < L * 1.06)) links.push([i, j, 'walk']);
  }
  // ledges: drop down, or jump up to 56 units
  for (let i = 0; i < nodes.length; i++) for (let j = 0; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j], h = a[1] - b[1], flat = Math.hypot(a[0] - b[0], a[2] - b[2]); if (h <= STEP || flat > 200) continue;
    const y = W.walk(a, b, 70); if (y === null || Math.abs(y - b[1]) > 4 || W.walk(a, b) !== null) continue;
    links.push([i, j, 'drop']); if (h <= 56 && flat < 150) links.push([j, i, 'jump']);
  }
  return { nodes, links };
}
