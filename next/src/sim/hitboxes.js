// Hit capsules of a human that is 72 units tall, driven by position, yaw, pitch and duck amount. Owner: gunplay.
//
// For the character modeller: HITBOX_DIMS.nodes are joint positions in the body frame, [right, up, forward] in units from the
// centre of the feet, for the standing and the ducked pose; `bend` = share of the view pitch by which the joint turns about
// the waist (HITBOX_DIMS.pivot), so the upper body leans when the player looks up or down. Capsules join two nodes with radius r.
// Head centre: 64 up and 5 forward standing, 47 up and 8 forward ducked. The rifle is held right-handed.

const N = {
  headLo: { stand: [0, 62.4, 4.4], duck: [0, 45.4, 7.3], bend: 0.5 }, headHi: { stand: [0, 65.6, 5.4], duck: [0, 48.6, 8.5], bend: 0.5 },
  neckLo: { stand: [0, 57, 2], duck: [0, 40, 4.6], bend: 0.45 }, neckHi: { stand: [0, 60.5, 3.6], duck: [0, 43.6, 6.4], bend: 0.5 },
  chestL: { stand: [-5.2, 52.5, 1.6], duck: [-5.2, 35.6, 3.4], bend: 0.4 }, chestR: { stand: [5.2, 52.5, 1.6], duck: [5.2, 35.6, 3.4], bend: 0.4 },
  ribL: { stand: [-4, 45.5, 1], duck: [-4, 29, 1.6], bend: 0.25 }, ribR: { stand: [4, 45.5, 1], duck: [4, 29, 1.6], bend: 0.25 },
  waistL: { stand: [-3.4, 39, 0.3], duck: [-3.4, 23.2, -0.6], bend: 0.1 }, waistR: { stand: [3.4, 39, 0.3], duck: [3.4, 23.2, -0.6], bend: 0.1 },
  hipL: { stand: [-3.6, 34, -0.2], duck: [-3.6, 18, -2.6], bend: 0 }, hipR: { stand: [3.6, 34, -0.2], duck: [3.6, 18, -2.6], bend: 0 },
  shoulderR: { stand: [8, 53.5, 1], duck: [8, 36.8, 2.8], bend: 0.45 }, elbowR: { stand: [9.6, 44, 5], duck: [9.6, 27.6, 7.4], bend: 0.55 }, handR: { stand: [4, 48, 13.5], duck: [4, 31.4, 16], bend: 0.7 },
  shoulderL: { stand: [-8, 53.5, 1.6], duck: [-8, 36.8, 3.4], bend: 0.45 }, elbowL: { stand: [-7, 45, 10], duck: [-7, 28.4, 12.4], bend: 0.6 }, handL: { stand: [-0.5, 50, 20], duck: [-0.5, 33.4, 22.4], bend: 0.75 },
  thighL: { stand: [-4, 32, 0], duck: [-4.4, 17, -1], bend: 0 }, kneeL: { stand: [-5, 18.5, 2.6], duck: [-6.5, 17.5, 13], bend: 0 }, footL: { stand: [-5.6, 3, 0.4], duck: [-6, 3, 7], bend: 0 },
  thighR: { stand: [4, 32, -1], duck: [4.4, 17, -2], bend: 0 }, kneeR: { stand: [5.2, 18.5, 0.6], duck: [6, 6, 5], bend: 0 }, footR: { stand: [6, 3, -4], duck: [6, 3.2, -11], bend: 0 },
};
// part, damage group, from node, to node, radius
const C = [
  ['head', 'head', 'headLo', 'headHi', 4.5], ['neck', 'chest', 'neckLo', 'neckHi', 3.2],
  ['chest', 'chest', 'chestL', 'chestR', 6], ['ribs', 'chest', 'ribL', 'ribR', 6.2],
  ['waist', 'stomach', 'waistL', 'waistR', 6], ['hips', 'stomach', 'hipL', 'hipR', 6],
  ['upperArmR', 'arm', 'shoulderR', 'elbowR', 2.7], ['foreArmR', 'arm', 'elbowR', 'handR', 2.3],
  ['upperArmL', 'arm', 'shoulderL', 'elbowL', 2.7], ['foreArmL', 'arm', 'elbowL', 'handL', 2.3],
  ['thighL', 'leg', 'thighL', 'kneeL', 4.2], ['shinL', 'leg', 'kneeL', 'footL', 3], ['thighR', 'leg', 'thighR', 'kneeR', 4.2], ['shinR', 'leg', 'kneeR', 'footR', 3],
];
export const HITBOX_DIMS = { height: { stand: 72, duck: 54 }, head: { stand: [0, 64, 5], duck: [0, 47, 8], r: 4.5 }, pivot: { stand: [0, 40, 0], duck: [0, 24, -0.5] }, nodes: N, capsules: C.map(([part, group, a, b, r]) => ({ part, group, a, b, r })) };

