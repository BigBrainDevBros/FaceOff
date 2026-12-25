import test from 'node:test'; import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim.js';
import { sees } from '../src/sim/spot.js';
import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { TICK } from '../src/shared.js';

const base = MAPS[DEFAULT_MAP], mid = { id: 'mid', name: ['中', 'mid'], min: [-120, 0, -120], max: [120, 90, 120] };
const zoned = { ...base, zones: [mid, { ...mid, id: 'b', min: [300, 0, -120], max: [500, 90, 120] }] };
function match({ map = zoned, mode = 'duo', seed = 3, wait = false } = {}) {
  const sim = createSim({ map, mode, seed, wait }), log = [], P = [];
  for (let i = 0; i < sim.rules.config.teamSize * 2; i++) P.push(sim.addPlayer({ team: i % 2, name: 'p' + i, bot: i > 0 }));
  const run = (s) => { for (let i = 0; i < Math.round(s / TICK); i++) log.push(...sim.step({})); };
  const until = (phase) => { for (let i = 0; i < 64 * 200 && sim.rules.state.phase !== phase; i++) log.push(...sim.step({})); assert.equal(sim.rules.state.phase, phase); };
  const put = (p, x, z) => { p.pos = [x, 1, z]; p.vel = [0, 0, 0]; };
  const kill = (v, k) => sim.kill(v, k, { weapon: 'ak47', head: false, pos: v.pos, dir: [0, 0, 0] });
  const centre = () => { const z = sim.map.zones[sim.rules.state.zone.i]; return [(z.min[0] + z.max[0]) / 2, (z.min[2] + z.max[2]) / 2]; };
  return { sim, P, log, run, until, put, kill, centre, R: sim.rules, ev: (t) => log.filter((e) => e.t === t) };
}

