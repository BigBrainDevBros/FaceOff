// Grenades in numbers: throw range, bounce, blast, flash, smoke volume, fire, JSON state. Owner: gunplay.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js'; import { BTN, TICK } from '../src/shared.js'; import { combatStep, initCombat } from '../src/sim/combat.js'; import { grenadeStep, smokeBlocks, smokeCells, smokeDepth } from '../src/sim/grenades.js';

const box = (x0, y0, z0, x1, y1, z1, mat = 'concrete') => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat });
function field({ kind = 'he', brushes = [], foe = [0, 0, -2000], profile = 'competitive' } = {}) {
  const map = { brushes: [box(-4000, -32, -4000, 4000, 0, 4000), ...brushes], bounds: { min: [-4000, -32, -4000], max: [4000, 1000, 4000] } }, all = [];
  const sim = { tick: 0, time: 0, profile, map, world: createWorld(map), players: new Map(), events: [], grenades: [], nextId: 5, canFire: true, rules: { state: { phase: 'live' } }, kill(v) { v.alive = false; } };
  const mk = (id, team, pos, yaw) => { const p = { id, team, pos, vel: [0, 0, 0], yaw, pitch: 0, onGround: true, duck: 0, hp: 100, armor: 0, helmet: false, alive: true, weapons: { 1: null, 2: null, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: [] }, slot: 3, lastSlot: 3, punch: [0, 0], scope: 0, lastCmdSeq: 0, stats: { damage: 0 } }; initCombat(p); sim.players.set(id, p); return p; };
  const a = mk(1, 0, [0, 0, 0], 0), b = mk(2, 1, foe, Math.PI); a.weapons[4] = [kind]; a.slot = 4; let seq = 0;
  const go = (n, buttons = 0) => { for (let i = 0; i < n; i++) { sim.tick++; sim.time += TICK; sim.events = []; for (const p of sim.players.values()) if (p.alive) combatStep(sim, p, { seq: ++seq, buttons: p === a ? buttons : 0, yaw: p.yaw, pitch: p.pitch, slot: 0, fireFrac: -1, viewTick: 0 }); grenadeStep(sim); all.push(...sim.events); } return all; };
  const find = (t) => all.filter((e) => e.t === t); go(70); return { sim, a, b, go, all, find, toss(buttons = BTN.FIRE) { go(3, buttons); go(1); } };
}

