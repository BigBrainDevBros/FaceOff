// Gunplay in numbers: damage tables, spread and recoil in both profiles, timing, penetration, determinism. Owner: gunplay.
import test from 'node:test'; import assert from 'node:assert/strict';
import { createWorld } from '../src/sim/world.js'; import { BTN, TICK, dirFrom, eyeHeight } from '../src/shared.js'; import { WEAPONS, GRENADES, statsFor } from '../src/sim/weapons.js';
import { armorSplit, combatStep, crosshairOf, dealDamage, hitGroups, initCombat, shotRandom, spreadOf, traceBullet } from '../src/sim/combat.js'; import { HITBOX_DIMS, headPos, hitboxesFor, rayPlayer } from '../src/sim/hitboxes.js';

const box = (x0, y0, z0, x1, y1, z1, mat = 'concrete') => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat });
export const flat = (...more) => ({ id: 't', name: { zh: 't', en: 't' }, brushes: [box(-4000, -32, -4000, 4000, 0, 4000), ...more], props: [], spawns: [[{ pos: [0, 0, 0], yaw: 0 }], [{ pos: [0, 0, -500], yaw: Math.PI }]], bounds: { min: [-4000, -32, -4000], max: [4000, 1000, 4000] } });
/** The smallest sim that the combat code needs: no movement, no rules. */
export function arena({ profile = 'casual', map = flat(), weapon = 'ak47', dist = 500, armor = 0, helmet = false } = {}) {
  const sim = { tick: 0, time: 0, profile, map, world: createWorld(map), players: new Map(), events: [], grenades: [], nextId: 10, canFire: true, canMove: true, rules: { state: { phase: 'live' } }, deaths: [] };
  sim.kill = (v, k, info) => { v.alive = false; sim.deaths.push({ id: v.id, by: k && k.id, ...info }); sim.events.push({ t: 'death', id: v.id, by: k ? k.id : 0 }); };
  const mk = (id, team, pos, yaw) => { const p = { id, team, name: 'p' + id, bot: false, pos, vel: [0, 0, 0], yaw, pitch: 0, onGround: true, duck: 0, hp: 100, armor, helmet, alive: true, money: 0, weapons: { 1: null, 2: null, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: [] }, slot: 3, lastSlot: 3, punch: [0, 0], scope: 0, lastCmdSeq: 0, move: {}, stats: { kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, mvps: 0 } }; initCombat(p); sim.players.set(id, p); return p; };
  const a = mk(1, 0, [0, 0, 0], 0), b = mk(2, 1, [0, 0, -dist], Math.PI), S = statsFor(weapon, profile); a.weapons[S.slot] = { id: weapon, mag: S.mag, reserve: S.reserve }; a.slot = S.slot;
  let seq = 0; const all = [];
  const go = (n, cmd = {}, p = a, opts) => { for (let i = 0; i < n; i++) { sim.tick++; sim.time = sim.tick * TICK; sim.events = []; const c = { seq: ++seq, buttons: 0, yaw: p.yaw, pitch: p.pitch, slot: 0, fireFrac: -1, viewTick: sim.tick, ...(typeof cmd === 'function' ? cmd(i) : cmd) }; p.yaw = c.yaw; p.pitch = c.pitch; p.lastCmdSeq = c.seq; combatStep(sim, p, c, opts); all.push(...sim.events); } return all; };
  const aim = (at) => { const e = [a.pos[0], a.pos[1] + eyeHeight(a), a.pos[2]], d = at.map((v, i) => v - e[i]); a.yaw = Math.atan2(-d[0], -d[2]); a.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); };
  go(100); all.length = 0; // weapon drawn
  return { sim, a, b, S, go, all, aim, shots: () => all.filter((e) => e.t === 'shot'), hurts: () => all.filter((e) => e.t === 'hurt') };
}
const GUNS = Object.keys(WEAPONS).filter((k) => WEAPONS[k].slot < 3), M = 39.37;

