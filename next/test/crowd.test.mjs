// Nothing ends up inside anything else: four players, walls, ceilings, heads and grenades, with random input in random places. Owner: gunplay.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js'; import { initMove, moveStep } from '../src/sim/movement.js'; import { createRng } from '../src/sim/rng.js'; import { grenadeStep, throwGrenade } from '../src/sim/grenades.js';
import { BTN, HULL, TICK, eyeHeight, hullHeight } from '../src/shared.js'; import { MAPS } from '../src/maps/index.js'; import { randomMap } from './world.kit.mjs';

const { FWD, BACK, LEFT, RIGHT, JUMP, DUCK } = BTN, H = HULL.half * 2, box = (x0, y0, z0, x1, y1, z1) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat: 'concrete' }), floor = box(-900, -32, -900, 900, 0, 900);
const player = (id, pos, yaw = 0) => { const p = { id, team: id & 1, pos: pos.slice(), vel: [0, 0, 0], yaw, pitch: 0, duck: 0, onGround: true, alive: true, hp: 100 }; initMove(p); return p; };
const step = (w, L, p, buttons, speed = 240) => moveStep(w, p, { buttons }, speed, TICK, null, L.filter((q) => q !== p).map((q) => ({ x: q.pos[0], y: q.pos[1], z: q.pos[2], h: hullHeight(q) })));
/** How deep two bodies are in each other, 0 = apart. */
const inside = (a, b) => Math.max(0, Math.min(H - Math.abs(a.pos[0] - b.pos[0]), H - Math.abs(a.pos[2] - b.pos[2]), Math.min(a.pos[1] + hullHeight(a), b.pos[1] + hullHeight(b)) - Math.max(a.pos[1], b.pos[1])));
const pairs = (L) => L.flatMap((a, i) => L.slice(i + 1).map((b) => [a, b])), clearEye = (w, p) => w.fits([p.pos[0], p.pos[1] + eyeHeight(p) + p.move.stepOffset - 0.5, p.pos[2]], 0.5, 1);

test('four players wander, push, jump and crouch in tight places: never in a wall, never in each other, the eye never in a ceiling', (t) => {
  const run = (w, starts, seed, ticks) => {
    const r = createRng(seed), L = starts.map((s, i) => player(i, s, i)), key = [0, 0, 0, 0], K = [FWD, FWD, FWD | LEFT, FWD | RIGHT, BACK, LEFT, RIGHT, 0]; let met = 0;
    for (let i = 0; i < ticks; i++) for (const p of L) {
      if ((i + p.id * 5) % 16 === 0) { key[p.id] = K[Math.floor(r.next() * 8)] | (r.next() < 0.3 ? JUMP : 0) | (r.next() < 0.3 ? DUCK : 0); if (r.next() < 0.5) { const q = L[Math.floor(r.next() * 4)]; if (q !== p) p.yaw = Math.atan2(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]); } }
      step(w, L, p, key[p.id]); const at = `seed ${seed} tick ${i} player ${p.id} at ${p.pos}`; assert.ok(w.fits(p.pos, HULL.half, hullHeight(p)), `in a wall: ${at}`); assert.ok(clearEye(w, p), `eye in a ceiling: ${at}`);
      for (const q of L) if (q !== p) { const d = inside(p, q); assert.ok(d < 0.01, `${d} deep in player ${q.id}: ${at}`); if (Math.hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]) < 40) met++; }
    }
    return met;
  };
  let met = 0, rooms = 0;
  for (let s = 100; s < 118; s++) { const map = randomMap(s, 60), wall = 330; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) map.brushes.push(box(a ? a * wall - 40 : -370, -64, b ? b * wall - 40 : -370, a ? a * wall + 40 : 370, 500, b ? b * wall + 40 : 370)); const w = createWorld(map), S = [[-60, 300, -60], [60, 300, -60], [-60, 300, 60], [60, 300, 60]]; if (S.some((p) => !w.fits(p, 16, 72))) continue; rooms++; met += run(w, S, s, 64 * 25); }
  for (const id in MAPS) { const M = MAPS[id], w = createWorld(M); for (let k = 0; k < 3; k++) { const c = M.spawns[k % 2][k % M.spawns[k % 2].length].pos, S = [[-40, -40], [40, -40], [-40, 40], [40, 40]].map(([x, z]) => [c[0] + x, c[1], c[2] + z]); if (S.some((p) => !w.fits(p, 16, 72))) continue; rooms++; met += run(w, S, 700 + k, 64 * 25); } }
  t.diagnostic(`${rooms} places, players side by side in ${met} player ticks`); assert.ok(rooms > 8 && met > 3000);
});

