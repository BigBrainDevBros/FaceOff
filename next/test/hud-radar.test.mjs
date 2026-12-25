import test from 'node:test'; import assert from 'node:assert/strict';
import { rasterMap, spanAt, createIntel, RADAR } from '../src/hud/radar.js';
import { MAPS, DEFAULT_MAP } from '../src/maps/index.js'; import { createWorld } from '../src/sim/world.js';
const box = (x0, y0, z0, x1, y1, z1, o) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat: 'concrete', ...o });
const room = { bounds: { min: [-300, 0, -300], max: [300, 300, 300] }, spawns: [[{ pos: [0, 0, 200], yaw: 0 }], []], nav: { nodes: [] }, brushes: [box(-300, -16, -300, 300, 0, 300), box(-100, 0, -40, 100, 200, 0), box(150, 0, 100, 200, 48, 150), box(-300, 200, 0, 300, 216, 300), box(-250, 0, 100, -200, 200, 150, { clip: true })] };
const at = (R, x, z) => R.y[Math.floor((z - R.z0) / R.cell) * R.w + Math.floor((x - R.x0) / R.cell)];
const foe = (pos, o) => ({ id: 2, team: 1, alive: true, duck: 0, pos, ...o });
const make = (o) => { const me = { id: 1, team: 0, alive: true, pos: [0, 0, 200], blind: 0 }, sim = { world: createWorld(room), map: room, grenades: [], players: new Map([[1, me], [2, { id: 2, team: 1 }]]) }; return { sim, me, meId: 1, now: 1, remotes: new Map(), view: { pos: [0, 64, 200], yaw: 0, pitch: 0, fov: 90 }, ...o }; };

test('map picture: floors, crates, walls; roofs and clip brushes are ignored', () => {
  const R = rasterMap(room); assert.equal(at(R, 0, 200), 0); assert.equal(at(R, 175, 125), 48); assert.ok(Number.isNaN(at(R, 0, -20))); assert.equal(at(R, -225, 125), 0);
  assert.deepEqual(spanAt({ type: 'ramp', min: [0, 0, 0], max: [100, 50, 10], dir: '+x' }, 25, 5), [0, 12.5]); assert.equal(spanAt({ type: 'ramp', min: [0, 0, 0], max: [100, 50, 10], dir: '-x' }, 25, 5)[1], 37.5);
});
test('the real map: every navigation node lies on open ground', () => { const m = MAPS[DEFAULT_MAP], R = rasterMap(m); let bad = 0; for (const n of m.nav.nodes) if (Number.isNaN(at(R, n[0], n[2]))) bad++; assert.ok(bad <= m.nav.nodes.length * 0.03, `${bad} nodes in walls`); let open = 0; for (const v of R.y) if (v === v) open++; assert.ok(open > R.y.length * 0.25 && open < R.y.length * 0.95, `${open / R.y.length}`); });
const spot = (pos, o) => ({ t: 'spot', id: 2, by: 1, team: 0, pos, ...o });
test('knowledge: enemies only where the team reported them, gone soon after', () => {
  const I = createIntel(), c = make(), run = (n) => { for (let i = 0; i < n; i++) { c.now += 0.02; I.update(0.02, c.now); } };
  c.remotes.set(2, foe([140, 0, 60])); run(20); assert.equal(I.seen.size + I.heard.size, 0, 'no report, no trace');
  I.onEvent(spot([140, 0, 60]), c); run(10); assert.equal(I.seen.size, 1); c.remotes.set(2, foe([-90, 0, -150])); run(10); assert.ok(Math.abs(I.seen.get(2).x - 140) < 1e-6, 'moved without a report');
  I.onEvent(spot([180, 0, 60]), c); run(5); const x = I.seen.get(2).x; assert.ok(x > 140 && x < 180, 'glides'); run(Math.ceil(RADAR.seen / 0.02)); assert.equal(I.seen.size, 0);
  I.onEvent(spot([1, 0, 1], { team: 1 }), c); assert.equal(I.seen.size, 0, 'a report of the other team'); I.onEvent(spot([1, 0, 1]), c); I.onEvent({ t: 'death', id: 2, by: 1 }, c); assert.equal(I.seen.size, 0);
});
test('shots: loud ones within hearing leave a mark, silenced, far, own and dead ones do not', () => {
  const I = createIntel(), c = make(), shot = (o) => { I.reset(); I.onEvent({ t: 'shot', id: 2, from: [0, 64, -150], silenced: false, ...o }, c); return I.heard.size; };
  assert.equal(shot(), 1); assert.equal(shot({ silenced: true }), 0); assert.equal(shot({ from: [9000, 0, 0] }), 0); assert.equal(shot({ id: 1 }), 0); c.me.alive = false; assert.equal(shot(), 0); c.me.alive = true;
  shot(); I.onEvent({ t: 'step', id: 2, pos: [1, 0, 1], loud: true }, c); assert.equal(I.heard.get(2).z, -150); I.onEvent(spot([5, 0, 5]), c); assert.equal(I.heard.size, 0, 'seeing beats hearing'); I.onEvent({ t: 'phase', phase: 'freeze' }, c); assert.equal(I.seen.size, 0);
});
