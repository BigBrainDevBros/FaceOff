// Helpers for the collision tests. Owner: movement+net.
import { brushPlanes } from '../src/sim/world.js'; import { createRng } from '../src/sim/rng.js';
export const box = (a, b, o) => ({ type: 'box', min: a, max: b, mat: 'concrete', ...o });
// random solids: boxes, ramps, turned blocks and lumps (corners only, planes only, or both; also with flipped signs)
export function randomMap(seed, n = 40, size = 400) {
  const r = createRng(seed), R = (a, b) => a + r.next() * (b - a), B = [box([-size - 64, -64, -size - 64], [size + 64, 0, size + 64])];
  for (let i = 0; i < n; i++) {
    const c = [R(-size, size), R(-10, 60), R(-size, size)], h = [R(8, 70), R(6, 60), R(8, 70)], k = i % 5;
    if (k === 0 || k === 1) B.push(box(c.map((v, j) => v - h[j]), c.map((v, j) => v + h[j])));
    else if (k === 2) B.push({ type: 'ramp', min: [c[0] - h[0], 0, c[2] - h[2]], max: [c[0] + h[0], h[1] * 1.2, c[2] + h[2]], dir: ['+x', '-x', '+z', '-z'][i % 4], mat: 'wood' });
    else {
      const a = R(0, 3), t = k === 4 ? R(0, 1.2) : 0, verts = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const u = k === 4 && y > 0 ? 0.6 : 1, X = x * h[0] * u, Y = y * h[1], Z = z * h[2] * u, y1 = Y * Math.cos(t) - Z * Math.sin(t), z1 = Y * Math.sin(t) + Z * Math.cos(t); verts.push([c[0] + X * Math.cos(a) + z1 * Math.sin(a), c[1] + y1, c[2] - X * Math.sin(a) + z1 * Math.cos(a)]); }
      const p = brushPlanes({ type: 'convex', verts }), planes = p.planes.slice(0, p.real); B.push(i % 3 === 0 ? { type: 'convex', verts, mat: 'metal' } : i % 3 === 1 ? { type: 'convex', planes, mat: 'metal' } : { type: 'convex', planes: planes.map((q) => [q[0], q[1], q[2], -q[3]]), verts, mat: 'metal' });
    }
  }
  return { brushes: B, bounds: { min: [-size - 64, -64, -size - 64], max: [size + 64, 300, size + 64] } };
}
// true if box and solid share a point at least `m` inside both: the common part of all half spaces has a corner
export function overlaps(planes, p, half, H, m = 0) {
  const L = [...planes.map((q) => [q[0], q[1], q[2], q[3] - m]), [1, 0, 0, p[0] + half - m], [-1, 0, 0, half - p[0] - m], [0, 1, 0, p[1] + H - m], [0, -1, 0, -p[1] - m], [0, 0, 1, p[2] + half - m], [0, 0, -1, half - p[2] - m]], n = L.length;
  for (const q of planes) { const near = q[0] * (p[0] - Math.sign(q[0]) * half) + q[1] * (p[1] + (q[1] < 0 ? H : 0)) + q[2] * (p[2] - Math.sign(q[2]) * half); if (near > q[3] - m + 2 * Math.abs(m)) return false; } // whole box in front of one face
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const [a, b, c] = [L[i], L[j], L[k]], x = b[1] * c[2] - b[2] * c[1], y = b[2] * c[0] - b[0] * c[2], z = b[0] * c[1] - b[1] * c[0], det = a[0] * x + a[1] * y + a[2] * z; if (Math.abs(det) < 1e-9) continue;
    const v = [0, 1, 2].map((t) => { const u = (t + 1) % 3, w = (t + 2) % 3; return (a[3] * [x, y, z][t] + b[3] * (c[u] * a[w] - c[w] * a[u]) + c[3] * (a[u] * b[w] - a[w] * b[u])) / det; });
    if (L.every((q) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2] <= q[3] + 1e-6)) return true;
  }
  return false;
}
