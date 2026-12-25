// Bullets, gaps and walls: slits, corners, seams and thin walls from all angles, each checked against a second, independent calculation. Owner: gunplay.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js'; import { statsFor } from '../src/sim/weapons.js'; import { MATERIALS } from '../src/shared.js'; import { damageScale, traceBullet, wallsOn } from '../src/sim/combat.js';
import { nodeAt, rayPlayer } from '../src/sim/hitboxes.js'; import { MAPS } from '../src/maps/index.js';

const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const box = (x0, y0, z0, x1, y1, z1, mat = 'concrete', more) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat, ...more });
const map = (...brushes) => ({ id: 't', brushes, props: [], spawns: [[], []], bounds: { min: [-4000, -100, -4000], max: [4000, 1000, 4000] } });
const body = (id, team, pos, yaw = 0, more) => ({ id, team, pos, yaw, pitch: 0, duck: 0, alive: true, vel: [0, 0, 0], ...more });
const scene = (brushes, ...players) => ({ world: createWorld(map(...brushes)), players: new Map(players.map((p) => [p.id, p])) });
const unit = (d) => { const l = Math.hypot(...d); return d.map((v) => v / l); }, to = (a, b) => unit(b.map((v, i) => v - a[i])), at = (o, d, t) => o.map((v, i) => v + d[i] * t);
const AK = statsFor('ak47', 'competitive'), SOFT = { ...AK, wall: 0 }, me = body(1, 0, [0, 0, 1000]);
/** Turned box as a convex brush: half sizes h around c, turned by a (about y) and b (about x). */
function turned(c, h, a, b, mat) {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), R = ([x, y, z]) => { const y1 = y * cb - z * sb, z1 = y * sb + z * cb; return [x * ca + z1 * sa, y1, -x * sa + z1 * ca]; }, verts = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) verts.push(R([x * h[0], y * h[1], z * h[2]]).map((v, i) => v + c[i]));
  // the oracle's own test: a point turned back into the box's frame
  const inv = (p) => { const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2], x1 = x * ca - z * sa, z1 = x * sa + z * ca; return [x1, y * cb + z1 * sb, -y * sb + z1 * cb]; };
  return { type: 'convex', verts, mat, min: [0, 1, 2].map((i) => Math.min(...verts.map((v) => v[i]))), max: [0, 1, 2].map((i) => Math.max(...verts.map((v) => v[i]))), has: (p) => inv(p).every((v, i) => Math.abs(v) <= h[i]) };
}
const inBox = (b) => (p) => p.every((v, i) => v >= b.min[i] && v <= b.max[i]);

test('a bullet goes through a slit exactly when its line does, from every angle', (t) => {
  const r = rng(5); let through = 0, stopped = 0;
  for (const gap of [0.1, 0.25, 0.5, 1, 2, 4]) for (const deep of [2, 16, 40]) {
    // a wall of rock with one upright slit at x = 0..gap and one level slit at y = 50..50+gap
    const W = scene([box(-500, 0, -deep, 0, 200, 0), box(gap, 0, -deep, 500, 200, 0)]), L = scene([box(-500, 0, -deep, 500, 50, 0), box(-500, 50 + gap, -deep, 500, 200, 0)]);
    for (let i = 0; i < 400; i++) {
      const s = [(r() - 0.5) * 500, 20 + r() * 80, 40 + r() * 600], a = [gap * (r() * 1.6 - 0.3), 20 + r() * 80, 0], d = to(s, a), k = deep / -d[2], x1 = a[0] + d[0] * k, clear = Math.min(a[0], x1) > 1e-6 && Math.max(a[0], x1) < gap - 1e-6, T = traceBullet(W, me, s, d, SOFT);
      assert.equal(T.end[2] < -deep - 100, clear, `slit ${gap} deep ${deep} from ${s} to ${a}`); clear ? through++ : stopped++;
      const s2 = [(r() - 0.5) * 300, 50 + (r() - 0.5) * 60, 40 + r() * 600], a2 = [(r() - 0.5) * 300, 50 + gap * (r() * 1.6 - 0.3), 0], d2 = to(s2, a2), y1 = a2[1] + d2[1] * deep / -d2[2], ok = Math.min(a2[1], y1) > 50 + 1e-6 && Math.max(a2[1], y1) < 50 + gap - 1e-6;
      assert.equal(traceBullet(L, me, s2, d2, SOFT).end[2] < -deep - 100 || traceBullet(L, me, s2, d2, SOFT).impacts.length === 0, ok); ok ? through++ : stopped++;
    }
    // straight shots along the middle and along both edges of the slit
    for (const [x, ok] of [[gap / 2, true], [0.01, true], [gap - 0.01, true], [-0.01, false], [gap + 0.01, false]]) assert.equal(traceBullet(W, me, [x, 50, 300], [0, 0, -1], SOFT).impacts.length === 0, ok, `${x} of ${gap}`);
  }
  t.diagnostic(`${through} through, ${stopped} stopped`); assert.ok(through > 1500 && stopped > 1500);
});

