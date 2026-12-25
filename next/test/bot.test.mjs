// Bots: they finish matches, do not get stuck, get better with each level, stay honest (no sight through walls, human
// reaction) and are cheap and deterministic.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { createBot } from '../src/bot/bot.js'; import { graphOf, findPath } from '../src/bot/nav.js';
import { LEVELS } from '../src/bot/levels.js';
import { throwGrenade } from '../src/sim/grenades.js';
import { BTN } from '../src/shared.js';

function match(levelA, levelB, { seed = 1, profile = 'casual', map = MAPS[DEFAULT_MAP], maxSeconds = 1500 } = {}) {
  const sim = createSim({ map, seed, profile }), a = sim.addPlayer({ team: 0, bot: true }), b = sim.addPlayer({ team: 1, bot: true });
  const bots = [createBot(sim, a.id, levelA), createBot(sim, b.id, levelB)], ids = [a.id, b.id];
  const r = { winner: -1, rounds: 0, shots: [0, 0], hits: [0, 0], walking: 0, stuck: 0, worstStuck: 0, ms: 0, calls: 0, sim };
  const run = [0, 0], from = [null, null], anchor = [null, null];
  for (let i = 0; i < 64 * maxSeconds && r.winner < 0; i++) {
    const t0 = process.hrtime.bigint(), cmds = [bots[0].think(), bots[1].think()];
    r.ms += Number(process.hrtime.bigint() - t0) / 1e6; r.calls += 2;
    for (const c of cmds) assert.ok(Number.isFinite(c.yaw) && Number.isFinite(c.pitch) && Number.isInteger(c.buttons) && c.fireFrac >= -1 && c.fireFrac < 1);
    sim.step({ [a.id]: cmds[0], [b.id]: cmds[1] });
    for (const e of sim.events) {
      const k = ids.indexOf(e.t === 'hurt' ? e.by : e.id);
      if (e.t === 'shot') r.shots[k]++; else if (e.t === 'hurt' && k >= 0 && e.id !== e.by) r.hits[k]++; else if (e.t === 'roundend') r.rounds++;
      else if (e.t === 'matchend') r.winner = ids.indexOf([...sim.players.values()].find((p) => p.team === e.winner).id);
    }
    // stuck: holding a movement key for over a second without getting anywhere
    for (let k = 0; k < 2; k++) {
      const p = sim.players.get(ids[k]);
      assert.ok(p.pos.every(Number.isFinite) && p.vel.every(Number.isFinite) && Number.isFinite(p.yaw));
      // the rule of tools/soak.mjs: pushing for 5 s without getting 24 units away (shaking on the spot counts)
      if (sim.rules.state.phase !== 'live' || !p.alive || !(cmds[k].buttons & 15)) anchor[k] = null;
      else if (!anchor[k] || Math.hypot(p.pos[0] - anchor[k].pos[0], p.pos[2] - anchor[k].pos[2]) > 24) anchor[k] = { pos: p.pos.slice(), i };
      else assert.ok(i - anchor[k].i < 64 * 5, `L${[levelA, levelB][k]} stuck at ${p.pos.map(Math.round)} seed ${seed} tick ${sim.tick}`);
      if (!p.alive || sim.rules.state.phase !== 'live' || bots[k].state.mode === 'fight' || !(cmds[k].buttons & 15)) { run[k] = 0; continue; }
      r.walking++;
      if (!run[k]) from[k] = p.pos.slice();
      if (Math.hypot(p.pos[0] - from[k][0], p.pos[1] - from[k][1], p.pos[2] - from[k][2]) > 32) { run[k] = 0; continue; }
      if (++run[k] > 64) r.stuck++;
      r.worstStuck = Math.max(r.worstStuck, run[k] / 64);
    }
  }
  return r;
}

