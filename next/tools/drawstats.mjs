// What a frame of each map costs, counted without a browser: node tools/drawstats.mjs [map ...]
// From many places a player can stand at, in eight directions: draw calls, triangles sent to the graphics card, and how
// often a pixel is shaded (1 is ideal; every hidden surface that was drawn too early adds to it). `whole` is one mesh
// per surface drawn in material order, `tiled` is what the game does.
import { MAPS } from '../src/maps/index.js';
import { buildGeometry, meshesOf } from '../src/render/mapgeo.js';

const W = 192, H = 108, TAN = 0.75, ASP = 16 / 9, SPOTS = 24;
const bound = (b) => { const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; for (let i = 0; i < b.pos.length; i++) { const a = i % 3; if (b.pos[i] < min[a]) min[a] = b.pos[i]; if (b.pos[i] > max[a]) max[a] = b.pos[i]; } const c = min.map((v, a) => (v + max[a]) / 2); let r = 0; for (let i = 0; i < b.pos.length; i += 3) r = Math.max(r, Math.hypot(b.pos[i] - c[0], b.pos[i + 1] - c[1], b.pos[i + 2] - c[2])); return { min, max, c, r }; };
const view = (p, yaw) => { const s = Math.sin(yaw), c = Math.cos(yaw); return (x, y, z) => { const dx = x - p[0], dz = z - p[2]; return [dx * c - dz * s, y - p[1], -dx * s - dz * c]; }; };
// the same sphere against frustum test as three
const kx = 1 / Math.hypot(1, TAN * ASP), ky = 1 / Math.hypot(1, TAN);
const inside = (V, o) => { const [x, y, z] = V(...o.c); return z > 1 - o.r && (z * TAN * ASP - Math.abs(x)) * kx > -o.r && (z * TAN - Math.abs(y)) * ky > -o.r; };

function shade(V, list) {
  const z = new Float32Array(W * H); let n = 0;
  for (const { batch: b } of list) for (let i = 0; i < b.idx.length; i += 3) {
    let q = []; for (let j = 0; j < 3; j++) { const a = b.idx[i + j] * 3; q.push(V(b.pos[a], b.pos[a + 1], b.pos[a + 2])); }
    if (q.every((p) => p[2] < 2)) continue; if (q.some((p) => p[2] < 2)) { const o = []; q.forEach((p, j) => { const r = q[(j + 1) % 3]; if (p[2] >= 2) o.push(p); if ((p[2] >= 2) !== (r[2] >= 2)) { const t = (2 - p[2]) / (r[2] - p[2]); o.push(p.map((v, a) => v + (r[a] - v) * t)); } }); q = o; }
    const s = q.map((p) => [(p[0] / (p[2] * TAN * ASP) * 0.5 + 0.5) * W, (0.5 - p[1] / (p[2] * TAN) * 0.5) * H, 1 / p[2]]);
    for (let k = 1; k + 1 < s.length; k++) { const [A, B, C] = [s[0], s[k], s[k + 1]], ar = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (ar > -1e-9) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]) - 0.5)), x1 = Math.min(W - 1, Math.floor(Math.max(A[0], B[0], C[0]) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]) - 0.5)), y1 = Math.min(H - 1, Math.floor(Math.max(A[1], B[1], C[1]) - 0.5));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5 - A[0], py = y + 0.5 - A[1], u = (px * (C[1] - A[1]) - (C[0] - A[0]) * py) / ar, v = ((B[0] - A[0]) * py - px * (B[1] - A[1])) / ar; if (u < 0 || v < 0 || u + v > 1) continue; const d = A[2] + (B[2] - A[2]) * u + (C[2] - A[2]) * v; if (d > z[y * W + x]) { z[y * W + x] = d; n++; } } }
  }
  return n / z.reduce((a, d) => a + (d > 0 ? 1 : 0), 0);
}
const mid = (l, k = 0.5) => l.slice().sort((a, b) => a - b)[Math.floor((l.length - 1) * k)];
for (const id of process.argv[2] ? process.argv.slice(2) : Object.keys(MAPS)) {
  const map = MAPS[id], geo = buildGeometry(map), kinds = { whole: [], tiled: meshesOf(geo) };
  for (const far of [false, true]) for (const [look, batch] of (far ? geo.far : geo.near).batches) if (batch.count) kinds.whole.push({ batch, look, far });
  const nodes = map.nav.nodes, spots = Array.from({ length: SPOTS }, (_, i) => nodes[Math.floor((i * nodes.length) / SPOTS)]);
  for (const kind in kinds) {
    const all = kinds[kind].filter((m) => m.look !== 'sign').map((m) => ({ ...m, ...bound(m.batch), tris: m.batch.idx.length / 3 })), calls = [], tris = [], over = [];
    for (const [i, n] of spots.entries()) for (let k = 0; k < 8; k++) {
      const p = [n[0], n[1] + 64, n[2]], V = view(p, (k * Math.PI) / 4), seen = all.filter((m) => inside(V, m)); calls.push(seen.length); tris.push(seen.reduce((a, m) => a + m.tris, 0));
      if ((k + i) % 4) continue; const solid = seen.filter((m) => m.look !== 'contact'); if (kind === 'tiled') { const d = (m) => Math.hypot(...p.map((v, a) => Math.max(0, m.min[a] - v, v - m.max[a]))); solid.sort((a, b) => d(a) - d(b)); } over.push(shade(V, solid));
    }
    console.log(`${id.padEnd(9)} ${kind}  meshes ${all.length}  vertices ${all.reduce((a, m) => a + m.batch.pos.length / 3, 0)}  triangles ${all.reduce((a, m) => a + m.tris, 0)}  |  per frame: calls ${mid(calls)} (90 % ${mid(calls, 0.9)})  triangles ${mid(tris)} (90 % ${mid(tris, 0.9)})  shaded ${mid(over).toFixed(2)}x (90 % ${mid(over, 0.9).toFixed(2)})`);
  }
}