test('no crack where walls meet: corners, seams and T joints stop everything', () => {
  const rock = [
    [box(-200, 0, -40, 0, 200, 0), box(0, 0, -40, 200, 200, 0)], // two that touch
    [box(-200, 0, -40, 0, 200, 0), box(-40, 0, -240, 0, 200, -40), box(0, 0, -40, 200, 200, 0)], // T
    [box(-200, 0, -40, 200, 100, 0), box(-200, 100, -40, 200, 200, 0)], // one on the other
    [box(-200, 0, -40, 10, 200, 0), box(-10, 0, -40, 200, 200, 0)], // overlapping
  ], r = rng(8);
  for (const [n, B] of rock.entries()) {
    const W = scene(B); for (let i = 0; i < 1500; i++) { const seam = n === 2 ? [(r() - 0.5) * 200, 100, 0] : [n === 3 ? (r() - 0.5) * 20 : 0, 20 + r() * 160, 0], s = [(r() - 0.5) * 400, 20 + r() * 160, 30 + r() * 500], T = traceBullet(W, me, s, to(s, seam), SOFT); assert.ok(T.end[2] > -1e-6, `rock ${n} let ${s} -> ${seam} through to ${T.end}`); }
  }
  // the outer corner of a house: just beside it passes, just inside does not
  const W = scene([box(0, 0, -100, 100, 200, 0)]);
  for (let i = 0; i < 1500; i++) { const a = 0.02 + r() * 1.53, d = [Math.sin(a), 0, Math.cos(a)], side = i % 2 ? 0.02 : -0.02, s = at([Math.cos(a) * side, 50, -Math.sin(a) * side], d, -300); assert.equal(traceBullet(W, me, s, d, SOFT).impacts.length > 0, side > 0, `${a} ${side}`); }
});