test('every pairing of levels finishes a match without getting stuck, cheaply', () => {
  let ms = 0, calls = 0, walking = 0, stuck = 0;
  for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) {
    const r = match(a, b, { seed: 100 + a * 4 + b, profile: (a + b) % 2 ? 'competitive' : 'casual' });
    assert.ok(r.winner >= 0, `L${a} v L${b} did not finish (${r.rounds} rounds)`);
    assert.ok(r.worstStuck < 8, `L${a} v L${b} stuck for ${r.worstStuck.toFixed(1)} s`);
    ms += r.ms; calls += r.calls; walking += r.walking; stuck += r.stuck;
  }
  assert.ok(stuck / walking < 0.02, `stuck ${(100 * stuck / walking).toFixed(2)} % of the walking time`);
  assert.ok(ms / calls < 0.15, `think() takes ${(ms / calls).toFixed(3)} ms on average`);
});

test('higher levels win more often, and hit rates are believable', () => {
  const rate = [];
  for (const [low, high] of [[0, 1], [1, 2], [2, 3]]) {
    let won = 0, rounds = 0, shots = [0, 0], hits = [0, 0];
    for (let seed = 1; seed <= 4; seed++) {
      const r = match(low, high, { seed: seed * 7 });
      const s = r.sim.rules.state, score = [0, 1].map((k) => s.score[[...r.sim.players.values()][k].team]);
      won += score[1]; rounds += score[0] + score[1];
      for (let k = 0; k < 2; k++) { shots[k] += r.shots[k]; hits[k] += r.hits[k]; }
    }
    assert.ok(won / rounds > 0.6, `L${high} took only ${won} of ${rounds} rounds from L${low}`);
    rate[low] = hits[0] / shots[0]; rate[high] = hits[1] / shots[1];
  }
  assert.ok(rate[0] > 0.04 && rate[0] < 0.4, `L0 hits ${rate[0]}`);
  for (let k = 1; k < 4; k++) assert.ok(rate[k] > rate[0] && rate[k] < 0.85, `L${k} hits ${rate[k]}`);
});

test('the same seed gives the same match', () => {
  const run = () => { const r = match(2, 3, { seed: 9, maxSeconds: 90 }); return JSON.stringify(r.sim.snapshot()); };
  assert.equal(run(), run());
});

// an empty hall, optionally with a wall across the middle
const box = (min, max) => ({ type: 'box', min, max, mat: 'concrete' });
const hall = (wall) => ({
  id: 'hall', brushes: [box([-1500, -32, -1500], [1500, 0, 1500]), ...(wall ? [box([-1500, 0, -10], [1500, 300, 10])] : [])], props: [], cover: [],
  spawns: [[{ pos: [0, 0, 350], yaw: 0 }], [{ pos: [0, 0, -350], yaw: Math.PI }]], nav: { nodes: [[0, 0, 350], [400, 0, 350]], links: [[0, 1, 'walk']] }, bounds: { min: [-1500, -32, -1500], max: [1500, 400, 1500] },
});
function facing(level, wall, seed) {
  const sim = createSim({ map: hall(wall), seed }), a = sim.addPlayer({ team: 0, bot: true }), b = sim.addPlayer({ team: 1 });
  while (sim.rules.state.phase !== 'live') sim.step({});
  const bot = createBot(sim, a.id, level), t0 = sim.time; let first = Infinity, saw = false;
  for (let i = 0; i < 64 * 5 && b.alive; i++) {
    const c = bot.think(); if (c.buttons & BTN.FIRE) first = Math.min(first, sim.time - t0);
    saw ||= bot.state.sees || bot.state.mode === 'fight'; sim.step({ [a.id]: c });
  }
  return { first, saw };
}

test('no sight through walls', () => {
  for (let level = 0; level < 4; level++) { const r = facing(level, true, 3); assert.equal(r.saw, false); assert.equal(r.first, Infinity); }
});

