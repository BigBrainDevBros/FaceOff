// The map as a small model seen from above (`open`: no roofs, no near walls): the picture behind the home screen and in the room. Owner: ui+audio.
import { createScene, camera, render, rgb } from './raster.js';

const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const TEAM = [rgb('#3d9bff'), rgb('#ffb03a')], CREAM = rgb('#f2ebdc'), NAVY = rgb('#1c2a4a');
const FACE = { 0: [0, 1], 1: [1, 0], 2: [0, -1], 3: [-1, 0] };

// One brush as faces; convex brushes made by the map kit carry their corners as bottom/top pairs
function addBrush(S, b) {
  const c = rgb(b.tint || '#c8c8c8');
  if (b.type === 'ramp') {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max, ax = b.dir[1] === 'x', up = b.dir[0] === '+';
    const n = Math.max(2, Math.round((y1 - y0) / 8)); // drawn as steps
    for (let i = 0; i < n; i++) { const lo = ax ? x0 : z0, len = (ax ? x1 - x0 : z1 - z0) / n, k = up ? i : n - 1 - i, a = lo + k * len, y = y0 + (y1 - y0) * (i + 1) / n; S.box(ax ? [a, y0, z0] : [x0, y0, a], ax ? [a + len, y, z1] : [x1, y, a + len], c); }
  } else if (b.type === 'convex' && b.verts) S.prism(b.verts.filter((_, i) => i % 2 === 0).map((v) => [v[0], v[2]]), b.min[1], b.max[1], c);
  else S.box(b.min, b.max, c);
}
// flat dressing that reads from a distance: windows, doors, trims
function addProp(S, p) {
  const [nx, nz] = FACE[Math.round((((p.yaw || 0) / (Math.PI / 2)) % 4 + 4) % 4)] || FACE[0], w = p.w / 2;
  const slab = (x, y, z, hw, h, d, c, o) => { const ex = nx ? 0 : hw, ez = nx ? hw : 0; S.box([Math.min(x - ex, x + nx * d), y, Math.min(z - ez, z + nz * d)], [Math.max(x + ex, x + nx * d), y + h, Math.max(z + ez, z + nz * d)], c, o); };
  const [x, y, z] = p.pos;
  if (p.kind === 'strip') slab(x, y, z, w, p.h, p.d || 3, rgb(p.tint || '#d9cdb4'));
  else if (p.kind === 'window' || p.kind === 'factorywindow') { slab(x, y, z, w, p.h, 2, NAVY); if (p.shutter) for (const s of [-1, 1]) { const o = s * (w + 9); slab(nx ? x : x + o, y, nx ? z + o : z, 8, p.h, 4, rgb(p.shutter)); } }
  else if (p.kind === 'door' || p.kind === 'rolldoor') slab(x, y, z, w, p.h, 3, rgb(p.tint || '#5d7a6c'));
}
// A standing figure made of a few blocks. Slightly larger than life so that it can be read from above.
export function addFigure(S, pos, yaw, team, k = 1) {
  const c = TEAM[team], dark = mix(NAVY, c, 0.15), sn = Math.sin(yaw), cs = Math.cos(yaw);
  const part = (x0, x1, y0, y1, z0, z1, color) => { // z forward is -z of the figure
    const P = (x, y, z) => [pos[0] + (x * cs + z * sn) * k, pos[1] + y * k, pos[2] + (-x * sn + z * cs) * k], o = { group: `f${team}${pos}` };
    const q = [P(x0, 0, z0), P(x1, 0, z0), P(x1, 0, z1), P(x0, 0, z1)].map((p) => [p[0], p[2]]); S.prism(q, pos[1] + y0 * k, pos[1] + y1 * k, color, o);
  };
  part(-11, -2, 0, 30, -5, 5, dark); part(2, 11, 0, 30, -5, 5, dark); part(-12, 12, 30, 56, -7, 7, c); part(-13, 13, 34, 50, 7, 15, dark);
  part(-18, -12, 38, 54, -12, 3, CREAM); part(12, 18, 38, 54, -12, 3, CREAM); part(-7, 7, 57, 72, -7, 7, CREAM); part(-8, 8, 66, 75, -8, 8, c); part(6, 10, 44, 50, -38, 4, rgb('#ff5a4a'));
}
export function mapScene(map, { figures = 1, zone = -1, near = [1, 1], open = true } = {}) {
  const S = createScene(), B = map.bounds, area = (B.max[0] - B.min[0]) * (B.max[2] - B.min[2]), top = open ? Math.min(300, (B.max[1] - B.min[1]) * 0.55) : Infinity;
  const gone = [];
  for (const b of map.brushes) {
    if (b.clip) continue;
    if (!open) { addBrush(S, b); continue; }
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
    // the model is open: no roofs, and the outer walls on the side of the camera are left out
    if (b.min[1] > 90 && w * d > area * 0.012) continue;
    const rim = (near[0] > 0 ? b.min[0] > B.max[0] - 130 : b.max[0] < B.min[0] + 130) || (near[1] > 0 ? b.min[2] > B.max[2] - 130 : b.max[2] < B.min[2] + 130);
    if (rim && b.max[1] > 100) { gone.push(b); continue; }
    addBrush(S, b.max[1] > top ? { ...b, max: [b.max[0], top, b.max[2]] } : b);
  }
  for (const p of map.props || []) if (p.pos && p.w && p.pos[1] + p.h < top && !gone.some((b) => p.pos[0] >= b.min[0] - 8 && p.pos[0] <= b.max[0] + 8 && p.pos[2] >= b.min[2] - 8 && p.pos[2] <= b.max[2] + 8)) addProp(S, p);
  (map.spawns || []).forEach((l, team) => l.slice(0, figures).forEach((s) => addFigure(S, s.pos, s.yaw || 0, team, 1.7)));
  (map.zones || []).forEach((z, i) => { const c = i === zone ? CREAM : mix(CREAM, NAVY, 0.35), y = z.min[1] + 2, t = 7, [x0, , z0] = z.min, [x1, , z1] = z.max;
    for (const [a, b] of [[[x0, z0], [x1, z0 + t]], [[x0, z1 - t], [x1, z1]], [[x0, z0], [x0 + t, z1]], [[x1 - t, z0], [x1, z1]]]) S.box([a[0], y, a[1]], [b[0], y + 2, b[1]], c, { glow: true }); });
  return S;
}
export const LOOK = { sun: [-0.55, 0.75, 0.42], ambient: [0.3, 0.36, 0.56], light: [0.8, 0.7, 0.56], ink: 0.5 };
// the whole model, seen from the south-east or wherever `turn` (radians) puts the camera
export function dioramaPicture(map, w, h, { figures = 1, turn = 0.62, pitch = 0.66, zoom = 1, zone = -1, shift = [0, 0] } = {}) {
  const B = map.bounds, c = [(B.min[0] + B.max[0]) / 2 + shift[0], 40, (B.min[2] + B.max[2]) / 2 + shift[1]], R = Math.hypot(B.max[0] - B.min[0], B.max[2] - B.min[2]) / 2, dist = R * 3.7 / zoom;
  const eye = [c[0] + Math.sin(turn) * Math.cos(pitch) * dist, c[1] + Math.sin(pitch) * dist, c[2] + Math.cos(turn) * Math.cos(pitch) * dist];
  return render(mapScene(map, { figures, zone, near: [Math.sign(Math.sin(turn)) || 1, Math.sign(Math.cos(turn)) || 1] }), camera({ eye, target: c, fov: 30, near: 50 }), w, h, LOOK);
}
