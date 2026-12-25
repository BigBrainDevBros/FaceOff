import test from 'node:test'; import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim.js';
import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { WEAPONS } from '../src/sim/weapons.js';
import { ECON, lossBonus, killReward, defaultPistol } from '../src/sim/economy.js';
import { TICK } from '../src/shared.js';

const map = MAPS[DEFAULT_MAP];
function duel(seed = 1) {
  const sim = createSim({ map, seed }), a = sim.addPlayer({ team: 0, name: 'a' }), b = sim.addPlayer({ team: 1, name: 'b' }), log = [];
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds / TICK); i++) log.push(...sim.step({})); };
  const until = (phase) => { for (let i = 0; i < 64 * 200 && sim.rules.state.phase !== phase; i++) log.push(...sim.step({})); assert.equal(sim.rules.state.phase, phase); };
  const kill = (v, k, weapon = WEAPONS.ak47 ? 'ak47' : k.weapons[k.slot].id) => sim.kill(v, k, { weapon, head: false, pos: v.pos, dir: [0, 0, 0] });
  // one full round won by `side`; returns after the next freeze has begun
  const win = (side) => { until('live'); const [w, l] = [...sim.players.values()].sort((x) => (x.team === side ? -1 : 1)); kill(l, w); until('end'); run(sim.rules.config.endTime + 0.1); };
  return { sim, a, b, log, run, until, kill, win, R: sim.rules };
}
const ev = (log, t) => log.filter((e) => e.t === t);

test('warm-up until both are present, then an 8 s freeze and a 1:40 round', () => {
  const sim = createSim({ map, seed: 1 }), a = sim.addPlayer({ team: 0 });
  sim.step({}); assert.equal(sim.rules.state.phase, 'warmup'); assert.equal(a.money, ECON.max); assert.ok(sim.canMove && sim.canFire);
  const b = sim.addPlayer({ team: 1 }); assert.equal(sim.rules.state.phase, 'freeze'); assert.equal(a.money, 800); assert.equal(b.money, 800);
  const events = sim.step({}); assert.ok(events.some((e) => e.t === 'phase' && e.phase === 'freeze' && e.dur === 8), 'queued phase event is delivered');
  assert.equal(sim.canMove, false); assert.equal(sim.canFire, false);
  for (let i = 0; i < 64 * 8 + 1; i++) sim.step({});
  assert.equal(sim.rules.state.phase, 'live'); assert.ok(Math.abs(sim.rules.state.until - sim.time - 100) < 0.1);
  assert.equal(a.weapons[2].id, defaultPistol(0)); assert.equal(b.weapons[2].id, defaultPistol(1)); assert.equal(a.weapons[1], null);
});

test('elimination pays 3250 / 1400 rising to 3400, plus the kill reward, and gives an MVP', () => {
  const g = duel();
  const money = [];
  for (let i = 0; i < 6; i++) { g.until('live'); g.a.money = 0; g.b.money = 0; g.kill(g.b, g.a); g.until('end'); money.push([g.a.money, g.b.money]); g.run(4.1); }
  assert.deepEqual(money.map((m) => m[1]), [1400, 1900, 2400, 2900, 3400, 3400]);
  assert.equal(money[0][0], ECON.win + killReward('ak47'));
  assert.equal(g.a.stats.mvps, 6); assert.equal(ev(g.log, 'roundend').at(-1).mvp, g.a.id);
  assert.deepEqual(g.R.state.score, [6, 0]); assert.equal(lossBonus(99), 3400);
});

test('money is capped at 16000', () => {
  const g = duel(); g.until('live'); g.a.money = 15900; g.kill(g.b, g.a); g.until('end'); assert.equal(g.a.money, 16000);
});

test('time out: more hp wins, equal hp is a draw for nobody', () => {
  const g = duel(); g.until('live'); g.b.hp = 40; g.run(100.2);
  let end = ev(g.log, 'roundend').at(-1); assert.deepEqual([end.winner, end.reason], [0, 'time']); assert.deepEqual(end.score, [1, 0]);
  g.until('freeze'); g.until('live'); g.run(100.2);
  end = ev(g.log, 'roundend').at(-1); assert.deepEqual([end.winner, end.reason, end.mvp], [-1, 'time', 0]); assert.deepEqual(end.score, [1, 0]);
});

test('sides swap after 8 rounds, first to 9 wins', () => {
  const g = duel();
  for (let i = 0; i < 8; i++) g.win(g.a.team);
  assert.equal(g.R.state.round, 9); assert.equal(g.a.team, 1); assert.equal(g.b.team, 0); assert.deepEqual(g.R.state.score, [0, 8]);
  assert.equal(g.a.money, 800); assert.equal(g.a.weapons[2].id, defaultPistol(1));
  g.win(g.a.team); assert.equal(g.R.state.phase, 'over'); const m = ev(g.log, 'matchend'); assert.equal(m.length, 1); assert.deepEqual([m[0].winner, m[0].mvp], [1, g.a.id]);
});

test('at 8:8 the next round decides', () => {
  const g = duel();
  for (let i = 0; i < 16; i++) g.win(i % 2 ? g.b.team : g.a.team);
  assert.equal(g.R.state.phase, 'freeze'); assert.deepEqual(g.R.state.score, [8, 8]); g.win(g.b.team); assert.equal(g.R.state.phase, 'over'); assert.equal(ev(g.log, 'matchend')[0].winner, g.b.team);
});