test('no sight through smoke', () => {
  const sim = createSim({ map: hall(false), seed: 4 }), a = sim.addPlayer({ team: 0, bot: true }), b = sim.addPlayer({ team: 1 });
  while (sim.rules.state.phase !== 'live') sim.step({});
  throwGrenade(sim, b, { kind: 'smoke', strength: 0, from: [0, 40, 0], yaw: 0, pitch: -1.4 });
  for (let i = 0; i < 64 * 4; i++) sim.step({});
  assert.ok(sim.grenades.some((g) => g.state === 'smoke'), 'the smoke opened');
  const bot = createBot(sim, a.id, 3);
  for (let i = 0; i < 64 * 3; i++) { const c = bot.think(); assert.equal(c.buttons & BTN.FIRE, 0); assert.equal(bot.state.sees, false); sim.step({ [a.id]: { ...c, buttons: 0 } }); }
});

test('nobody reacts faster than a person (180 ms), and levels react in order', () => {
  const mean = [0, 1, 2, 3].map((level) => {
    let sum = 0;
    for (let seed = 1; seed <= 8; seed++) { const r = facing(level, false, seed); assert.ok(r.first >= 0.18, `L${level} fired after ${r.first}`); assert.ok(r.first < (level ? 3.5 : 4.5), `L${level} never fired`); sum += r.first; }
    return sum / 8;
  });
  assert.ok(LEVELS.every((l) => l.reaction >= 0.18));
  assert.ok(mean[0] > mean[1] && mean[1] > mean[3] && mean[0] > mean[2], mean.join(' '));
});

test('walks to every place of the map, jumps and drops included', () => {
  const map = MAPS[DEFAULT_MAP], sim = createSim({ map, seed: 2 }), p = sim.addPlayer({ team: 0, bot: true }), bot = createBot(sim, p.id, 2);
  sim.step({ [p.id]: bot.think() });
  const g = graphOf(map), goals = new Set();
  map.nav.links.forEach(([a, b, type]) => { if (type !== 'walk') { goals.add(a); goals.add(b); } });
  for (let i = 0; i < g.nodes.length; i += 4) goals.add(i);
  const failed = [];
  for (const k of goals) {
    const to = map.nav.nodes[k]; bot.think(); bot.moveTo(to);
    for (let i = 0; i < 64 * 30; i++) { sim.step({ [p.id]: bot.think() }); if (!bot.state.order) break; }
    if (Math.hypot(p.pos[0] - to[0], p.pos[2] - to[2]) > 60 || Math.abs(p.pos[1] - to[1]) > 60) failed.push(k);
  }
  assert.ok(failed.length <= goals.size * 0.03, `did not reach nodes ${failed.join(', ')} of ${goals.size}`);
});

test('a link that leads into a wall is given up within seconds and another way is taken', () => {
  const map = {
    id: 'blocked', brushes: [box([-900, -32, -900], [900, 0, 900]), box([-200, 0, -10], [200, 200, 10])], props: [], cover: [], bounds: { min: [-900, -32, -900], max: [900, 400, 900] },
    spawns: [[{ pos: [0, 0, 300], yaw: 0 }], [{ pos: [0, 0, -300], yaw: Math.PI }]], nav: { nodes: [[0, 0, 300], [0, 0, -300], [400, 0, 0]], links: [[0, 1, 'walk'], [0, 2, 'walk'], [2, 1, 'walk']] },
  };
  for (let level = 0; level < 4; level++) {
    const sim = createSim({ map, seed: 5 + level }), p = sim.addPlayer({ team: 0, bot: true }), bot = createBot(sim, p.id, level);
    sim.step({ [p.id]: bot.think() }); bot.think(); bot.moveTo([0, 0, -300]);
    let i = 0; for (; i < 64 * 15 && bot.state.order; i++) sim.step({ [p.id]: bot.think() });
    assert.ok(Math.hypot(p.pos[0], p.pos[2] + 300) < 60, `L${level} is at ${p.pos.map(Math.round)} after ${(i / 64).toFixed(0)} s`);
  }
});

test('path finding takes drops one way only', () => {
  const map = { nav: { nodes: [[0, 100, 0], [100, 0, 0]], links: [[0, 1, 'drop']] } }, g = graphOf(map);
  assert.equal(findPath(g, 0, 1).length, 1); assert.equal(findPath(g, 1, 0).length, 0);
});
