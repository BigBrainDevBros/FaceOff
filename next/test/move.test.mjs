// Movement: public numbers, feel, and random walks that try to break it. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict'; import { performance } from 'node:perf_hooks';
import { createWorld } from '../src/sim/world.js'; import { MOVE, initMove, moveStep } from '../src/sim/movement.js'; import { createRng } from '../src/sim/rng.js';
import { BTN, HULL, TICK, hullHeight } from '../src/shared.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js'; import { createSim } from '../src/sim/sim.js';
import { randomMap } from './world.kit.mjs';

const { FWD, BACK, LEFT, RIGHT, JUMP, DUCK, WALK } = BTN, F = 4000;
const box = (x0, y0, z0, x1, y1, z1, o) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat: 'concrete', ...o }), floor = box(-F, -32, -F, F, 0, F), flat = createWorld({ brushes: [floor] });
const player = (pos = [0, 0, 0], yaw = 0) => { const p = { id: 1, pos: pos.slice(), vel: [0, 0, 0], yaw, pitch: 0, duck: 0, onGround: true }; initMove(p); return p; };
const run = (p, buttons, n, o = {}) => { for (let i = 0; i < n; i++) moveStep(o.w || flat, p, { buttons }, o.speed || 215, TICK, o.ev, o.others); return p; };
const speed = (p) => Math.hypot(p.vel[0], p.vel[2]), near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} is not ${b} +- ${e}`);

test('top speeds: run, walk 52 %, crouch 34 %', () => {
  for (const s of [250, 215, 200, 100]) { near(speed(run(player(), FWD, 128, { speed: s })), s, 0.1); near(speed(run(player(), FWD | RIGHT, 128, { speed: s })), s, 0.1, 'diagonal'); near(speed(run(player(), FWD | WALK, 128, { speed: s })), s * 0.52, 0.1); near(speed(run(player(), FWD | DUCK, 128, { speed: s })), s * 0.34, 0.1); }
  let n = 0; const p = player(); while (speed(p) < 214) { run(p, FWD, 1); n++; } assert.ok(n * TICK > 0.4 && n * TICK < 0.65, `${n * TICK} s to full speed`);
});

test('counter-strafing makes the gun accurate in about 80 ms, letting go takes about 200 ms', (t) => {
  for (const s of [215, 225, 240]) {
    const a = run(player(), RIGHT, 128, { speed: s }), b = run(player(), RIGHT, 128, { speed: s }); let i = 0, j = 0;
    while (speed(a) > 0.34 * s) { run(a, LEFT, 1, { speed: s }); i++; } while (speed(b) > 0.34 * s) { run(b, 0, 1, { speed: s }); j++; }
    t.diagnostic(`${s} u/s: counter-strafe ${(i * TICK * 1000).toFixed(0)} ms, release ${(j * TICK * 1000).toFixed(0)} ms`); assert.ok(i >= 4 && i <= 6 && j >= 11 && j <= 15);
  }
});

test('jump: height, duration, crouch jump, hop penalty', () => {
  const ev = [], p = run(player(), JUMP, 1, { ev }); let top = 0, n = 1; while (!p.onGround) { run(p, JUMP, 1, { ev }); top = Math.max(top, p.pos[1]); n++; }
  assert.ok(top > 54 && top < 58, `jump height ${top}`); near(n * TICK, 0.75, 0.04, 'air time'); assert.deepEqual(ev.map((e) => e.t), ['jump', 'land']); near(ev[1].speed, 302, 12);
  run(p, JUMP, 5, { ev }); assert.ok(p.onGround, 'holding the key does not jump again');
  const q = run(player(), JUMP, 1); let feet = 0; while (!q.onGround) { run(q, DUCK, 1); feet = Math.max(feet, q.pos[1]); } assert.ok(feet > 63 && feet < 67, `crouch jump ${feet}`);
  const r = run(player(), FWD, 100, { speed: 250 }); for (let k = 0; k < 6; k++) { run(r, FWD | JUMP, 1, { speed: 250 }); while (!r.onGround) run(r, FWD, 1, { speed: 250 }); assert.ok(speed(r) <= 276, `hop speed ${speed(r)}`); }
  const h = run(player(), JUMP, 1); let first = 0, second = 0; while (!h.onGround) { run(h, 0, 1); first = Math.max(first, h.pos[1]); } run(h, JUMP, 1); while (!h.onGround) { run(h, 0, 1); second = Math.max(second, h.pos[1]); } assert.ok(second < first * 0.85, `${second} after ${first}`);
});

test('boxes: 56 by jumping, 64 only with a crouch jump, steps up to 18 on foot', () => {
  const on = (h, duck) => { const w = createWorld({ brushes: [floor, box(-60, 0, -200, 60, h, -100)] }), p = run(player([0, 0, -60]), FWD, 6, { w }); run(p, FWD | JUMP, 1, { w }); for (let i = 0; i < 70; i++) run(p, FWD | (duck ? DUCK : 0), 1, { w }); return p.pos[1] > h - 1; };
  assert.equal(on(56, false), true); assert.equal(on(64, false), false); assert.equal(on(64, true), true); assert.equal(on(70, true), false);
  const step = (h) => { const w = createWorld({ brushes: [floor, box(-60, 0, -400, 60, h, -100)] }); return run(player(), FWD, 64, { w }).pos[1]; }; near(step(18), 18, 0.1); near(step(18.5), 0, 0.1); near(step(8), 8, 0.1);
});

test('stairs and ramps: full speed, never airborne, smooth eye', () => {
  const stairs = [floor], n = 12; for (let i = 0; i < n; i++) stairs.push(box(-64, i * 16, -100 - i * 12 - 12, 64, i * 16 + 16, -100 - i * 12)); stairs.push(box(-64, 0, -1500, 64, n * 16, -100 - n * 12));
  const maps = { stairs, ramp: [floor, { type: 'ramp', min: [-64, 0, -400], max: [64, 192, -100], dir: '-z', mat: 'wood' }, box(-64, 0, -1500, 64, 192, -400)] };
  for (const [name, brushes] of Object.entries(maps)) {
    const w = createWorld({ brushes }), p = run(player([0, 0, 200]), FWD, 60, { w, speed: 250 }); let eye = p.pos[1], jolt = 0;
    const go = (ticks) => { for (let i = 0; i < ticks; i++) { run(p, FWD, 1, { w, speed: 250 }); const e = p.pos[1] + p.move.stepOffset; jolt = Math.max(jolt, Math.abs(e - eye)); eye = e; assert.ok(p.onGround, `${name}: airborne`); near(speed(p), 250, 1, name); } };
    go(170); near(p.pos[1], 192, 0.2, name); p.yaw = Math.PI; run(p, FWD, 70, { w, speed: 250 }); eye = p.pos[1] + p.move.stepOffset; go(150); near(p.pos[1], 0, 0.2, name); assert.ok(jolt < 7, `${name}: the eye moved ${jolt.toFixed(1)} in one tick`);
  }
});

test('no snagging on seams between tiles, along walls and in corners', () => {
  const tiles = []; for (let i = -10; i < 10; i++) for (let j = -10; j < 10; j++) tiles.push(box(i * 40, -32, j * 40, i * 40 + 40, 0, j * 40 + 40)); for (let j = -10; j < 10; j++) for (let k = 0; k < 4; k++) tiles.push(box(100, k * 32, j * 40, 140, k * 32 + 32, j * 40 + 40, { mat: 'brick' }));
  const w = createWorld({ brushes: tiles }), p = run(player([60, 0, 350]), FWD | RIGHT, 40, { w, speed: 250 }); let least = 1e9; for (let i = 0; i < 100; i++) { run(p, FWD | RIGHT, 1, { w, speed: 250 }); least = Math.min(least, speed(p)); } assert.ok(least > 240 * Math.SQRT1_2, `slowed to ${least} along the wall`); near(p.pos[0], 84, 0.05);
  run(p, 0, 40, { w }); run(p, JUMP, 1, { w }); let t = 1; while (!p.onGround) { run(p, RIGHT, 1, { w }); t++; } near(t * TICK, 0.75, 0.04, 'falling along the seams of a wall');
  const c = createWorld({ brushes: [floor, box(50, 0, -400, 90, 200, 400), box(-400, 0, -90, 400, 200, -50)] }), q = run(player(), FWD | RIGHT, 80, { w: c }); assert.ok(speed(q) < 1); run(q, BACK, 20, { w: c }); assert.ok(q.vel[2] > 100, 'free to leave the corner');
});

test('crouching: no standing up under a low ceiling, tapping gets slower', () => {
  const w = createWorld({ brushes: [floor, box(-100, 60, -300, 100, 100, -100)] }), p = run(player(), DUCK, 20, { w }); assert.equal(p.duck, 1); run(p, DUCK | FWD, 150, { w, speed: 250 }); assert.ok(p.pos[2] < -120 && p.pos[2] > -290); run(p, 0, 60, { w }); assert.equal(p.duck, 1); run(p, FWD, 200, { w, speed: 250 }); assert.equal(p.duck, 0);
  const time = (q) => { let n = 0; while (q.duck < 1) { run(q, DUCK, 1); n++; } return n; }, a = player(), t1 = time(a); for (let i = 0; i < 6; i++) { run(a, 0, 4); run(a, DUCK, 4); } run(a, 0, 1); while (a.duck > 0) run(a, 0, 1); assert.ok(t1 * TICK < 0.2 && time(a) > t1);
});

test('footsteps: audible when running, silent when walking or crouching; landing event', () => {
  const steps = (b, s = 250) => { const ev = []; run(player(), b, 640, { ev, speed: s }); return ev.filter((e) => e.t === 'step'); }, r = steps(FWD); assert.ok(r.length >= 28 && r.length <= 34, `${r.length} steps in 10 s`); assert.ok(r[0].loud && r[0].mat === 'concrete' && r[0].pos.length === 3);
  assert.equal(steps(FWD | WALK).length, 0); assert.equal(steps(FWD | DUCK).length, 0); assert.equal(steps(FWD, 100).length, 0, 'scoped');
});

test('players block each other but never get glued together', () => {
  const other = [{ x: 0, y: 0, z: -80, h: 72 }], p = run(player(), FWD, 60, { others: other }); near(p.pos[2], -48, 0.1); run(p, FWD | RIGHT, 40, { others: other }); assert.ok(p.pos[2] < -60, 'slides past');
  const q = run(player([5, 0, -80]), RIGHT, 30, { others: other }); assert.ok(q.pos[0] > 60, 'overlapping players can part');
});

test('hit slowdown (tagMul) and the freeze phase', () => {
  const p = run(player(), FWD, 100); p.tagMul = 0.4; run(p, FWD, 40); near(speed(p), 86, 0.5);
  const sim = createSim({ map: MAPS[DEFAULT_MAP], seed: 4 }), a = sim.addPlayer({ team: 0 }); sim.addPlayer({ team: 1 }); for (let i = 1; i < 200; i++) sim.step({ [a.id]: { seq: i, buttons: FWD | JUMP, yaw: a.yaw, pitch: 0, slot: 0, fireFrac: -1, viewTick: i } }); assert.equal(sim.rules.state.phase, 'freeze'); const s = MAPS[DEFAULT_MAP].spawns[0].map((q) => Math.hypot(q.pos[0] - a.pos[0], q.pos[2] - a.pos[2])); assert.ok(Math.min(...s) < 0.1);
});

// random input in random worlds
function wander(w, seed, ticks, start, check, speedOf = 250) {
  const r = createRng(seed), p = player(start), keys = [FWD, BACK, LEFT, RIGHT, FWD | LEFT, FWD | RIGHT, BACK | RIGHT, 0]; let b = 0, turn = 0;
  for (let i = 0; i < ticks; i++) { if (i % 12 === 0) { b = keys[Math.floor(r.next() * 8)] | (r.next() < 0.3 ? JUMP : 0) | (r.next() < 0.25 ? DUCK : 0) | (r.next() < 0.1 ? WALK : 0); turn = r.next() < 0.4 ? (r.next() - 0.5) * 0.2 : 0; } p.yaw = Math.fround(p.yaw + turn); if (i % 12 === 6) b &= ~JUMP; moveStep(w, p, { buttons: b }, speedOf, TICK, null); if (check) check(p, i); }
  return p;
}
test('random walks never end inside a brush, fall through the floor or gain speed from nothing', () => {
  for (let s = 40; s < 64; s++) {
    const map = randomMap(s, 70), wall = 480; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) map.brushes.push(box(a ? a * wall - 40 : -520, -64, b ? b * wall - 40 : -520, a ? a * wall + 40 : 520, 400, b ? b * wall + 40 : 520)); // closed room
    const w = createWorld(map), start = [0, 300, 0]; if (!w.fits(start, HULL.half, HULL.stand)) continue;
    wander(w, s, 64 * 60, start, (p, i) => { assert.ok(w.fits(p.pos, HULL.half, hullHeight(p)), `seed ${s} tick ${i}: inside a brush at ${p.pos}`); assert.ok(p.pos[1] > -0.1, `seed ${s} tick ${i}: below the floor`); assert.ok(speed(p) < 420 && Math.abs(p.vel[1]) < 900, `seed ${s} tick ${i}: speed ${p.vel}`); });
  }
  const map = MAPS[DEFAULT_MAP], w = createWorld(map), all = map.spawns.flat(); all.forEach((q, k) => wander(w, 900 + k, 64 * 60, q.pos, (p, i) => { assert.ok(w.fits(p.pos, HULL.half, hullHeight(p)), `${map.id}: inside a brush at ${p.pos} tick ${i}`); assert.ok(p.pos.every((v, j) => v > map.bounds.min[j] - 1 && v < map.bounds.max[j] + 200), `${map.id}: left the map at ${p.pos}`); }));
});
test('fast falls and shoves do not tunnel through thin floors and walls', () => {
  const w = createWorld({ brushes: [box(-500, -1, -500, 500, 0, 500), box(-500, 0, -300, 500, 300, -299)] }), p = player([0, 3000, 0]); p.onGround = false; for (let i = 0; i < 400; i++) { moveStep(w, p, { buttons: 0 }, 250, TICK); assert.ok(p.pos[1] >= -0.01); } assert.ok(p.onGround);
  p.vel = [0, 0, -3400]; p.onGround = false; for (let i = 0; i < 64; i++) moveStep(w, p, { buttons: FWD }, 250, TICK); assert.ok(p.pos[2] > -284);
});
test('the same input gives the same bits; the state survives JSON', () => {
  const w = createWorld(randomMap(5, 70)), a = wander(w, 5, 5000, [0, 300, 0]), b = wander(w, 5, 5000, [0, 300, 0], (p) => { const c = JSON.parse(JSON.stringify(p)); Object.assign(p, c); }); assert.deepEqual(b, a);
});

test('fall damage: none from normal drops, deadly from great height', () => {
  const drop = (h) => { const sim = createSim({ map: { ...MAPS[DEFAULT_MAP], brushes: [floor], bounds: { min: [-F, -40, -F], max: [F, 4000, F] } }, seed: 2 }), p = sim.addPlayer({ team: 0 }); p.pos = [0, h, 0]; p.onGround = false; p.hp = 100; let hurt = 0; for (let i = 0; i < 400 && p.alive; i++) for (const e of sim.step({})) if (e.t === 'hurt') hurt += e.dmg; return hurt; };
  assert.equal(drop(150), 0); const d = drop(320); assert.ok(d > 10 && d < 70, `${d}`); assert.ok(drop(900) >= 100);
});

test('a tick with ten players takes well under a millisecond', (t) => {
  const map = MAPS[DEFAULT_MAP], w = createWorld(map), ps = Array.from({ length: 10 }, (_, i) => ({ ...player(map.spawns[i % 2][i % map.spawns[i % 2].length].pos), id: i })), r = createRng(1), N = 4000; for (let i = 0; i < 500; i++) for (const p of ps) moveStep(w, p, { buttons: FWD | (i % 40 < 3 ? JUMP : 0) }, 250, TICK);
  const t0 = performance.now(); for (let i = 0; i < N; i++) for (const p of ps) { if (i % 64 === 0) p.yaw = r.next() * 6.28; moveStep(w, p, { buttons: FWD | (i % 40 < 3 ? JUMP : 0) }, 250, TICK, null); } const ms = (performance.now() - t0) / N;
  t.diagnostic(`movement of 10 players: ${ms.toFixed(3)} ms per tick`); assert.ok(ms < 1);
});

test('every link of the navigation graphs can really be walked, jumped or dropped', () => {
  for (const map of Object.values(MAPS)) {
    const w = createWorld(map), N = map.nav.nodes, bad = [];
    const go = (a, b, jump) => { const p = player(a), far = Math.hypot(a[0] - b[0], a[2] - b[2]); for (let i = 0; i < far / 215 * 128 + 120; i++) { p.yaw = Math.atan2(p.pos[0] - b[0], p.pos[2] - b[2]); run(p, FWD | (i >= jump && i < jump + 3 ? JUMP : 0) | (i > jump + 3 && i < jump + 40 ? DUCK : 0), 1, { w }); if (p.onGround && Math.hypot(p.pos[0] - b[0], p.pos[2] - b[2]) < 10 && Math.abs(p.pos[1] - b[1]) < 4) return true; } return false; };
    for (const [a, b, k] of map.nav.links) if (!(k === 'jump' ? [2, 5, 8, 12, 16, 20, 26].some((j) => go(N[a], N[b], j)) : go(N[a], N[b], 1e9) && (k !== 'walk' || go(N[b], N[a], 1e9)))) bad.push(`${k} ${N[a]} -> ${N[b]}`);
    assert.deepEqual(bad, [], map.id);
  }
});
