// Bots as a side: filling seats, sharing what they see, playing for the zone, not shooting mates.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim.js'; import { createCrew } from '../src/bot/crew.js'; import { createTeam } from '../src/bot/team.js';
import { BTN } from '../src/shared.js'; import { ZONED } from './zone.kit.mjs';

function game({ level = 2, seed = 5, mode = 'duo', people = [], map = ZONED } = {}) {
  const sim = createSim({ map, mode, seed }), crew = createCrew(sim, { level }), me = people.map((team, i) => sim.addPlayer({ team, name: 'me' + i })); crew.fill(); const log = [];
  const run = (s, each) => { for (let i = 0; i < Math.round(s * 64); i++) { const c = crew.cmds(); each?.(c); log.push(...sim.step(c)); } };
  const until = (phase, max = 200) => { for (let i = 0; i < 64 * max && sim.rules.state.phase !== phase; i++) log.push(...sim.step(crew.cmds())); assert.equal(sim.rules.state.phase, phase); };
  return { sim, crew, me, log, run, until, P: () => [...sim.players.values()] };
}
const inside = (sim, p) => { const z = sim.map.zones[sim.rules.state.zone.i]; return p.pos[0] >= z.min[0] && p.pos[0] <= z.max[0] && p.pos[2] >= z.min[2] && p.pos[2] <= z.max[2]; };

test('fill puts bots with different names on the empty seats; people take them and leave them again', () => {
  const g = game({ people: [0] }); assert.deepEqual([0, 1].map((t) => g.P().filter((p) => p.team === t).length), [2, 2]); assert.equal(new Set(g.P().map((p) => p.name)).size, 4); assert.equal(g.crew.fill(), 0);
  const id = g.crew.seatFor(); assert.equal(g.sim.players.get(id).team, 1, 'the side with fewer people'); assert.equal(g.sim.players.get(g.crew.seatFor(0)).team, 0);
  g.sim.takeSeat(id, { name: 'guest' }); assert.equal(g.crew.cmds()[id], undefined, 'a person is not steered');
  g.crew.drive(id); assert.ok(g.crew.cmds()[id], 'until he has lost the connection'); g.crew.release(id); assert.equal(g.crew.cmds()[id], undefined);
  g.sim.leaveSeat(id, { name: g.crew.nextName() }); assert.ok(g.crew.cmds()[id]);
});

test('an undefended zone is taken and held until the round is won', () => {
  for (const level of [0, 1, 2, 3]) {
    const g = game({ level, seed: 11 + level, people: [1, 1] }); g.until('live'); // two people who never leave their spawn
    for (const p of g.me) p.pos = [560, 1, -1180];
    for (let i = 0; i < 64 * 90 && g.sim.rules.state.phase === 'live'; i++) { for (const p of g.me) { p.hp = 100; p.pos = [560, 1, -1180 - p.seat * 40]; } g.log.push(...g.sim.step(g.crew.cmds())); }
    const end = g.log.filter((e) => e.t === 'roundend').at(-1); assert.ok(end, `L${level}: round decided`); assert.ok(end.winner === 0 && /zone|elim|time/.test(end.reason), `L${level}: ${end.winner} ${end.reason}`);
  }
});

test('a call reaches the mates late, only the own side, and is forgotten', () => {
  const g = game({ level: 2 }); g.until('live'); const [a, b, c] = g.P(), T0 = createTeam(g.sim, 0, 2), T1 = createTeam(g.sim, 1, 2); T0.step(); T1.step();
  g.sim.step({}); g.sim.events.length = 0; g.sim.events.push({ t: 'spot', id: b.id, by: a.id, team: 0, pos: b.pos.slice() }); T0.step(); T1.step(); assert.equal(T0.callFor(c, 9999), null, 'not at once');
  const wait = (s) => { for (let i = 0; i < s * 64; i++) { g.sim.step({}); g.sim.events.length = 0; T0.step(); T1.step(); } };
  wait(0.9); assert.equal(T0.callFor(c, 9999)?.id, b.id); assert.equal(T0.callFor(a, 9999), null, 'his own sighting is no news to him'); assert.equal(T1.callFor(b, 9999), null);
  wait(6.5); assert.equal(T0.callFor(c, 9999), null);
});

test('a bot goes where its human mate points', () => {
  const g = game({ level: 2, people: [0], seed: 21, map: { ...ZONED, zones: [] } }); g.until('live'); const [me] = g.me, mate = g.P().find((p) => p.team === 0 && p !== me), foes = g.P().filter((p) => p.team === 1), to = [-880, 0, 500];
  for (const f of foes) f.pos = [560, 1, -1180 - f.seat * 40]; assert.ok(g.sim.rules.mark(me, to)); let best = Infinity;
  for (let i = 0; i < 64 * 14 && best > 90; i++) { for (const f of foes) { f.pos = [560, 1, -1180 - f.seat * 40]; f.hp = 100; } const c = g.crew.cmds(); for (const f of foes) delete c[f.id]; g.sim.step(c); best = Math.min(best, Math.hypot(mate.pos[0] - to[0], mate.pos[2] - to[2])); }
  assert.ok(best <= 90, `came as near as ${Math.round(best)}`);
});

test('nobody fires with a mate in front of the barrel', () => {
  const box = (min, max) => ({ type: 'box', min, max, mat: 'concrete' }), hall = { id: 'hall', brushes: [box([-1500, -32, -1500], [1500, 0, 1500])], props: [], cover: [], spawns: [[{ pos: [0, 0, 350], yaw: 0 }, { pos: [0, 0, 260], yaw: 0 }], [{ pos: [0, 0, -350], yaw: Math.PI }, { pos: [600, 0, -350], yaw: Math.PI }]], nav: { nodes: [[0, 0, 350]], links: [] }, bounds: { min: [-1500, -32, -1500], max: [1500, 400, 1500] } };
  const g = game({ map: hall, level: 3, seed: 8 }); g.until('live'); let fired = 0;
  for (let i = 0; i < 64 * 3; i++) { const c = g.crew.cmds(); for (const p of g.P()) { const cmd = c[p.id]; if (!p.alive || !cmd) continue; const mate = g.P().find((m) => m.team === p.team && m !== p && m.alive); if (!(cmd.buttons & BTN.FIRE)) continue; fired++; if (!mate) continue;
    const dx = -Math.sin(cmd.yaw), dz = -Math.cos(cmd.yaw), mx = mate.pos[0] - p.pos[0], mz = mate.pos[2] - p.pos[2], along = mx * dx + mz * dz; assert.ok(!(along > 20 && Math.abs(mx * dz - mz * dx) < 10), `player ${p.id} fires into his mate`); } g.sim.step(c); }
  assert.ok(fired > 0);
});

test('the same seed gives the same 2v2 match, and thinking stays cheap', () => {
  let ms = 0; const once = () => { const g = game({ level: 3, seed: 33 }), t0 = performance.now(); g.run(60); ms += performance.now() - t0; return JSON.stringify(g.sim.snapshot()); };
  assert.equal(once(), once()); assert.ok(ms / (2 * 60 * 64) < 0.6, `${(ms / 7680).toFixed(3)} ms per tick with four bots`);
});