test('players who start in the same place slide apart in well under a second, also beside a wall and in a corner', () => {
  for (const [name, B, at] of [['open', [], [0, 0, 0]], ['wall', [box(16.02, 0, -300, 60, 200, 300)], [0, 0, 0]], ['corner', [box(16.02, 0, -300, 60, 200, 300), box(-300, 0, 16.02, 300, 200, 60)], [0, 0, 0]]]) for (const off of [0, 0.5, 7]) {
    const w = createWorld({ brushes: [floor, ...B] }), L = [player(0, at), player(1, [at[0] - off, 0, at[2]], 2), player(2, [at[0], 0, at[2] - off], 4), player(3, at, 1)]; let n = 0; for (; n < 64 && pairs(L).some(([a, b]) => inside(a, b) > 0); n++) for (const p of L) { step(w, L, p, 0); assert.ok(w.fits(p.pos, HULL.half, 72)); } assert.ok(n < 45, `${name} ${off}: ${n} ticks`);
    const s = L.map((p) => p.pos.slice()); for (let i = 0; i < 30; i++) for (const p of L) step(w, L, p, 0); assert.deepEqual(L.map((p) => p.pos), s, 'then they stand still');
  }
});

test('team mates: two who meet in a doorway pass each other, an enemy stays a wall, and everyone ends up apart', () => {
  const duel = (wide, mate) => {
    const w = createWorld({ brushes: [floor, box(-300, 0, -8, -wide / 2, 200, 8), box(wide / 2, 0, -8, 300, 200, 8)] }), a = player(0, [0, 0, 120]), b = player(1, [0, 0, -120], Math.PI), L = [a, b]; let deep = 0;
    for (let i = 0; i < 128; i++) for (const p of L) { const q = p === a ? b : a; moveStep(w, p, { buttons: Math.abs(p.pos[2]) > 200 && i > 40 ? 0 : FWD }, 240, TICK, null, [{ x: q.pos[0], y: q.pos[1], z: q.pos[2], h: 72, mate }]); assert.ok(w.fits(p.pos, HULL.half, 72)); deep = Math.max(deep, inside(a, b)); }
    return { through: a.pos[2] < -60 && b.pos[2] > 60, deep };
  };
  for (const wide of [56, 64, 80, 120]) { const R = duel(wide, true); assert.ok(R.through, `stuck in a door of ${wide}`); assert.ok(R.deep <= 12.01, `${R.deep} deep`); const E = duel(wide, false); assert.ok(!E.through && E.deep === 0, 'enemies'); }
  const w = createWorld({ brushes: [floor] }), L = [0, 1, 2, 3].map((i) => player(i, [i & 1, 0, i >> 1], i)), go = (p, k) => moveStep(w, p, { buttons: k }, 240, TICK, null, L.filter((q) => q !== p).map((q) => ({ x: q.pos[0], y: q.pos[1], z: q.pos[2], h: hullHeight(q), mate: true })));
  for (let i = 0; i < 64; i++) for (const p of L) go(p, 0); assert.ok(pairs(L).every(([a, b]) => inside(a, b) === 0)); const s = L.map((p) => p.pos.slice()); for (let i = 0; i < 30; i++) for (const p of L) go(p, 0); assert.deepEqual(L.map((p) => p.pos), s, 'then they stand still');
});