test('tables are complete in both profiles', () => {
  assert.deepEqual(Object.keys(WEAPONS).sort(), ['ak47', 'awp', 'deagle', 'famas', 'galil', 'glock', 'knife', 'm4a1s', 'm4a4', 'mac10', 'mp9', 'nova', 'p250', 'p90', 'ssg08', 'ump45', 'usp']); assert.deepEqual(Object.keys(GRENADES), ['he', 'flash', 'smoke', 'fire']);
  for (const id of GUNS) for (const pr of ['casual', 'competitive']) {
    const S = statsFor(id, pr); for (const k of ['damage', 'armorPen', 'rangeMod', 'rpm', 'mag', 'reserve', 'speed', 'reload', 'draw', 'price', 'kill']) assert.ok(S[k] > 0, `${id}.${k}`);
    assert.ok(S.pellets || S.recoil.length >= 6); assert.ok(S.role, id); for (const k of ['stand', 'crouch', 'move', 'jump', 'fire', 'spread', 'rec']) assert.ok(S.acc[k] >= 0, `${id}.acc.${k}`);
  }
  for (const k of ['damage', 'rpm', 'price', 'mag']) for (const id of GUNS) assert.equal(statsFor(id, 'casual')[k], statsFor(id, 'competitive')[k]);
});

test('bullets to kill, 500 u away', (t) => {
  const rows = [], n = (id, group, armor, helmet) => { const S = statsFor(id, 'competitive'), q = { hp: 100, armor, helmet }; let k = 0; while (q.hp > 0 && k < 50) { const s = armorSplit(q, S.damage * Math.pow(S.rangeMod, 1) * (group === 'head' ? S.headMul : hitGroups[group]), group, S.armorPen); q.hp -= Math.floor(s[0]); q.armor -= Math.min(q.armor, Math.ceil(s[1])); k++; } return k; };
  for (const id of GUNS) { const r = [n(id, 'head', 0, false), n(id, 'head', 100, true), n(id, 'chest', 0, false), n(id, 'chest', 100, true), n(id, 'stomach', 100, true), n(id, 'leg', 100, true)]; rows.push([id, r]); t.diagnostic(`${id.padEnd(7)} head ${r[0]}  head+helmet ${r[1]}  chest ${r[2]}  chest+vest ${r[3]}  stomach+vest ${r[4]}  leg ${r[5]}`); }
  const T = Object.fromEntries(rows); assert.deepEqual(T.ak47.slice(0, 4), [1, 1, 3, 4]); assert.deepEqual(T.m4a4.slice(0, 4), [1, 2, 4, 5]); assert.deepEqual(T.awp.slice(0, 6), [1, 1, 1, 1, 1, 2]); assert.deepEqual(T.usp.slice(0, 2), [1, 2]); assert.deepEqual(T.deagle.slice(0, 2), [1, 2]); assert.equal(T.glock[1], 3);
});

test('the engine deals what the table says; events tell head, body and kill apart', () => {
  const A = arena({ dist: 500, armor: 100, helmet: true }); A.aim(headPos(A.b)); A.go(1, { buttons: BTN.FIRE, yaw: A.a.yaw, pitch: A.a.pitch });
  const h = A.hurts()[0]; assert.equal(h.group, 'head'); assert.equal(h.kill, true); assert.equal(h.hp, 0); assert.equal(A.sim.deaths[0].head, true); assert.equal(A.shots()[0].impacts[0].player, 2); assert.equal(A.a.stats.damage, 100);
  const B = arena({ dist: 500 }); B.aim([0, 47, -500]); B.go(1, { buttons: BTN.FIRE, yaw: B.a.yaw, pitch: B.a.pitch }); const e = B.hurts()[0]; assert.equal(e.group, 'chest'); assert.equal(e.dmg, 35); assert.equal(e.kill, false); assert.ok(B.b.tagMul < 1); B.go(60, {}, B.b); assert.equal(B.b.tagMul, 1);
});

