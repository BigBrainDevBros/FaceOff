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
  // keep only what can be reached and left again: a gap behind a crate must not become a goal for a bot
  const reach = (dir) => { const seen = new Set([0]), q = [0]; while (q.length) { const c = q.pop(); for (const [i, j, k] of links) for (const [f, t] of k === 'walk' ? [[i, j], [j, i]] : dir ? [[i, j]] : [[j, i]]) if (f === c && !seen.has(t)) { seen.add(t); q.push(t); } } return seen; };
  const out = reach(1), back = reach(0), keep = nodes.map((_, i) => i).filter((i) => out.has(i) && back.has(i)), at = new Map(keep.map((i, n) => [i, n]));
  return { nodes: keep.map((i) => nodes[i]), links: links.filter(([i, j]) => at.has(i) && at.has(j)).map(([i, j, k]) => [at.get(i), at.get(j), k]), dropped: nodes.filter((_, i) => !at.has(i)) };
}

// ---- routes ---------------------------------------------------------------------------------------------------------
// Walks from the first to the last point through every one in between, keeps off the walls, then drops the points a
// straight walk does not need. Returns [[x, y, z], ...].
export function buildRoute(map, via, g = 32) {
  const W = createWalker(map), D = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], out = [], snap = (p) => { for (let r = 0; r <= 2; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const x = (Math.round(p[0] / g) + i) * g, z = (Math.round(p[2] / g) + j) * g, y = W.floor(x, z, p[1]); if (y !== null && Math.abs(y - p[1]) < 24) return [x, y, z]; } throw new Error('route point in solid: ' + p); };
  const tight = (x, y, z) => { let n = 0; for (const [i, j] of D) if (W.walk([x, y, z], [x + i * g, 0, z + j * g], 70) === null) n++; return 1 + n * 0.25; };
  for (let s = 0; s + 1 < via.length; s++) {
    const a = snap(via[s]), b = snap(via[s + 1]), key = (p) => `${p[0]},${Math.round(p[1] / 24)},${p[2]}`, best = new Map([[key(a), 0]]), from = new Map(), done = new Set(), open = [[0, a]]; let end = null;
    while (open.length) {
      let m = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i; const [, c] = open.splice(m, 1)[0], k = key(c); if (done.has(k)) continue; done.add(k); if (k === key(b)) { end = c; break; }
      for (const [i, j] of D) { const q = [c[0] + i * g, 0, c[2] + j * g], y = W.walk(c, q); if (y === null) continue; q[1] = y; const back = W.walk(q, c); if (back === null) continue; const n = key(q), d = best.get(k) + g * Math.hypot(i, j) * tight(...q); if (d < (best.get(n) ?? Infinity)) { best.set(n, d); from.set(n, c); open.push([d + Math.hypot(q[0] - b[0], q[2] - b[2]), q]); } }
    }
    if (!end) throw new Error(`no way from ${via[s]} to ${via[s + 1]}`);
    const leg = [end]; for (let c = end; from.has(key(c)) && key(c) !== key(a);) leg.push((c = from.get(key(c)))); leg.reverse(); out.push(...(s ? leg.slice(1) : leg));
  }
  const wide = (a, b) => { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / l * 14, nz = (b[0] - a[0]) / l * 14; return [0, 1, -1].every((k) => { const p = [a[0] + nx * k, a[1], a[2] + nz * k], q = [b[0] + nx * k, b[1], b[2] + nz * k], y = W.walk(p, q), z = W.walk(q, p); return y !== null && z !== null && Math.abs(y - b[1]) < 6; }); }, sure = (a, b) => { const y = W.walk(a, b), z = W.walk(b, a); return y !== null && z !== null && Math.abs(y - b[1]) < 4; };
  const pts = [out[0]]; for (let i = 0; i < out.length - 1;) { let j = Math.min(out.length - 1, i + 18); while (j > i + 1 && !(wide(out[i], out[j]) && sure(out[i], out[j]))) j--; pts.push(out[j]); i = j; }
  return pts.map((p) => p.map((v) => Math.round(v * 10) / 10));
}