const PV = HITBOX_DIMS.pivot;
/** World position of one body node for a pose { pos, yaw, pitch, duck }. */
export function nodeAt(p, name, out = [0, 0, 0]) {
  const q = N[name], k = p.duck || 0, s = q.stand, d = q.duck;
  let r = s[0] + (d[0] - s[0]) * k, u = s[1] + (d[1] - s[1]) * k, f = s[2] + (d[2] - s[2]) * k;
  if (q.bend) {
    const pu = PV.stand[1] + (PV.duck[1] - PV.stand[1]) * k, pf = PV.stand[2] + (PV.duck[2] - PV.stand[2]) * k, a = Math.max(-1.2, Math.min(1.2, p.pitch || 0)) * q.bend, c = Math.cos(a), sn = Math.sin(a), du = u - pu, df = f - pf;
    u = pu + du * c + df * sn; f = pf + df * c - du * sn;
  }
  const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
  out[0] = p.pos[0] + cy * r - sy * f; out[1] = p.pos[1] + u; out[2] = p.pos[2] - sy * r - cy * f; return out;
}
/** All capsules of a player pose: [{ group: 'head'|'chest'|'stomach'|'arm'|'leg', part, a, b, r }] in world units. */
export function hitboxesFor(p) { return C.map(([part, group, a, b, r]) => ({ part, group, a: nodeAt(p, a), b: nodeAt(p, b), r })); }
export const headPos = (p) => nodeAt(p, 'headLo').map((v, i, a) => (v + nodeAt(p, 'headHi')[i]) / 2);

/** Distance along the unit ray o + d*t to a capsule, or -1. */
export function rayCapsule(o, d, a, b, r) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], oax = o[0] - a[0], oay = o[1] - a[1], oaz = o[2] - a[2];
  const baba = bax * bax + bay * bay + baz * baz, bard = bax * d[0] + bay * d[1] + baz * d[2], baoa = bax * oax + bay * oay + baz * oaz, rdoa = d[0] * oax + d[1] * oay + d[2] * oaz, oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard; let B = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba, h = B * B - A * c;
  if (h < 0) return -1;
  if (A > 1e-6) { const t = (-B - Math.sqrt(h)) / A, y = baoa + t * bard; if (y > 0 && y < baba) return t >= 0 ? t : c <= 0 ? 0 : -1; if (y >= baba) { const ox = o[0] - b[0], oy = o[1] - b[1], oz = o[2] - b[2]; return sphere(ox, oy, oz, d, r); } }
  else if (bard < 0) return sphere(o[0] - b[0], o[1] - b[1], o[2] - b[2], d, r);
  return sphere(oax, oay, oaz, d, r);
}
function sphere(x, y, z, d, r) { const b = d[0] * x + d[1] * y + d[2] * z, c = x * x + y * y + z * z - r * r, h = b * b - c; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t >= 0 ? t : c <= 0 ? 0 : -1; }

/** First body part on a ray: { dist, part, group, n } or null. `pad` widens every capsule. A head or chest behind a raised arm counts as head or chest.
 *  open(point): optional, says whether a point of the body really is on this side of the walls (see `reachable`). */
export function rayPlayer(o, d, max, p, pad = 0, open = null) {
  // quick reject: the body fits a vertical cylinder of radius 34
  const cx = p.pos[0] - o[0], cz = p.pos[2] - o[2], cy = p.pos[1] + 36 - o[1], t = cx * d[0] + cy * d[1] + cz * d[2], ex = cx - d[0] * t, ey = cy - d[1] * t, ez = cz - d[2] * t;
  if (ex * ex + ey * ey + ez * ez > 50 * 50 || t < -50 || t > max + 50) return null;
  let best = null, head = null, chest = null; const a = [0, 0, 0], b = [0, 0, 0];
  for (const [part, group, na, nb, r] of C) {
    const k = rayCapsule(o, d, nodeAt(p, na, a), nodeAt(p, nb, b), r + pad); if (k < 0 || k > max) continue;
    if (open && !open([o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k])) continue;
    if (part === 'head') head = { dist: k, part, group }; else if (group === 'chest' && part !== 'neck' && !chest) chest = { dist: k, part, group };
    if (!best || k < best.dist) best = { dist: k, part, group };
  }
  if (best && best.group === 'arm') best = head || chest || best;
  if (best) best.n = d.map((v) => -v);
  return best;
}
/** Hands and feet reach further than the hull that keeps a player out of walls. A part that pokes through a wall cannot be hit from the other side:
 *  the straight way from the body's middle line to the point has to be free. */
export function reachable(world, p) {
  return (v) => {
    const x = v[0] - p.pos[0], z = v[2] - p.pos[2]; if (Math.abs(x) <= 16 && Math.abs(z) <= 16) return true;
    const l = Math.sqrt(x * x + z * z); return !world.ray([p.pos[0], v[1], p.pos[2]], [x / l, 0, z / l], l);
  };
}