test('hit capsules sit where the character modeller was told', () => {
  for (const [duck, y, f] of [[0, 64, 5], [1, 47, 8]]) { const h = headPos({ pos: [0, 0, 0], yaw: 0, pitch: 0, duck }); assert.ok(Math.abs(h[1] - y) < 0.6 && Math.abs(-h[2] - f) < 0.6, h.join()); }
  for (const duck of [0, 0.5, 1]) for (const pitch of [-1.4, 0, 1.4]) { const L = hitboxesFor({ pos: [0, 0, 0], yaw: 0.7, pitch, duck }); assert.equal(L.length, HITBOX_DIMS.capsules.length); let top = 0; for (const c of L) { assert.ok([...c.a, ...c.b].every(Number.isFinite)); top = Math.max(top, c.a[1] + c.r, c.b[1] + c.r); assert.ok(Math.min(c.a[1], c.b[1]) - c.r > -1.5); } if (!pitch) assert.ok(top <= 72 - 18 * duck + 0.6 && top > 72 - 18 * duck - 4, `top ${top}`); }
  const hit = (y, x = 0) => { const k = rayPlayer([x, y, 0], [0, 0, -1], 900, { pos: [0, 0, -500], yaw: Math.PI, pitch: 0, duck: 0 }); return k && k.group; };
  assert.deepEqual([64, 53, 36, 10, 80].map((y) => hit(y, y === 10 ? 5.3 : 0)), ['head', 'chest', 'stomach', 'leg', null]);
});

// all bullets of a full spray without mouse movement, as metres on a wall `m` away
function spray(id, profile, m, rounds = 40) {
  const pts = []; for (let r = 0; r < rounds; r++) { const A = arena({ weapon: id, profile }); A.sim.players.delete(2); A.a.id = 1 + r; A.go(Math.ceil(A.S.mag * A.S.cycle / TICK) + 2, { buttons: BTN.FIRE }); for (const [i, e] of A.shots().entries()) pts.push([i, -Math.atan2(e.dir[0], -e.dir[2]) * m, Math.asin(e.dir[1]) * m]); }
  return pts;
}
const mean = (L) => L.reduce((a, b) => a + b, 0) / L.length;
test('casual sprays are tighter: random part at most half, recoil about 70 % of the same shape', (t) => {
  for (const id of ['ak47', 'm4a4', 'm4a1s', 'mp9']) {
    const out = {}; for (const pr of ['competitive', 'casual']) {
      const L = spray(id, pr, 1), n = statsFor(id, pr).mag, mid = [], rnd = []; for (let i = 0; i < n; i++) { const g = L.filter((q) => q[0] === i), c = [mean(g.map((q) => q[1])), mean(g.map((q) => q[2]))]; mid.push(c); rnd.push(Math.sqrt(mean(g.map((q) => (q[1] - c[0]) ** 2 + (q[2] - c[1]) ** 2)))); }
      out[pr] = { rnd: mean(rnd), climb: Math.max(...mid.map((c) => c[1])), side: Math.max(...mid.map((c) => c[0])) - Math.min(...mid.map((c) => c[0])), first: rnd[0], mid };
    }
    const c = out.competitive, k = out.casual; for (const m of [10, 20, 30]) t.diagnostic(`${id.padEnd(6)} ${m} m  random radius comp ${(c.rnd * m * 100).toFixed(1)} cm, casual ${(k.rnd * m * 100).toFixed(1)} cm | first bullet comp ${(c.first * m * 100).toFixed(1)}, casual ${(k.first * m * 100).toFixed(1)} | climb comp ${(c.climb * m).toFixed(2)} m, casual ${(k.climb * m).toFixed(2)} m | width comp ${(c.side * m).toFixed(2)}, casual ${(k.side * m).toFixed(2)}`);
    assert.ok(k.rnd <= c.rnd * 0.5, `${id} random ${k.rnd / c.rnd}`); assert.ok(k.first < 1e-9, 'first bullet exact'); assert.ok(Math.abs(k.climb / c.climb - 0.6) < 0.08, `${id} climb ${k.climb / c.climb}`);
    for (let i = 3; i < k.mid.length; i++) assert.ok(Math.hypot(k.mid[i][0] - 0.6 * c.mid[i][0], k.mid[i][1] - 0.6 * c.mid[i][1]) < 0.02, `${id} same shape at ${i}`);
  }
});