test('2v2: seats, four different spawns, and a round goes on until a whole side is down', () => {
  const g = match(); assert.deepEqual(g.P.map((p) => [p.team, p.seat]), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  assert.equal(new Set(g.P.map((p) => p.pos.join())).size, 4);
  g.until('live'); g.kill(g.P[1], g.P[0]); g.run(1); assert.equal(g.R.state.phase, 'live');
  g.kill(g.P[3], g.P[2]); g.run(0.1); assert.equal(g.R.state.phase, 'end'); assert.equal(g.ev('roundend').at(-1).reason, 'elim');
});

test('the zone opens late, is won by standing in it alone, and two teams in it stop the clock', () => {
  const g = match(), [a, b] = g.P, cfg = g.R.config; assert.ok(g.R.state.zone, 'chosen before the round starts'); g.until('live');
  const [x, z] = g.centre(); g.put(a, x, z); g.run(cfg.zoneOpen - 1); assert.equal(g.R.state.zone.open, false); assert.equal(g.R.state.zone.hold[0], 0);
  g.run(5); const held = g.R.state.zone.hold[0]; assert.ok(held > 3.5 && held < 4.5, `held ${held}`); assert.equal(g.R.state.zone.owner, 0);
  g.put(b, x + 40, z); g.run(3); assert.equal(g.R.state.zone.contested, true); assert.ok(Math.abs(g.R.state.zone.hold[0] - held) < 0.1);
  g.put(b, ...[0, 1160]); g.put(a, 0, -1160); g.run(2); assert.equal(g.R.state.zone.owner, -1); assert.ok(g.R.state.zone.hold[0] >= held - 0.1, 'progress stays');
  g.put(a, x, z); g.run(cfg.zoneHold); assert.equal(g.R.state.phase === 'live', false); const end = g.ev('roundend').at(-1); assert.deepEqual([end.winner, end.reason], [0, 'zone']);
  assert.deepEqual([...new Set(g.ev('zone').map((e) => e.state))].sort(), ['contested', 'lost', 'open', 'set', 'taken']);
});

test('time out: zone time first, then players alive, then health', () => {
  const g = match(); g.until('live'); const [x, z] = g.centre(); g.run(g.R.config.zoneOpen); g.kill(g.P[2], g.P[1]); g.put(g.P[0], x, z); g.run(4); g.put(g.P[0], 0, -1160); g.until('end');
  assert.deepEqual([g.ev('roundend').at(-1).winner, g.ev('roundend').at(-1).reason], [0, 'time'], 'one man down but held the zone');
  g.until('freeze'); g.until('live'); g.kill(g.P[2], g.P[1]); g.P[1].hp = 5; g.until('end'); assert.equal(g.ev('roundend').at(-1).winner, 1, 'more alive beats more health');
});

test('every zone comes up once before one repeats, the same for the same seed', () => {
  const order = (seed) => { const g = match({ seed }); const out = [g.R.state.zone.i]; for (let i = 0; i < 3; i++) { g.until('live'); g.kill(g.P[1], g.P[0]); g.kill(g.P[3], g.P[0]); g.until('freeze'); out.push(g.R.state.zone.i); } return out; };
  for (const s of [1, 2, 3]) { const o = order(s); assert.notEqual(o[0], o[1]); assert.notEqual(o[2], o[3]); assert.deepEqual(o, order(s)); }
});

test('team damage is scaled, killing a mate costs a kill instead of paying one', () => {
  const g = match(), [a, b, c] = g.P; g.until('live');
  assert.equal(g.R.damageScale(a, b), 1); assert.equal(g.R.damageScale(a, c), g.R.config.friendlyFire); assert.equal(g.R.damageScale(a, a), 1); assert.equal(g.R.damageScale(null, a), 1);
  const money = a.money; g.kill(c, a); assert.equal(a.stats.kills, -1); assert.ok(a.money <= money);
});

test('gift: the giver pays, the mate gets the gun, and only when he has none', () => {
  const g = match(), [a, , c] = g.P, gun = 'mp9'; a.money = 5000; assert.equal(g.R.state.phase, 'freeze');
  const id = g.sim.rules.giftQuote(a, gun).why === 'side' ? 'mac10' : gun, q = g.R.giftQuote(a, id); assert.deepEqual([q.ok, q.to], [true, c.id]);
  assert.equal(g.R.buy(a, 'gift:' + id).ok, true); assert.equal(a.money, 5000 - q.cost); assert.equal(c.weapons[1].id, id); assert.equal(a.weapons[1], null);
  assert.equal(g.R.buy(a, 'gift:' + id).why, 'nobody'); g.run(0.1); assert.equal(g.ev('buy').at(-1).to, c.id);
});

test('marks reach the team only once a second; nonsense is refused', () => {
  const g = match(), [a] = g.P; g.until('live'); assert.equal(g.R.mark(a, [1, 2, 3]), true); assert.equal(g.R.mark(a, [1, 2, 3]), false); g.run(1.1);
  assert.equal(g.R.mark(a, [1, NaN, 3]), false); assert.equal(g.R.mark(a, null), false); assert.equal(g.R.mark(a, [4, 5, 6.4]), true); g.run(0.1);
  assert.deepEqual(g.ev('mark').at(-1).pos, [4, 5, 6]); assert.equal(g.ev('mark').at(-1).team, 0);
});

test('spot: only what is in view and not behind a wall', () => {
  const box = { ...zoned, zones: [] }, g = match({ map: box }); g.until('live'); const [a, b] = g.P;
  a.pos = [0, 1, -1160]; b.pos = [0, 1, 1160]; assert.equal(sees(g.sim, a, b), false, 'the whole map is in between');
  const s = box.spawns[0][0].pos; a.pos = [...s]; b.pos = [s[0] + 150, s[1], s[2]]; a.pitch = 0; a.yaw = -Math.PI / 2; assert.equal(sees(g.sim, a, b), true); a.yaw = Math.PI / 2; assert.equal(sees(g.sim, a, b), false);
  a.yaw = -Math.PI / 2; g.log.length = 0; g.run(0.5); assert.ok(g.ev('spot').some((e) => e.id === b.id && e.by === a.id && e.team === 0));
});

test('lobby: wait keeps warm-up, seats change hands, teams can be swapped, begin starts it', () => {
  const g = match({ wait: true }), [a, b, c] = g.P; g.run(1); assert.equal(g.R.state.phase, 'warmup');
  assert.equal(g.sim.takeSeat(b.id, { name: 'guest' }), true); assert.equal(b.bot, false); assert.equal(g.sim.takeSeat(b.id), false, 'already a person');
  assert.equal(g.sim.setTeam(a.id, 1), true); assert.equal(a.team, 1); assert.deepEqual([0, 1].map((t) => g.P.filter((p) => p.team === t).length), [2, 2]);
  assert.equal(new Set(g.P.map((p) => `${p.team}:${p.seat}`)).size, 4); assert.equal(g.sim.setTeam(c.id, 1), false, 'two people are there already');
  assert.equal(g.R.begin(), true); assert.equal(g.R.state.phase, 'freeze'); assert.equal(g.sim.setTeam(a.id, 0), false); assert.equal(g.R.begin(), false);
  const money = b.money; assert.equal(g.sim.leaveSeat(b.id, { name: 'Ash' }), true); assert.equal(b.bot, true); assert.equal(b.money, money);
});