test('walls on a ray agree with walking along it in small steps, for boxes, ramps and turned blocks', (t) => {
  const r = rng(21); let worst = 0, n = 0, solidShots = 0;
  for (let m = 0; m < 24; m++) {
    const L = []; for (let i = 0; i < 14; i++) { const c = [(r() - 0.5) * 300, r() * 150, (r() - 0.5) * 300], h = [2 + r() * 40, 2 + r() * 40, 2 + r() * 40], mat = Object.keys(MATERIALS)[Math.floor(r() * 10)]; if (i % 2) L.push(turned(c, h, r() * 3, (r() - 0.5) * 2, mat)); else { const b = box(...c.map((v, k) => v - h[k]), ...c.map((v, k) => v + h[k]), mat); b.has = inBox(b); L.push(b); } }
    const W = createWorld(map(...L));
    for (let i = 0; i < 40; i++) {
      const s = [(r() - 0.5) * 700, r() * 150, (r() - 0.5) * 700], e = [(r() - 0.5) * 200, r() * 150, (r() - 0.5) * 200], d = to(s, e), step = 0.25, max = 900; let len = 0, cost = 0;
      for (let q = step / 2; q < max; q += step) { const p = at(s, d, q); let pen = Infinity; for (const b of L) if (b.has(p)) pen = Math.min(pen, MATERIALS[b.mat].pen); if (pen < Infinity) { len += step; cost += step / pen; } }
      const w = wallsOn(W, s, d, max); n++; if (len) solidShots++; worst = Math.max(worst, Math.abs(w.reduce((a, x) => a + x.t1 - x.t0, 0) - len) / (1 + w.length));
      assert.ok(Math.abs(w.reduce((a, x) => a + x.t1 - x.t0, 0) - len) <= 0.55 * (1 + w.length), `length ${len}`); assert.ok(Math.abs(w.reduce((a, x) => a + x.cost, 0) - cost) <= 2.4 * (2 + w.length), `cost ${cost}`);
      for (let k = 0; k < w.length; k++) { assert.ok(w[k].t1 >= w[k].t0 && (!k || w[k].t0 > w[k - 1].t1)); if (w[k].first.n0) assert.ok(w[k].first.n0.reduce((a, v, j) => a + v * d[j], 0) < 0); if (w[k].last.n1) assert.ok(w[k].last.n1.reduce((a, v, j) => a + v * d[j], 0) > 0); }
    }
  }
  t.diagnostic(`${n} rays, ${solidShots} met something, worst difference ${worst.toFixed(3)} u`); assert.ok(solidShots > n / 2);
});

test('the way a wall is built does not change what it stops', () => {
  const foe = () => body(2, 1, [0, 0, -300], Math.PI), hit = (...b) => { const T = traceBullet(scene(b, me, foe()), me, [0, 50, 200], [0, 0, -1], AK); return T.hits.length ? +T.hits[0].dmg.toFixed(6) : 0; }, w = (z0, z1, mat) => box(-50, 0, z0, 50, 100, z1, mat);
  const one = hit(w(-12, 0)); assert.ok(one > 0); assert.equal(hit(w(-6, 0), w(-12, -6)), one); assert.equal(hit(w(-8, 0), w(-12, -4)), one); assert.equal(hit(w(-12, 0), w(-9, -3)), one); assert.equal(hit(...Array.from({ length: 12 }, (_, i) => w(-i - 1, -i))), one, 'twelve thin slices are one wall');
  assert.ok(hit(w(-12, 0, 'metal'), w(-12, 0, 'wood')) === hit(w(-12, 0, 'metal')), 'the harder material counts'); assert.equal(hit(w(-40, 0)), 0); assert.equal(hit(w(-20, 0), w(-40, -20)), 0);
  // slanted shots cross more of the wall, so they lose more and stop at some angle
  let last = Infinity, stopped = false; for (let a = 0; a < 80; a += 2) { const k = a * Math.PI / 180, W = scene([box(-4000, 0, -8, 4000, 200, 0)]), T = traceBullet(W, me, [0, 50, 100], [Math.sin(k), 0, -Math.cos(k)], AK), len = 8 / Math.cos(k), pass = T.impacts.length > 1; assert.equal(pass, len / 0.5 <= 34 * AK.wall, `${a} deg`); if (!pass) stopped = true; else assert.ok(!stopped); assert.ok(len < last || a > 0); last = len + 1e9; }
});