const deg = (r) => r * 180 / Math.PI;
test('cone by stance and speed', (t) => {
  for (const id of GUNS) for (const pr of ['competitive', 'casual']) {
    const A = arena({ weapon: id, profile: pr }), S = A.S, at = (v, o = {}) => { Object.assign(A.a, { duck: 0, onGround: true, ...o }); A.a.vel = [v * (o.scope ? S.scopedSpeed : S.speed), 0, 0]; A.a.fire.air = 1; A.a.fire.scopeT = 9; const r = deg(spreadOf(A.a, A.sim)); A.a.scope = 0; return r; };
    const r = { still: at(0), duck: at(0, { duck: 1 }), walk: at(0.52), run: at(1), air: at(1, { onGround: false }) }; t.diagnostic(`${id.padEnd(6)} ${pr.padEnd(11)} ` + Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ') + (S.scope ? `  scoped ${at(0, { scope: 1 }).toFixed(2)}` : ''));
    if (pr === 'casual' && !S.scope) { assert.equal(r.still, 0); assert.ok(r.walk < 0.25 * r.run, `${id} walk ${r.walk}`); assert.ok(r.run > 0.3 && r.run < 2.8); } assert.ok(r.air > r.run); if (S.scope) { assert.ok(r.still > 1.4); if (pr === 'casual') assert.equal(at(0, { scope: 1 }), 0); }
  }
});

test('casual: aim is the bullet - the camera shows the whole recoil', () => {
  const A = arena({ profile: 'casual' }); A.go(80, { buttons: BTN.FIRE }); assert.deepEqual(crosshairOf(A.a, A.sim).punch.map((v) => Math.abs(v)), [0, 0]); assert.ok(A.a.punch[0] > 0.05);
  for (const e of A.shots().slice(0, 1)) assert.deepEqual(e.dir.map((v) => +v.toFixed(9) + 0), dirFrom(0, 0).map((v) => +v.toFixed(9) + 0));
  A.go(64); assert.deepEqual(A.a.punch, [0, 0]); assert.equal(spreadOf(A.a, A.sim), 0); // one second later everything is back
  const C = arena({ profile: 'competitive' }); C.go(80, { buttons: BTN.FIRE }); assert.ok(crosshairOf(C.a, C.sim).punch[0] > 0.02);
});

test('taps are exact again after a third of a second in casual', () => {
  const A = arena({}); let i = 0; A.go(64 * 4, () => ({ buttons: i++ % 24 < 2 ? BTN.FIRE : 0 })); const s = A.shots(); assert.ok(s.length >= 10); for (const e of s) assert.ok(Math.hypot(e.dir[0], e.dir[1]) < 0.0012, `off by ${deg(Math.hypot(e.dir[0], e.dir[1])).toFixed(3)} deg`);
});

test('rate of fire is exact and sub-tick', () => {
  for (const id of ['ak47', 'mp9']) { const A = arena({ weapon: id }); const at = []; for (let i = 0; i < 64 * 3 && at.length < A.S.mag; i++) { const n = A.shots().length; A.go(1, { buttons: BTN.FIRE }); if (A.shots().length > n) at.push(i * TICK); } const rate = 60 * (at.length - 1) / (at[at.length - 1] - at[0]); assert.ok(Math.abs(rate - A.S.rpm) < A.S.rpm * 0.02, `${id} ${rate}`); }
  const w = (frac) => { const A = arena({}); A.go(1, { buttons: BTN.FIRE, fireFrac: frac }); return A.a.fire.wait; }; assert.ok(Math.abs(w(1) - w(0.2) - 0.8 * TICK) < 1e-9);
  const A = arena({}); A.a.pos = [0, 0, 0]; A.go(1); A.a.pos = [4, 0, 0]; A.go(1, { buttons: BTN.FIRE, fireFrac: 0.25, fireYaw: 0.3, firePitch: 0.1, yaw: 0.5 }); const e = A.shots()[0]; assert.ok(Math.abs(e.from[0] - 1) < 1e-9); assert.ok(Math.abs(Math.atan2(-e.dir[0], -e.dir[2]) - 0.3) < 1e-9);
});

test('semi-automatic guns fire once per click, an early click is remembered', () => {
  const A = arena({ weapon: 'usp' }); A.go(40, { buttons: BTN.FIRE }); assert.equal(A.shots().length, 1); A.go(1); A.go(1, { buttons: BTN.FIRE }); assert.equal(A.shots().length, 2); A.go(4); A.go(1, { buttons: BTN.FIRE }); A.go(1); assert.equal(A.shots().length, 2); A.go(6); assert.equal(A.shots().length, 3);
});

test('reload: magazine in after 78 %, switching away cancels, casual can break it off to shoot', () => {
  const A = arena({}); A.a.weapons[1].mag = 10; A.go(1, { buttons: BTN.RELOAD }); assert.ok(A.all.some((e) => e.t === 'reload' && e.dur === A.S.reload)); A.go(40); A.go(1, { slot: 3 }); A.go(200, { slot: 0 }); assert.equal(A.a.weapons[1].mag, 10); A.go(1, { slot: 1 }); A.go(80); A.go(1, { buttons: BTN.RELOAD }); A.go(Math.ceil(A.S.reload / TICK) + 1); assert.deepEqual([A.a.weapons[1].mag, A.a.weapons[1].reserve], [30, 70]);
  const n = A.shots().length; A.a.weapons[1].mag = 5; A.go(1, { buttons: BTN.RELOAD }); A.go(10); A.go(12, { buttons: BTN.FIRE }); assert.ok(A.shots().length > n); assert.ok(A.all.some((e) => e.t === 'reloadcancel'));
  const E = arena({}); E.a.weapons[1].mag = 1; E.go(200, { buttons: BTN.FIRE }); assert.ok(E.all.some((e) => e.t === 'reload')); assert.ok(E.a.weapons[1].mag > 0);
});

test('awp: scope, exact when scoped, zooms out for the bolt and back in', () => {
  const A = arena({ weapon: 'awp', dist: 1500 }), tap = (b) => { A.go(1, { buttons: b }); A.go(1); }; tap(BTN.ALT); assert.equal(A.a.scope, 1); A.go(20); A.aim([0, 47, -1500]); A.go(1, { buttons: BTN.FIRE }); assert.equal(A.a.scope, 0); assert.equal(A.b.alive, false); A.go(100); assert.equal(A.a.scope, 1); tap(BTN.ALT); assert.equal(A.a.scope, 2); tap(BTN.ALT); assert.equal(A.a.scope, 0);
});

test('knife: light, follow-up, heavy and from behind', () => {
  const dmg = (yaw, b, times = 1) => { const A = arena({ weapon: 'knife', dist: 40 }); A.b.yaw = yaw; A.a.pitch = -0.2; A.go(times === 1 ? 1 : 30, { buttons: b }); return A.hurts().map((e) => e.dmg); }; assert.deepEqual(dmg(Math.PI, BTN.FIRE, 2), [40, 25]); assert.deepEqual(dmg(Math.PI, BTN.ALT), [65]); assert.deepEqual(dmg(0, BTN.FIRE), [90]); assert.deepEqual(dmg(0, BTN.ALT), [180]);
  const A = arena({ weapon: 'knife', dist: 90 }); A.go(1, { buttons: BTN.FIRE }); assert.equal(A.all.find((e) => e.t === 'swing').hit, 'none');
});

test('penetration: thin wood yes, thick concrete no, at most three surfaces, overlapping boxes count', () => {
  const T = (S, ...b) => { const A = arena({ dist: 600, map: flat(...b) }); return traceBullet(A.sim, A.a, [0, 50, 0], [0, 0, -1], statsFor(S, 'competitive')); }, wall = (z, d, mat) => box(-50, 0, z - d, 50, 100, z, mat), open = T('ak47').hits[0].dmg;
  const wood = T('ak47', wall(-200, 4, 'wood')); assert.equal(wood.hits.length, 1); assert.equal(wood.hits[0].wall, true); assert.ok(wood.hits[0].dmg < open && wood.hits[0].dmg > open * 0.75); assert.deepEqual(wood.impacts.map((i) => i.exit), [false, true, false]); assert.ok(wood.impacts[1].n[2] < -0.9, 'exit side faces away');
  assert.equal(T('ak47', wall(-200, 48, 'concrete')).hits.length, 0); assert.equal(T('ak47', wall(-200, 16, 'concrete')).hits.length, 1); assert.equal(T('glock', wall(-200, 24, 'concrete')).hits.length, 0); assert.ok(T('awp', wall(-200, 16, 'concrete')).hits[0].dmg > T('ak47', wall(-200, 16, 'concrete')).hits[0].dmg);
  assert.equal(T('awp', ...[100, 160, 220, 280].map((z) => wall(-z, 2, 'wood'))).hits.length, 0); assert.equal(T('awp', ...[100, 160, 220].map((z) => wall(-z, 2, 'wood'))).hits.length, 1);
  assert.equal(T('ak47', wall(-200, 20, 'concrete'), wall(-210, 60, 'concrete')).hits.length, 0); assert.equal(T('ak47', wall(-200, 10, 'concrete'), wall(-210, 60, 'concrete')).hits.length, 0, 'a brush that touches the first is not skipped');
});

test('prediction fires the same bullet as the server and hurts nobody', () => {
  const run = (predict) => { const A = arena({ profile: 'competitive', armor: 100 }); A.go(64 * 4, (i) => ({ buttons: (i % 50 < 40 ? BTN.FIRE : 0) | (i === 150 ? BTN.RELOAD : 0), yaw: Math.sin(i / 9) * 0.02, pitch: -0.03, fireFrac: i % 50 ? -1 : 0.4 }), A.a, { predict }); return A; };
  const s = run(false), c = run(true); assert.ok(s.shots().length > 20); assert.deepEqual(c.shots().map((e) => [e.dir, e.seq, e.shotIndex, e.from]), s.shots().map((e) => [e.dir, e.seq, e.shotIndex, e.from])); assert.equal(c.hurts().length, 0); assert.equal(c.b.hp, 100); assert.ok(s.b.hp < 100);
  const strip = (p) => { const { stats, ...o } = JSON.parse(JSON.stringify(p)); return o; }; assert.deepEqual(strip(c.a), strip(s.a));
});

test('state survives JSON in the middle of a spray', () => {
  const A = arena({}), B = arena({}); const cmd = { buttons: BTN.FIRE }; A.go(37, cmd); B.go(37, cmd); const copy = JSON.parse(JSON.stringify(B.a)); B.sim.players.set(1, copy); A.all.length = 0; B.all.length = 0; A.go(60, cmd); B.go(60, cmd, copy); assert.deepEqual(B.all, A.all); assert.deepEqual(copy, JSON.parse(JSON.stringify(A.a)));
});

test('lag compensation wraps the hit test, assists are remembered, numbers from the hash are even', () => {
  const A = arena({ dist: 500 }); let seen = null; A.sim.rewind = (p, tick, fn) => { seen = [p.id, tick]; const x = A.b.pos; A.b.pos = [0, 0, -500]; const r = fn(); A.b.pos = x; return r; }; A.b.pos = [300, 0, -500]; A.aim([0, 47, -500]); A.go(1, { buttons: BTN.FIRE, viewTick: 77.5 }); assert.deepEqual(seen, [1, 77.5]); assert.equal(A.hurts().length, 1);
  const C = arena({}), third = { ...C.a, id: 7, stats: { ...C.a.stats } }; C.sim.players.set(7, third); dealDamage(C.sim, C.b, third, { dmg: 60, group: 'chest', weapon: 'usp', pos: [0, 0, 0], dir: [0, 0, 1] }); dealDamage(C.sim, C.b, C.a, { dmg: 60, group: 'chest', weapon: 'usp', pos: [0, 0, 0], dir: [0, 0, 1] }); assert.equal(C.sim.deaths[0].assist, 7); assert.equal(C.a.stats.damage, 40);
  const D = arena({}), hit = { dmg: 60, group: 'chest', weapon: 'usp', pos: [0, 0, 0], dir: [0, 0, 1] }; D.a.team = D.b.team; dealDamage(D.sim, D.b, D.a, hit); assert.ok(D.b.hp < 100); assert.equal(D.a.stats.damage, 0, 'damage to a team mate does not count'); assert.deepEqual(D.b.fire.dmgBy, {});
  const s = [0, 0, 0, 0]; for (let i = 0; i < 4000; i++) shotRandom(1, i, i).forEach((v, k) => (s[k] += v / 4000)); for (const v of s) assert.ok(Math.abs(v - 0.5) < 0.03, s.join());
});

test('counter-strafing: tapping the other way is faster than letting go, and quicker to be exact in casual', async (t) => {
  const { initMove, moveStep } = await import('../src/sim/movement.js');
  const ticks = (profile, stop) => { const A = arena({ profile }); initMove(A.a); let n = -1; const run = (buttons) => { moveStep(A.sim.world, A.a, { seq: 1, buttons, yaw: 0, pitch: 0 }, A.S.speed, TICK, []); A.go(1, { buttons }); };
    for (let i = 0; i < 64; i++) run(BTN.RIGHT); const calm = statsFor('ak47', profile).acc.stand * 1e-3 * 1.3 + 1e-6; assert.ok(spreadOf(A.a, A.sim) > calm * 2); for (let i = 1; i <= 64 && n < 0; i++) { run(stop && Math.abs(A.a.vel[0]) > 20 ? stop : 0); if (spreadOf(A.a, A.sim) <= calm) n = i; } return n; };
  const c = [ticks('casual', BTN.LEFT), ticks('casual', 0)], k = [ticks('competitive', BTN.LEFT), ticks('competitive', 0)]; t.diagnostic(`ms from full speed to exact: casual ${c.map((v) => Math.round(v * TICK * 1000)).join(' / ')}, competitive ${k.map((v) => Math.round(v * TICK * 1000)).join(' / ')} (counter-strafe / let go)`);
  assert.ok(c[0] > 0 && c[0] < c[1] && k[0] < k[1] && c[0] <= k[0]); assert.ok(k[0] * TICK < 0.16);
});

test('a whole match keeps its shape: 60 s of random fire with every weapon and grenade, both profiles', async () => {
  const { createSim } = await import('../src/sim/sim.js'), map = flat(box(-200, 0, -260, -120, 60, -200, 'wood'), box(120, 0, -340, 200, 60, -260, 'metal'));
  const seen = new Set(); for (const profile of ['casual', 'competitive']) {
    const sim = createSim({ map, profile, seed: 4 }), a = sim.addPlayer({ team: 0 }), b = sim.addPlayer({ team: 1 }); const r = (i) => shotRandom(3, i, 1); let hot = 0;
    for (let i = 0; i < 64 * 60; i++) {
      if (i % 200 === 0) for (const p of sim.players.values()) if (p.alive) { const id = GUNS[Math.floor(r(i + p.id)[0] * GUNS.length)], S = statsFor(id, profile); p.weapons[S.slot] = { id, mag: S.mag, reserve: S.reserve }; p.weapons[4] = [0, 1, 2, 3].map((k) => ['he', 'flash', 'smoke', 'fire'][(k + i / 200 + p.id) % 4]); p.hp = 100; }
      const cmds = {}; for (const p of sim.players.values()) { const q = p === a ? b : a, z = r(Math.floor(i / 20) * 7 + p.id), e = r(i * 3 + p.id); cmds[p.id] = { seq: i + 1, buttons: (z[0] < 0.6 ? BTN.FIRE : 0) | (z[1] < 0.15 ? BTN.ALT : 0) | (z[2] < 0.5 ? BTN.FWD : BTN.LEFT) | (z[3] < 0.1 ? BTN.JUMP : 0) | (z[3] > 0.85 ? BTN.RELOAD : 0), yaw: Math.atan2(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]) + (e[0] - 0.5) * 0.1, pitch: (e[1] - 0.5) * 0.1, slot: i % 110 === 0 ? 1 + Math.floor(e[2] * 4) : 0, fireFrac: -1, viewTick: i }; }
      const t0 = process.hrtime.bigint(); for (const e of sim.step(cmds)) seen.add(e.t === 'detonate' ? e.kind : e.t); hot += Number(process.hrtime.bigint() - t0) / 1e6;
      for (const p of sim.players.values()) { assert.ok(Number.isFinite(p.punch[0] + p.punch[1] + p.fire.wait + p.fire.heat) && p.hp >= 0 && p.armor >= 0, JSON.stringify(p.fire)); for (const s of [1, 2]) if (p.weapons[s]) assert.ok(p.weapons[s].mag >= 0 && p.weapons[s].reserve >= 0); }
      if (i === 1500) { const z = createSim({ map, profile, seed: 9 }); z.restore(JSON.parse(JSON.stringify(sim.snapshot()))); assert.deepEqual(z.snapshot(), sim.snapshot()); }
    }
    assert.ok(hot / (64 * 60) < 1.5, `${(hot / 3840).toFixed(3)} ms per tick`);
  }
  for (const k of ['shot', 'hurt', 'reload', 'draw', 'swing', 'throw', 'bounce', 'death']) assert.ok(seen.has(k), `${k}: ${[...seen]}`);
});