test('far, medium and near throws; the hand goes back to a weapon', (t) => {
  const range = (b) => { const F = field({ kind: 'smoke' }); F.toss(b); assert.equal(F.find('throw').length, 1); assert.deepEqual(F.a.weapons[4], []); F.go(400); const d = F.find('detonate')[0]; assert.ok(d, 'smoke opened'); assert.equal(F.a.slot, 3); return Math.hypot(d.pos[0], d.pos[2]); };
  const far = range(BTN.FIRE), mid = range(BTN.FIRE | BTN.ALT), near = range(BTN.ALT); t.diagnostic(`throw on flat ground: far ${far.toFixed(0)} u, medium ${mid.toFixed(0)} u, near ${near.toFixed(0)} u`); assert.ok(far > mid * 1.3 && mid > near * 1.3 && far > 700 && far < 1600);
});
test('a grenade bounces off a wall and never passes it', () => {
  const F = field({ kind: 'smoke', brushes: [box(-500, 0, -330, 500, 400, -300, 'metal')] }); F.a.pitch = 0.1; F.toss(); let far = 0; for (let i = 0; i < 300; i++) { F.go(1); for (const g of F.sim.grenades) far = Math.min(far, g.pos[2]); } assert.ok(far > -300, `z ${far}`); assert.ok(F.find('bounce').some((e) => e.mat === 'metal'));
});
test('blast: falls with distance, armour helps, a wall protects', (t) => {
  const hit = (d, o = {}) => { const F = field({ foe: [0, 0, -d], ...o }); if (o.armor) F.b.armor = 100; F.sim.grenades.push({ gid: 99, kind: 'he', by: 1, team: 0, pos: [0, 3, o.at ?? 0], vel: [0, 0, 0], t: 1.54, state: 'fly', rest: true }); F.a.pos = [2000, 0, 0]; F.go(3); const h = F.find('hurt')[0]; return h ? h.dmg : 0; };
  const L = [30, 100, 150, 200, 300].map((d) => hit(d)); t.diagnostic(`he damage at 30/100/150/200/300 u: ${L.join(' ')}`); assert.ok(L[0] > 85 && L[0] < 99); for (let i = 1; i < L.length; i++) assert.ok(L[i] < L[i - 1]); assert.equal(hit(400), 0); assert.ok(hit(100, { armor: true }) < hit(100) * 0.65); assert.equal(hit(120, { brushes: [box(-300, 0, -60, 300, 300, -50)] }), 0);
});
test('flash: facing it is worst, a wall blocks it, casual is shorter', () => {
  const blind = (yaw, o = {}) => { const F = field({ foe: [0, 0, -400], ...o }); F.b.yaw = yaw; F.a.pos = [3500, 0, 3500]; F.sim.grenades.push({ gid: 99, kind: 'flash', by: 1, team: 0, pos: [0, 60, 0], vel: [0, 0, 0], t: 1.54, state: 'fly', rest: true }); F.go(1); return F.b.blind; };
  const face = blind(Math.PI), side = blind(Math.PI / 2), away = blind(0); assert.ok(face > 3.5 && face > side && side > away && away < 1.2, [face, side, away].join()); assert.ok(blind(Math.PI, { profile: 'casual' }) < face); assert.equal(blind(Math.PI, { brushes: [box(-300, 0, -60, 300, 300, -50)] }), 0);
});
test('smoke hides, follows walls, opens and fades; an explosion tears a hole', (t) => {
  const F = field({ kind: 'smoke' }), g = { gid: 9, kind: 'smoke', by: 1, team: 0, pos: [0, 2, -400], vel: [0, 0, 0], t: 0.5, state: 'smoke', time: 18, rest: true, holes: [] }; F.sim.grenades.push(g); F.go(40);
  const see = (x) => !smokeBlocks(F.sim, [x, 64, 0], [x, 64, -800]); assert.equal(see(0), false); assert.equal(see(90), false); assert.equal(see(190), true); t.diagnostic(`depth through the middle ${smokeDepth(F.sim, [0, 64, 0], [0, 64, -800])} u, cells ${smokeCells(F.sim.world, g.pos).cells.length}`);
  F.sim.grenades.push({ gid: 10, kind: 'he', by: 1, team: 0, pos: [0, 40, -400], vel: [0, 0, 0], t: 1.54, state: 'fly', rest: true }); F.go(20); assert.equal(see(0), true, 'hole'); F.go(64 * 4); assert.equal(see(0), false, 'closed again'); F.go(64 * 14); assert.equal(see(0), true); assert.ok(F.find('expire').some((e) => e.gid === 9));
  const w = field({ brushes: [box(-600, 0, -420, 600, 300, -410)] }).sim.world, c = smokeCells(w, [0, 2, -380]).cells; assert.ok(c.every((q) => q[2] > -410), 'no smoke behind the wall'); assert.ok(Math.max(...c.map((q) => Math.abs(q[0]))) > 100);
  const t0 = performance.now(); smokeCells(w, [1, 2, 0]); t.diagnostic(`filling took ${(performance.now() - t0).toFixed(1)} ms`);
});
test('fire burns who stands in it, smoke puts it out', () => {
  const F = field({ foe: [30, 0, -400] }); F.a.pos = [2000, 0, 0]; F.sim.grenades.push({ gid: 9, kind: 'fire', by: 1, team: 0, pos: [0, 10, -400], vel: [0, -300, 0], t: 1, state: 'fly', rest: false }); F.go(66); const h = F.find('hurt'); assert.ok(h.length >= 3 && h.every((e) => e.weapon === 'fire')); const g = F.sim.grenades[0]; assert.equal(g.state, 'fire'); assert.ok(g.pts.length > 15 && g.pts.every((p) => Math.abs(p[1]) < 0.1));
  F.sim.grenades.push({ gid: 10, kind: 'smoke', by: 1, team: 0, pos: [60, 2, -400], vel: [0, 0, 0], t: 1.7, state: 'fly', rest: true }); F.go(3); assert.ok(!F.sim.grenades.some((x) => x.kind === 'fire'));
});
test('grenade state is JSON and gives the same future after a copy', () => {
  const A = field({ kind: 'fire', foe: [0, 0, -600] }), B = field({ kind: 'fire', foe: [0, 0, -600] }); A.toss(); B.toss(); A.go(20); B.go(20); B.sim.grenades = JSON.parse(JSON.stringify(B.sim.grenades)); A.go(200); B.go(200); assert.deepEqual(B.sim.grenades, A.sim.grenades); assert.equal(B.b.hp, A.b.hp);
});