test('sight and bullets agree', () => {
  const r = rng(77); let open = 0, shut = 0;
  for (let m = 0; m < 12; m++) {
    const L = Array.from({ length: 16 }, (_, i) => { const c = [(r() - 0.5) * 400, r() * 120, (r() - 0.5) * 400], h = [2 + r() * 50, 2 + r() * 50, 2 + r() * 50]; return i % 2 ? turned(c, h, r() * 3, (r() - 0.5) * 2, 'brick') : box(...c.map((v, k) => v - h[k]), ...c.map((v, k) => v + h[k])); }), S = scene(L);
    for (let i = 0; i < 300; i++) { const a = [(r() - 0.5) * 600, r() * 160, (r() - 0.5) * 600], b = [(r() - 0.5) * 600, r() * 160, (r() - 0.5) * 600], l = Math.hypot(...b.map((v, k) => v - a[k])); if (L.some((q) => (q.has ? q.has(a) || q.has(b) : inBox(q)(a) || inBox(q)(b)))) continue; const T = traceBullet(S, me, a, to(a, b), SOFT), free = Math.hypot(...T.end.map((v, k) => v - a[k])) >= l - 0.01; assert.equal(S.world.visible(a, b), free); assert.equal(S.world.visible(b, a), free, 'both ways the same'); free ? open++ : shut++; }
  }
  assert.ok(open > 200 && shut > 200);
});

test('on the real maps: a bullet stops where the first face is, never beyond a wall it cannot pay for', () => {
  const r = rng(3); for (const id in MAPS) {
    const M = MAPS[id], W = createWorld(M), S = { world: W, players: new Map() }, lo = M.bounds.min, hi = M.bounds.max; let n = 0;
    for (let i = 0; i < 6000 && n < 1500; i++) {
      const o = lo.map((v, k) => v + r() * (hi[k] - v)); if (!W.fits([o[0], o[1] - 4, o[2]], 4, 8)) continue; n++; const y = r() * 2 - 1, a = r() * 6.283, h = Math.sqrt(1 - y * y), d = [Math.cos(a) * h, y, Math.sin(a) * h], ray = W.ray(o, d, 8000), T = traceBullet(S, me, o, d, { ...AK, range: 8000 });
      if (!ray) { assert.equal(T.impacts.length, 0); continue; } assert.ok(Math.hypot(...T.impacts[0].pos.map((v, k) => v - ray.pos[k])) < 1e-6, id);
      let left = 0; for (let k = 0; k + 1 < T.impacts.length; k += 2) { assert.equal(T.impacts[k].exit, false); assert.equal(T.impacts[k + 1].exit, true); left++; } assert.ok(left <= 3);
      const e = at(T.end, d, 0.02); assert.equal(W.ray(at(e, d, -0.04), d, 0.1) !== null || T.impacts.length % 2 === 0, true);
    }
    assert.ok(n > 300, `${id} ${n}`);
  }
});

test('hands and feet that poke through a thin wall cannot be shot from the other side', () => {
  const wall = box(-200, 0, -2, 200, 200, 0), q = body(2, 1, [0, 0, 16.02], 0), hand = nodeAt(q, 'handL'); assert.ok(hand[2] < -2, 'the pose really reaches through');
  const behind = scene([wall], me, q), s = [200, hand[1], hand[2]]; assert.ok(rayPlayer(s, [-1, 0, 0], 500, q, 1), 'the capsule is there'); assert.equal(traceBullet(behind, me, s, [-1, 0, 0], SOFT).hits.length, 0);
  assert.equal(traceBullet(scene([], me, q), me, s, [-1, 0, 0], SOFT).hits.length, 1, 'without the wall it hits'); const front = traceBullet(behind, me, [0, 50, 300], [0, 0, -1], SOFT); assert.equal(front.hits.length, 1);
});

test('team-mates stop bullets, the rules say how much it hurts', () => {
  const a = body(1, 0, [0, 0, 0]), mate = body(3, 0, [0, 0, -100], 0), foe = body(2, 1, [0, 0, -300], Math.PI), S = scene([], a, mate, foe); const T = traceBullet(S, a, [0, 50, 0], [0, 0, -1], AK); assert.deepEqual(T.hits.map((h) => h.id), [3]);
  assert.equal(damageScale(S, a, mate), 0); assert.equal(damageScale(S, a, foe), 1); assert.equal(damageScale(S, a, a), 1); S.rules = { damageScale: (x, y) => (x.team === y.team ? 0.35 : 1) }; assert.equal(damageScale(S, a, mate), 0.35);
});