test('nobody stands up into a player on top, and gets up as soon as the way is free', () => {
  const w = createWorld({ brushes: [floor] }), a = player(0, [0, 0, 0]), b = player(1, [0, 54.02, 0]), L = [a, b]; a.duck = 1; for (let i = 0; i < 40; i++) for (const p of L) step(w, L, p, 0); assert.equal(a.duck, 1); assert.ok(b.onGround && inside(a, b) === 0);
  for (let i = 0; i < 80; i++) { step(w, L, b, FWD); step(w, L, a, 0); assert.ok(inside(a, b) < 0.01); } assert.equal(a.duck, 0); assert.ok(b.pos[1] < 1);
});

test('the smoothed eye of someone who comes down stairs stays under a low ceiling', () => {
  const w = createWorld({ brushes: [floor, box(-60, 72.5, -400, 60, 200, 400)] }), p = player(0, [0, 0, 0]); p.move.stepOffset = 27; for (let i = 0; i < 10; i++) { step(w, [p], p, FWD); assert.ok(clearEye(w, p), `offset ${p.move.stepOffset}`); }
  const q = player(0, [200, 0, 0]); q.move.stepOffset = 27; step(w, [q], q, 0); assert.ok(q.move.stepOffset > 20, 'free sky: smoothing as before');
});

const sim = (B, ...players) => ({ tick: 0, map: { brushes: B, bounds: { min: [-900, -100, -900], max: [900, 900, 900] } }, world: createWorld({ brushes: B }), events: [], grenades: [], nextId: 1, players: new Map(players.map((p) => [p.id, p])) });
test('grenades: through a hole they fit, not through a smaller one, never into anything, a soft bounce off a body', () => {
  const lob = (S, pos, vel, n = 100) => { const g = { gid: 1, kind: 'smoke', by: 9, team: 0, pos: pos.slice(), vel: vel.slice(), t: 0, state: 'fly', rest: false }; S.grenades = [g]; for (let i = 0; i < n && g.state === 'fly'; i++) { S.tick++; grenadeStep(S); } return g; };
  const hole = (h) => sim([box(-200, 0, -10, -h / 2, 200, 0), box(h / 2, 0, -10, 200, 200, 0)]); assert.ok(lob(hole(5), [0, 100, 100], [0, 0, -600], 30).pos[2] < -100, 'fits'); assert.ok(lob(hole(4), [0, 100, 100], [0, 0, -600], 30).pos[2] > 0, 'too small');
  const r = createRng(9); for (let s = 0; s < 14; s++) { const S = sim([...randomMap(300 + s, 60).brushes, floor]); for (let k = 0; k < 14; k++) { const g = { gid: k + 1, kind: 'smoke', by: 9, team: 0, pos: [(r.next() - 0.5) * 300, 220 + r.next() * 80, (r.next() - 0.5) * 300], vel: [0, 1, 2].map(() => (r.next() - 0.5) * 1200), t: 0, state: 'fly', rest: false }; if (!S.world.fits([g.pos[0], g.pos[1] - 2.2, g.pos[2]], 2.2, 4.4)) continue; S.grenades = [g]; for (let i = 0; i < 110 && g.state === 'fly'; i++) { S.tick++; grenadeStep(S); assert.ok(S.world.fits([g.pos[0], g.pos[1] - 2.15, g.pos[2]], 2.15, 4.3), `map ${s} grenade ${k} tick ${i} ${g.pos}`); } } }
  const q = player(2, [0, 0, -200], Math.PI), g = lob(sim([floor], q), [0, 60, 0], [0, 60, -600], 40); assert.ok(g.pos[2] > -190, `went through the body to ${g.pos}`);
  const T = sim([floor, box(-60, 0, -40, 60, 200, -20)], player(1, [0, 0, 0])); throwGrenade(T, T.players.get(1), { kind: 'he', from: [0, 64, 0], yaw: 0, pitch: 0 }); assert.ok(T.grenades[0].pos[2] > -18 && T.world.fits([0, T.grenades[0].pos[1] - 2.2, T.grenades[0].pos[2]], 2.2, 4.4), 'thrown right at a wall it stays on this side');
});