// ---- cover around a zone ----------------------------------------------------------------------------------------------
export const zonePoints = (map, zone, cells) => cells.filter((s) => s.x >= zone.min[0] && s.x <= zone.max[0] && s.z >= zone.min[2] && s.z <= zone.max[2] && s.y >= zone.min[1] - 1 && s.y <= zone.max[1]);
const away = (zone, x, z) => Math.hypot(Math.max(zone.min[0] - x, 0, x - zone.max[0]), Math.max(zone.min[2] - z, 0, z - zone.max[2]));
// Spots next to something solid where a player is hidden from the other side and one step away sees into the zone.
export function buildCover(map, world, zone, { each = 4, reach = 560 } = {}) {
  const W = createWalker(map), floods = map.spawns.map((t) => flood(map, t[1].pos)), cells = [...floods[0].values()], own = (s) => { const k = `${s.x},${Math.round(s.y / 24)},${s.z}`, b = floods[1].get(k); return b ? (s.dist < b.dist ? 0 : 1) : 0; };
  const eye = (s, h = 64) => [s.x, s.y + h, s.z], inside = zonePoints(map, zone, cells), near = cells.filter((s) => away(zone, s.x, s.z) < 620), out = [];
  for (const side of [0, 1]) {
    const foes = near.filter((s) => own(s) !== side && away(zone, s.x, s.z) < 420).filter((_, i) => i % 9 === 0).concat(inside.filter((_, i) => i % 12 === 0)), list = [];
    for (const s of near) {
      if (own(s) !== side || away(zone, s.x, s.z) > reach) continue; let wall = 0; for (let a = 0; a < 8; a++) if (W.walk([s.x, s.y, s.z], [s.x + Math.cos(a * Math.PI / 4) * 32, 0, s.z + Math.sin(a * Math.PI / 4) * 32]) === null) wall++; if (!wall || wall > 6) continue;
      for (const crouch of [false, true]) {
        const risk = foes.reduce((n, f) => n + world.visible(eye(f), eye(s, crouch ? 40 : 60)), 0) / foes.length; if (risk > 0.16) continue; let best = null;
        for (const r of crouch ? [0, 64] : [48, 72, 96]) for (let a = 0; a < 8; a++) { if (!r && a) break; const p = [s.x + Math.round(Math.cos(a * Math.PI / 4) * r), 0, s.z + Math.round(Math.sin(a * Math.PI / 4) * r)], y = W.walk([s.x, s.y, s.z], p); if (y === null || Math.abs(y - s.y) > 18) continue; p[1] = y; const see = inside.reduce((n, q) => n + world.visible([p[0], p[1] + 64, p[2]], eye(q, 44)), 0) / inside.length; if (!best || see > best.see) best = { see, p }; }
        if (!best || best.see < 0.25) continue; list.push({ s, crouch, peek: best.p, score: Math.min(best.see, 0.7) - risk * 2.5 - (crouch ? 0.05 : 0) + (inside.includes(s) ? -0.15 : 0) }); break;
      }
    }
    list.sort((a, b) => b.score - a.score); const got = []; for (const gap of [190, 110]) for (const c of list) if (got.length < each && !got.some((q) => Math.hypot(q.s.x - c.s.x, q.s.z - c.s.z) < gap)) got.push(c);
    const mid = [(zone.min[0] + zone.max[0]) / 2, (zone.min[2] + zone.max[2]) / 2];
    for (const c of got) out.push({ pos: [c.s.x, Math.round(c.s.y * 10) / 10, c.s.z], peek: [c.peek.map((v) => Math.round(v * 10) / 10)], yaw: Math.round(Math.atan2(-(mid[0] - c.peek[0]), -(mid[1] - c.peek[2])) * 100) / 100, ...(c.crouch ? { crouch: true } : {}), zone: zone.id, side });
  }
  return out;
}