test('survivors keep their gear, the dead respawn with pistol and knife', () => {
  const g = duel(); g.sim.step({});
  for (const p of [g.a, g.b]) { p.money = 16000; assert.ok(g.R.buy(p, 'ak47').ok || g.R.buy(p, 'm4a4').ok); assert.ok(g.R.buy(p, 'helmet').ok); assert.ok(g.R.buy(p, 'he').ok); }
  const gun = g.a.weapons[1].id; g.until('live'); g.a.weapons[1].mag = 3; g.kill(g.b, g.a); g.until('end'); g.until('freeze');
  assert.equal(g.a.weapons[1].id, gun); assert.equal(g.a.weapons[1].mag, WEAPONS[gun].mag); assert.ok(g.a.helmet && g.a.armor === 100); assert.deepEqual(g.a.weapons[4], ['he']); assert.equal(g.a.slot, 1); assert.equal(g.a.hp, 100);
  assert.equal(g.b.weapons[1], null); assert.equal(g.b.helmet, false); assert.equal(g.b.armor, 0); assert.deepEqual(g.b.weapons[4], []); assert.equal(g.b.weapons[2].id, defaultPistol(1)); assert.ok(g.b.alive);
});

test('buying: freeze anywhere, 10 s of live near spawn, not after', () => {
  const g = duel(); g.a.money = 16000;
  assert.ok(g.R.canBuy(g.a)); g.until('live'); g.run(2); assert.ok(g.R.canBuy(g.a));
  const home = g.a.pos.slice(); g.a.pos = [home[0] + 2000, home[1], home[2]]; assert.equal(g.R.buy(g.a, 'flash').why, 'zone'); g.a.pos = home;
  assert.ok(g.R.buy(g.a, 'flash').ok); assert.equal(g.R.sell(g.a, 'flash').why, 'closed', 'no selling once the round is live');
  g.run(8.5); assert.equal(g.R.buy(g.a, 'smoke').why, 'time');
});

test('prices, limits and refunds', () => {
  const g = duel(); const { R, a } = g; g.sim.step({});
  assert.equal(R.buy(a, 'awp').why, 'money'); assert.equal(R.buy(a, 'ak47').why, 'side'); assert.equal(R.buy(a, 'nothing').why, 'unknown'); assert.equal(R.buy(a, 'knife').why, 'unknown'); assert.equal(a.money, 800);
  a.money = 16000;
  assert.equal(R.buy(a, 'armor').cost, 650); assert.equal(R.buy(a, 'helmet').cost, 350); assert.equal(R.buy(a, 'helmet').why, 'owned');
  assert.ok(R.sell(a, 'helmet').ok); assert.deepEqual([a.armor, a.helmet], [100, false]); assert.ok(R.sell(a, 'armor').ok); assert.deepEqual([a.armor, a.money], [0, 16000]);
  assert.equal(R.buy(a, 'helmet').cost, 1000); R.sell(a, 'helmet');
  for (const n of ['flash', 'flash']) assert.ok(R.buy(a, n).ok);
  assert.equal(R.buy(a, 'flash').why, 'limit'); assert.ok(R.buy(a, 'he').ok); assert.equal(R.buy(a, 'he').why, 'limit'); assert.ok(R.buy(a, 'smoke').ok); assert.equal(R.buy(a, 'fire').why, 'limit');
  for (const n of ['flash', 'flash', 'he', 'smoke']) assert.ok(R.sell(a, n).ok);
  assert.equal(a.money, 16000); assert.equal(R.sell(a, 'he').why, 'not-bought');
  // swapping a gun bought this freeze time refunds it first
  const pistol = a.weapons[2].id;
  R.buy(a, 'deagle'); if (WEAPONS.deagle) { assert.equal(a.weapons[2].id, 'deagle'); assert.ok(R.sell(a, 'deagle').ok); assert.equal(a.weapons[2].id, pistol); R.buy(a, 'deagle'); assert.ok(R.buy(a, pistol).ok); assert.equal(a.weapons[2].id, pistol); assert.equal(a.money, 16000); }
  const events = g.sim.step({}); assert.ok(events.some((e) => e.t === 'buy' && e.cost === 650)); assert.ok(events.some((e) => e.t === 'buy' && e.sold));
});

test('rules state survives JSON and a leaver returns to the same score', () => {
  const g = duel(); g.win(g.a.team); assert.deepEqual(JSON.parse(JSON.stringify(g.R.state)), g.R.state);
  const money = g.a.money; g.R.onLeave(g.b); g.sim.removePlayer(g.b.id); g.sim.step({}); assert.equal(g.R.state.phase, 'warmup'); assert.equal(g.R.state.reason, 'abandoned');
  g.sim.addPlayer({ team: 1, name: 'b' }); assert.equal(g.R.state.phase, 'freeze'); assert.deepEqual(g.R.state.score, [1, 0]); assert.equal(g.a.money, money); assert.equal(g.R.state.round, 2);
});

test('a finished match restarts once both ask for a rematch', () => {
  const g = duel(); for (let i = 0; i < 9; i++) g.win(i === 8 ? 1 - g.a.team : g.a.team);
  while (g.R.state.phase !== 'over') g.win(g.a.team);
  assert.ok(g.R.buy(g.a, 'rematch').ok); assert.equal(g.R.state.phase, 'over'); g.R.buy(g.b, 'rematch'); assert.equal(g.R.state.phase, 'freeze'); assert.deepEqual(g.R.state.score, [0, 0]); assert.equal(g.a.money, 800);
});
