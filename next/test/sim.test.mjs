// Behaviour of the whole simulation that must hold whoever rewrites its parts.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js'; import { createBot } from '../src/bot/bot.js';
import { BTN, TICK } from '../src/shared.js';

const match = (seed, level = 1, extra = {}) => {
  const sim = createSim({ map: MAPS[DEFAULT_MAP], seed, ...extra }), a = sim.addPlayer({ team: 0, bot: true }), b = sim.addPlayer({ team: 1, bot: true }), A = createBot(sim, a.id, level), B = createBot(sim, b.id, level);
  return { sim, step: () => sim.step({ [a.id]: A.think(), [b.id]: B.think() }) };
};

test('a match between two bots runs, stays finite and decides rounds', () => {
  const { sim, step } = match(3);
  let ends = 0;
  for (let i = 0; i < 64 * 600 && ends < 2; i++) for (const e of step()) if (e.t === 'roundend') ends++;
  assert.ok(ends > 0, 'no round ended within ten minutes of game time');
  for (const p of sim.players.values()) {
    assert.ok([...p.pos, ...p.vel].every(Number.isFinite));
    assert.ok(p.hp >= 0 && p.hp <= 100 && p.money >= 0);
  }
});

test('the same seed and inputs give the same match', () => {
  const x = match(7, 2), y = match(7, 2), ex = [], ey = [];
  for (let i = 0; i < 64 * 45; i++) { ex.push(...x.step()); ey.push(...y.step()); }
  assert.deepEqual(ey, ex);
  assert.deepEqual(y.sim.snapshot(), x.sim.snapshot());
});

test('snapshot and restore give the same future', () => {
  const mk = () => { const s = createSim({ map: MAPS[DEFAULT_MAP], seed: 5 }); s.addPlayer({ team: 0 }); s.addPlayer({ team: 1 }); return s; };
  // long enough to get past any freeze time, with walking, jumping and firing
  const cmd = (i, id) => ({ seq: i, buttons: (i % 3 ? BTN.FWD : BTN.FWD | BTN.FIRE) | (i % 97 === 0 ? BTN.JUMP : 0) | (i % 500 < 100 ? BTN.LEFT : 0), yaw: i * 0.01 + id, pitch: 0, slot: 0, fireFrac: -1, viewTick: i });
  const step = (s, i) => s.step(Object.fromEntries([...s.players.keys()].map((id) => [id, cmd(i, id)])));
  const s = mk(); for (let i = 0; i < 1600; i++) step(s, i);
  const z = mk(); z.restore(s.snapshot());
  assert.deepEqual(z.snapshot(), s.snapshot());
  for (let i = 1600; i < 2000; i++) { const a = step(s, i), b = step(z, i); assert.deepEqual(b, a, `events differ at tick ${i}`); }
  assert.deepEqual(z.snapshot(), s.snapshot());
});

test('ground speed never exceeds the knife run speed by much', () => {
  const { sim, step } = match(9, 3);
  for (let i = 0; i < 64 * 60; i++) { step(); if (i % 8 === 0) for (const p of sim.players.values()) if (p.alive && p.onGround) assert.ok(Math.hypot(p.vel[0], p.vel[2]) * (1 - TICK) < 270, `speed ${Math.hypot(p.vel[0], p.vel[2])}`); }
});
