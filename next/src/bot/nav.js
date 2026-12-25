// Path finding on map.nav: A*, nearest node, and the straight-walk test used to cut corners.
const cache = new WeakMap();
export const dist2d = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
export const dist3d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function graphOf(map) {
  let g = cache.get(map); if (g) return g;
  const nodes = (map.nav && map.nav.nodes) || [], adj = nodes.map(() => []);
  const add = (a, b, type) => { if (nodes[a] && nodes[b] && !adj[a].some((e) => e.to === b)) adj[a].push({ to: b, type, len: dist3d(nodes[a], nodes[b]) }); };
  for (const [a, b, type = 'walk'] of (map.nav && map.nav.links) || []) {
    if (!nodes[a] || !nodes[b]) continue;
    if (type === 'drop') { if (nodes[a][1] >= nodes[b][1]) add(a, b, 'drop'); else add(b, a, 'drop'); } // one way, downwards
    else if (type === 'jump') {
      const dy = nodes[b][1] - nodes[a][1];
      if (dy > 18) { add(a, b, 'jump'); add(b, a, 'drop'); } else if (dy < -18) { add(b, a, 'jump'); add(a, b, 'drop'); } else { add(a, b, 'jump'); add(b, a, 'jump'); }
    } else { add(a, b, 'walk'); add(b, a, 'walk'); }
  }
  cache.set(map, (g = { nodes, adj }));
  return g;
}

// is there floor under p (within `down` units)?
export function floorAt(world, x, y, z, down = 60) {
  return !!world.ray([x, y + 24, z], [0, -1, 0], 24 + down);
}
// can a player walk straight from a to b? Only answers yes for level ground, so it never cuts across pits.
export function clearWalk(world, a, b, r = 16) {
  if (Math.abs(a[1] - b[1]) > 18) return false;
  const h = world.hull([a[0], a[1] + 19, a[2]], [b[0], Math.max(a[1], b[1]) + 19, b[2]], r, 52);
  if (h.startSolid || h.frac < 0.999) return false;
  const n = Math.min(12, Math.ceil(dist2d(a, b) / 64));
  for (let i = 1; i < n; i++) { const k = i / n; if (!floorAt(world, a[0] + (b[0] - a[0]) * k, a[1], a[2] + (b[2] - a[2]) * k, 30)) return false; }
  return true;
}

// nearest node, preferring one that can be walked to directly. `exit`: only nodes that lead somewhere
export function nearestNode(g, world, pos, exit) {
  const best = [];
  for (let i = 0; i < g.nodes.length; i++) {
    if (exit && !g.adj[i].length) continue;
    const n = g.nodes[i], dy = n[1] - pos[1], d = dist2d(n, pos) + Math.abs(dy) * (dy > 24 ? 8 : 3);
    if (best.length < 5 || d < best[best.length - 1][0]) { best.push([d, i]); best.sort((x, y) => x[0] - y[0]); if (best.length > 5) best.pop(); }
  }
  if (world) for (const [, i] of best) if (clearWalk(world, pos, g.nodes[i])) return i;
  return best.length ? best[0][1] : -1;
}

// for a nook that no node can be walked to from: the closest spot around that a node can be walked to from
export function wayOut(g, world, pos) {
  for (const r of [48, 80, 128, 180]) for (let a = 0; a < 16; a++) {
    const q = [pos[0] + Math.cos(a * Math.PI / 8) * r, pos[1], pos[2] + Math.sin(a * Math.PI / 8) * r];
    if (!clearWalk(world, pos, q) || !floorAt(world, q[0], q[1], q[2], 30)) continue;
    const i = g.nodes.findIndex((n, k) => g.adj[k].length && dist2d(n, q) < 360 && clearWalk(world, q, n));
    if (i >= 0) return { i, at: q };
  }
  return null;
}

// A*: returns [{ i, type }] from start (excluded unless it is the goal) to goal. `weight` = per node cost factor, `blocked` = Set of "a>b".
export function findPath(g, start, goal, weight, blocked) {
  const N = g.nodes.length; if (start < 0 || goal < 0 || start >= N || goal >= N) return [];
  const cost = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), how = new Array(N), done = new Uint8Array(N), heap = [];
  const push = (f, i) => { let k = heap.length; heap.push([f, i]); while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= f) break; heap[k] = heap[p]; k = p; } heap[k] = [f, i]; };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; }
    return top[1];
  };
  cost[start] = 0; push(0, start);
  while (heap.length) {
    const u = pop(); if (u === goal) break; if (done[u]) continue; done[u] = 1;
    for (const e of g.adj[u]) {
      if (blocked && blocked.size && blocked.has(u + '>' + e.to)) continue;
      const c = cost[u] + e.len * (weight ? weight[e.to] : 1) + (e.type === 'walk' ? 0 : 40);
      if (c < cost[e.to]) { cost[e.to] = c; from[e.to] = u; how[e.to] = e.type; push(c + dist3d(g.nodes[e.to], g.nodes[goal]), e.to); }
    }
  }
  if (goal !== start && from[goal] < 0) return [];
  const out = []; for (let i = goal; i !== start; i = from[i]) out.push({ i, type: how[i] });
  out.reverse();
  return out.length ? out : [{ i: goal, type: 'walk' }];
}
