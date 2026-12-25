// The frame of a running match with stand-ins for everything that draws or sounds: camera, spectating, marks, leaving half-way.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createMatch } from '../src/match/match.js'; import { aimPoint, createSpectate, eyeOf, matesOf } from '../src/match/spectate.js';
import { createSim } from '../src/sim/sim.js'; import { createCrew } from '../src/bot/crew.js'; import { BTN, TICK } from '../src/shared.js';
import { ZONED } from './zone.kit.mjs';

/** A duo match of one person and three bots, with just enough of a session around it. */
function duo() {
  const sim = createSim({ map: ZONED, mode: 'duo', seed: 5 }), me = sim.addPlayer({ team: 0, name: 'me' }), crew = createCrew(sim, { level: 1 }); crew.fill();
  const S = {
    sim, meId: me.id, alpha: 0, ping: 0, marks: [], closed: 0, get predicted() { return sim.players.get(me.id); }, eye: () => eyeOf(S.predicted), mark: (p) => S.marks.push(p), close() { S.closed++; },
    remotes: () => new Map([...sim.players].filter(([id]) => id !== me.id).map(([id, p]) => [id, { ...p }])),
    advance(dt, sample) { const out = []; for (let i = Math.round(dt / TICK); i > 0; i--) { const cmds = crew.cmds({}); cmds[me.id] = sample(sim.tick); out.push(...sim.step(cmds)); } return out; },
  };
  return { sim, me, S };
}
function parts(over = {}) {
  const log = [], cam = { p: [0, 0, 0], r: [0, 0, 0] }, seen = { frames: 0, vm: null, chars: new Map(), matchend: null, disposed: 0 };
  const quiet = () => ({ update() {}, onEvent() {} });
  const P = {
    renderer: { camera: { position: { set: (...a) => { cam.p = a; } }, rotation: { set: (...a) => { cam.r = a; } }, updateMatrixWorld() {} }, setFov() {}, render(dt, ctx, vm) { seen.frames++; seen.vm = vm; } },
    input: { yaw: 0, pitch: 0, scale: 1, buttons: 0, sample(tick) { return { seq: 0, buttons: P.input.buttons, yaw: P.input.yaw, pitch: P.input.pitch, slot: 0, fireFrac: -1, viewTick: tick }; } },
    settings: { get() {} }, viewmodel: { ...quiet(), inspect() { log.push('inspect'); } }, hud: quiet(), audio: quiet(), buyMenu: quiet(), menu: quiet(), view: { ...quiet(), dispose() { seen.disposed++; } }, fx: { ...quiet(), dispose() { seen.disposed++; } },
    progress: { onMatchEnd(ctx) { seen.matchend = ctx; } }, camera: { onEvent() {}, update: () => ({ pitch: 0.01, yaw: 0.02, roll: 0, dy: 0, fov: 90, sensScale: 1 }) },
    character(team) { const c = { group: { visible: true }, onEvent() {}, update(dt, p) { c.group.visible = true; c.id = p.id; }, dispose() { seen.disposed++; seen.chars.delete(c.id); } }; seen.chars.set(seen.chars.size, c); return c; }, ...over,
  };
  return { P, log, cam, seen };
}
const run = (M, secs) => { for (let i = 0; i < secs * 64; i++) M.frame(TICK, i, 64); };

test('alive: the camera is your own eye, every other player gets a body, the weapon is drawn', () => {
  const { S, sim } = duo(), k = parts(), M = createMatch(S, k.P); run(M, 0.5);
  assert.equal(M.ctx.spectating, 0); assert.equal(k.seen.chars.size, sim.players.size - 1); assert.equal(k.seen.vm, true);
  assert.deepEqual(k.cam.p.map(Math.round), eyeOf(S.predicted).map(Math.round)); assert.ok(Math.abs(k.cam.r[0] - 0.01) < 1e-9, 'recoil moves the view');
});