test('a shotgun: one shot, nine pellets, one wound per player, useless far away', (t) => {
  const shoot = (dist) => { const A = arena({ weapon: 'nova', dist }); A.aim([0, 47, -dist]); A.go(1, { buttons: BTN.FIRE }); return A; }, near = shoot(80), mid = shoot(500), far = shoot(1200);
  assert.equal(near.shots().length, 1); assert.equal(near.hurts().length, 1); assert.equal(near.hurts()[0].kill, true); assert.ok(near.hurts()[0].pellets >= 7); assert.equal(near.a.weapons[1]?.mag ?? near.a.weapons[near.S.slot].mag, near.S.mag - 1);
  const d = (A) => A.hurts().reduce((s, e) => s + e.dmg, 0); t.diagnostic(`damage 80 u ${d(near)}, 500 u ${d(mid)}, 1200 u ${d(far)}`); assert.ok(d(mid) > 15 && d(mid) < 100 && d(far) < 20);
  const same = [shoot(200), shoot(200)].map((A) => JSON.stringify(A.shots())); assert.equal(same[0], same[1]);
});
test('shells go in one by one and a click stops the loading in both profiles', () => {
  for (const profile of ['casual', 'competitive']) {
    const A = arena({ weapon: 'nova', profile, dist: 2000 }), w = A.a.weapons[A.S.slot]; w.mag = 2; A.go(1, { buttons: BTN.RELOAD }); A.go(Math.ceil(A.S.reload * 3.4 / TICK)); const n = w.mag; assert.ok(n >= 4 && n <= 5, `${profile} ${n}`); assert.ok(A.all.filter((e) => e.t === 'reload').length >= 3);
    A.go(1, { buttons: BTN.FIRE }); A.go(40); assert.ok(A.shots().length <= 1); const m = w.mag; if (A.shots().length) assert.ok(m <= n + 1); else { A.go(1, { buttons: BTN.FIRE }); assert.equal(A.shots().length, 1); }
    const B = arena({ weapon: 'nova', profile, dist: 2000 }), v = B.a.weapons[B.S.slot]; v.mag = 0; v.reserve = 5; B.go(1, { buttons: BTN.RELOAD }); B.go(Math.ceil(B.S.reload * 9 / TICK)); assert.equal(v.mag, 5); assert.equal(v.reserve, 0); assert.equal(B.a.fire.reload, 0);
  }
});
test('the light sniper stays in the scope after a shot, the heavy one drops out', () => {
  for (const [id, keep] of [['ssg08', true], ['awp', false]]) { const A = arena({ weapon: id, dist: 1500 }); A.go(1, { buttons: BTN.ALT }); A.go(40); assert.ok(A.a.scope > 0); A.go(1, { buttons: BTN.FIRE }); assert.equal(A.shots().length, 1); assert.equal(A.a.scope > 0, keep, id); }
});