test('dead: first your own body, then the living mate, and their body is not in the way', () => {
  const { S, sim, me } = duo(), k = parts(), M = createMatch(S, k.P); run(M, 0.1);
  const mate = [...sim.players.values()].find((p) => p.team === 0 && p.id !== me.id); me.alive = false; me.hp = 0;
  run(M, 0.5); assert.equal(M.ctx.spectating, 0); assert.equal(M.ctx.view.thirdPerson, true); assert.equal(k.seen.vm, false);
  run(M, 1.5); assert.equal(M.ctx.spectating, mate.id); assert.equal(M.ctx.view.thirdPerson, false); assert.deepEqual(k.cam.p, eyeOf(mate)); assert.equal([...k.seen.chars.values()].find((c) => c.id === mate.id).group.visible, false);
  mate.alive = false; run(M, 0.1); assert.equal(M.ctx.spectating, 0, 'never an opponent');
});

test('watching a mate at the end still counts as having played', () => {
  const { S } = duo(), k = parts(), M = createMatch(S, k.P), advance = S.advance; run(M, 0.1); S.predicted.alive = false; run(M, 2); assert.ok(M.ctx.spectating);
  S.advance = (dt, s) => [...advance(dt, s), { t: 'matchend', winner: 0, score: [9, 1] }]; run(M, 1 / 64); assert.equal(k.seen.matchend.spectating, 0); assert.equal(k.seen.matchend.invalid, false);
  Object.defineProperty(S, 'fair', { value: { level: 2, notes: [] } }); run(M, 1 / 64); assert.equal(k.seen.matchend.invalid, true, 'a match with broken rules');
});

test('a new round turns the view the way the spawn points', () => {
  const { S } = duo(), k = parts(), M = createMatch(S, k.P); k.P.input.yaw = 2; k.P.input.pitch = 1; const advance = S.advance; run(M, 0.1);
  k.P.input.yaw = 2; S.advance = (dt, s) => [...advance(dt, s), { t: 'phase', phase: 'freeze', round: 2 }]; S.predicted.yaw = -1; M.frame(0, 0, 60); assert.equal(k.P.input.yaw, S.predicted.yaw); assert.equal(k.P.input.pitch, 0);
});

test('inspect fires once per press', () => {
  const { S } = duo(), k = parts(), M = createMatch(S, k.P); k.P.input.buttons = BTN.INSPECT; run(M, 0.3); k.P.input.buttons = 0; run(M, 0.1); k.P.input.buttons = BTN.INSPECT; run(M, 0.1); assert.deepEqual(k.log, ['inspect', 'inspect']);
});

test('leaving in the middle of a frame stops it there, and closing twice is harmless', () => {
  const { S } = duo(); let M = null; const k = parts({ menu: { update() { M.close(); } } }); M = createMatch(S, k.P); run(M, 1 / 64);
  assert.equal(k.seen.frames, 0); M.close(); assert.equal(S.closed, 1); assert.equal(k.seen.disposed, 2 + S.sim.players.size - 1);
});

test('a mark lands on what the crosshair points at; none from the dead', () => {
  const { S } = duo(), k = parts(), M = createMatch(S, k.P); run(M, 0.1); k.P.input.pitch = -0.6; M.mark(); assert.equal(S.marks.length, 1);
  const w = S.sim.world, eye = S.eye(), hit = w.ray(eye, [0, -1, 0], 500); assert.ok(hit); assert.deepEqual(aimPoint(w, eye, 0, -Math.PI / 2).map(Math.round), hit.pos.map((v, i) => Math.round(v + hit.n[i] * 2)));
  S.predicted.alive = false; M.mark(); assert.equal(S.marks.length, 1);
});

test('spectating goes round the living mates only', () => {
  const p = (id, team, seat, alive = true) => ({ id, team, seat, alive }), me = p(1, 0, 0, false), all = [me, p(2, 0, 1), p(3, 1, 0), p(4, 0, 2), p(5, 0, 3, false)], s = createSpectate();
  assert.deepEqual(matesOf(me, all).map((q) => q.id), [2, 4]); s.next(me, all); assert.equal(s.update(1, me, all), null); assert.equal(s.update(1, me, all).id, 2); s.next(me, all); assert.equal(s.update(0, me, all).id, 4); s.next(me, all); assert.equal(s.update(0, me, all).id, 2);
  me.alive = true; assert.equal(s.update(1, me, all), null);
});
